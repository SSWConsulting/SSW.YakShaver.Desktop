import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { i18n } from "@/i18n";
import { formatErrorMessage } from "@/utils";
import { resultError, TranslatedError } from "@/utils/backend-message";
import { CAMERA_ONLY_SOURCE_ID } from "../constants/recording";

const VIDEO_MIME_TYPE = "video/mp4";
// Audio gain boost value to ensure adequate volume levels in recordings
// A value of 1.5 (50% boost) provides clear audio without distortion
const AUDIO_GAIN_BOOST = 1.5;
// Upper bound on how long we wait for the MediaRecorder's onstop/onerror
// event after calling stop(), so the stop Promise can never hang forever if
// neither event fires (e.g. the recording device was revoked, or the browser
// drops the event).
const STOP_EVENT_TIMEOUT_MS = 15000;

interface RecordingStreams {
  video?: MediaStream;
  audio?: MediaStream;
  systemAudio?: MediaStream;
}
interface ElectronVideoConstraints extends MediaTrackConstraints {
  mandatory?: {
    chromeMediaSource: string;
    chromeMediaSourceId: string;
  };
}

// MediaRecorder's "error" event is a MediaRecorderErrorEvent, not a generic
// DOM ErrorEvent — it carries a `.error: DOMException`, not `.message`.
// lib.dom doesn't ship a MediaRecorderErrorEvent type, so we model the one
// property we read instead of mis-casting to ErrorEvent.
interface MediaRecorderErrorEventLike extends Event {
  error?: DOMException;
}

export function useScreenRecording() {
  const [isRecording, setIsRecording] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  // Guards stop() against re-entrancy: the same closure can be invoked twice
  // in close succession — once from the in-window Stop button and once from
  // the recording control bar's Stop button (forwarded over IPC to this same
  // handler) — before the first call's onstop/onerror has fired. Without this
  // guard the second call re-registers recorder.onstop/onerror on the live
  // MediaRecorder, silently clobbering the first call's handlers so its
  // Promise never settles (#956).
  const isStoppingRef = useRef(false);
  const chunksRef = useRef<Blob[]>([]);
  const streamsRef = useRef<RecordingStreams>({});
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const systemAudioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const mixedAudioDestinationRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);

  const cleanup = useCallback(async () => {
    try {
      mediaRecorderRef.current?.stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (err) {
          console.warn("cleanup: failed to stop media recorder track", err);
        }
      });
      streamsRef.current.video?.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (err) {
          console.warn("cleanup: failed to stop video track", err);
        }
      });
      streamsRef.current.audio?.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (err) {
          console.warn("cleanup: failed to stop audio track", err);
        }
      });
      streamsRef.current.systemAudio?.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch (err) {
          console.warn("cleanup: failed to stop system audio track", err);
        }
      });

      if (audioSourceRef.current) {
        try {
          audioSourceRef.current.disconnect();
        } catch (err) {
          console.warn("cleanup: failed to disconnect audio source", err);
        }
        audioSourceRef.current = null;
      }
      if (systemAudioSourceRef.current) {
        try {
          systemAudioSourceRef.current.disconnect();
        } catch (err) {
          console.warn("cleanup: failed to disconnect system audio source", err);
        }
        systemAudioSourceRef.current = null;
      }
      if (gainNodeRef.current) {
        try {
          gainNodeRef.current.disconnect();
        } catch (err) {
          console.warn("cleanup: failed to disconnect gain node", err);
        }
        gainNodeRef.current = null;
      }
      // Disconnect and clean up the MediaStreamAudioDestinationNode to free resources
      if (mixedAudioDestinationRef.current) {
        try {
          mixedAudioDestinationRef.current.disconnect();
        } catch (err) {
          console.warn("cleanup: failed to disconnect mixed audio destination", err);
        }
        mixedAudioDestinationRef.current = null;
      }
      if (audioContextRef.current) {
        await audioContextRef.current.close().catch((err) => {
          console.warn("cleanup: failed to close audio context", err);
        });
        audioContextRef.current = null;
      }
    } finally {
      // Guaranteed to run even if something unexpected throws above, so the
      // recording state can never be left stuck on a stale recorder/stream.
      mediaRecorderRef.current = null;
      chunksRef.current = [];
      streamsRef.current = {};
    }
  }, []);

  const setupRecorder = useCallback(
    (videoStream: MediaStream, audioStream: MediaStream, systemAudioStream?: MediaStream) => {
      streamsRef.current = {
        video: videoStream,
        audio: audioStream,
        systemAudio: systemAudioStream,
      };

      // Close existing audio context if present to prevent resource leaks
      if (audioContextRef.current && audioContextRef.current.state !== "closed") {
        audioContextRef.current.close().catch((err) => {
          console.warn("Failed to close audio context:", err);
        });
      }

      // Create a new AudioContext for mixing audio sources
      const audioContext = new AudioContext();

      // Create source nodes for each audio stream
      const micSource = audioContext.createMediaStreamSource(audioStream);

      // Create gain nodes for volume control
      // Using gain boost to ensure adequate audio levels for better audibility
      const micGain = audioContext.createGain();
      micGain.gain.value = AUDIO_GAIN_BOOST;

      // Create a destination node that will output the mixed audio as a MediaStream
      const destination = audioContext.createMediaStreamDestination();

      // Connect microphone through gain to destination
      micSource.connect(micGain);
      micGain.connect(destination);

      // Also create a silent pipeline to force Windows to keep the audio device active
      // This prevents Windows from switching Bluetooth devices during recording
      const silentGainNode = audioContext.createGain();
      silentGainNode.gain.value = 0; // Silent
      micSource.connect(silentGainNode);
      silentGainNode.connect(audioContext.destination);

      // If we have system audio, mix it in
      if (systemAudioStream && systemAudioStream.getAudioTracks().length > 0) {
        const systemSource = audioContext.createMediaStreamSource(systemAudioStream);

        // Create gain node for system audio
        const systemGain = audioContext.createGain();
        systemGain.gain.value = AUDIO_GAIN_BOOST;

        // Connect system audio through gain to destination
        systemSource.connect(systemGain);
        systemGain.connect(destination);

        // Also connect system audio to the silent pipeline for consistency
        systemSource.connect(silentGainNode);
        systemAudioSourceRef.current = systemSource;
      }

      // Store references for cleanup
      audioContextRef.current = audioContext;
      audioSourceRef.current = micSource;
      mixedAudioDestinationRef.current = destination;
      gainNodeRef.current = silentGainNode;

      // Create MediaRecorder with video and the MIXED audio stream
      const recorder = new MediaRecorder(
        new MediaStream([
          ...videoStream.getVideoTracks(),
          ...destination.stream.getAudioTracks(), // Use the mixed audio from Web Audio API
        ]),
        { mimeType: VIDEO_MIME_TYPE },
      );

      chunksRef.current = [];
      recorder.ondataavailable = (e) => e.data.size > 0 && chunksRef.current.push(e.data);

      mediaRecorderRef.current = recorder;
      return recorder;
    },
    [],
  );

  const startRecorder = useCallback(
    async (recorder: MediaRecorder, cameraDeviceId?: string | null) => {
      try {
        await window.electronAPI.screenRecording.showControlBar(cameraDeviceId ?? undefined);
        recorder.start();
        await window.electronAPI.screenRecording.startTimer();
      } catch (error) {
        if (recorder.state !== "inactive") {
          recorder.stop();
        }
        cleanup();
        toast.error(
          i18n.t("recording:session.controlBarFailed", { error: formatErrorMessage(error) }),
        );
        throw error;
      }
    },
    [cleanup],
  );

  const start = useCallback(
    async (sourceId?: string, options?: { micDeviceId?: string; cameraDeviceId?: string }) => {
      setIsProcessing(true);
      try {
        const isCameraOnly = sourceId === CAMERA_ONLY_SOURCE_ID;

        if (isCameraOnly) {
          // Camera-only mode: use camera as main video source
          if (!options?.cameraDeviceId) {
            throw new TranslatedError(i18n.t("recording:session.cameraRequired"));
          }

          const [cameraStream, audioStream] = await Promise.all([
            navigator.mediaDevices.getUserMedia({
              audio: false,
              video: {
                deviceId: { exact: options.cameraDeviceId },
                // Most cameras don't support 4K, so we use Full HD (1920x1080) as a reasonable default.
                width: { ideal: 1920 },
                height: { ideal: 1080 },
              },
            }),
            navigator.mediaDevices.getUserMedia({
              audio: options?.micDeviceId ? { deviceId: { exact: options.micDeviceId } } : true,
              video: false,
            }),
          ]);

          const recorder = setupRecorder(cameraStream, audioStream);
          // Pass null for camera device ID to indicate no camera PIP should be shown
          await startRecorder(recorder, null);

          setIsRecording(true);
          toast.success(i18n.t("recording:session.started"));
        } else {
          // Screen recording mode with system audio capture
          const result = await window.electronAPI.screenRecording.start(sourceId);
          if (!result.success)
            throw resultError(result, i18n.t("recording:session.startFailedNoReason"));

          // Request system audio via getDisplayMedia with electron-audio-loopback
          // This enables cross-platform system audio capture (macOS, Windows, Linux)
          let systemAudioStream: MediaStream | undefined;
          try {
            // Enable system audio loopback mode before calling getDisplayMedia
            // This overrides the default getDisplayMedia behavior to provide loopback audio
            await window.electronAPI.screenRecording.enableLoopbackAudio();

            // Get a MediaStream with system audio loopback
            // Note: getDisplayMedia requires video: true even though we only need audio
            const displayStream = await navigator.mediaDevices.getDisplayMedia({
              video: true, // Required by getDisplayMedia API
              audio: true, // Request system audio loopback
            });

            // Stop and remove video tracks since we only need audio
            displayStream.getVideoTracks().forEach((track) => {
              track.stop();
              displayStream.removeTrack(track);
            });

            // Disable loopback mode to restore normal getDisplayMedia behavior
            await window.electronAPI.screenRecording.disableLoopbackAudio();

            // Check if we got audio tracks
            if (displayStream.getAudioTracks().length > 0) {
              // Store the stream with audio tracks for recording
              systemAudioStream = displayStream;
              toast.success(i18n.t("recording:session.systemAudioEnabled"));
            } else {
              // If no audio tracks, stop any remaining tracks to prevent resource leak
              displayStream.getTracks().forEach((track) => {
                track.stop();
              });
              console.warn("Display stream has no audio tracks");
            }
          } catch (displayError) {
            // Ensure loopback is disabled even on error
            await window.electronAPI.screenRecording.disableLoopbackAudio().catch((err) => {
              console.error("Failed to disable loopback audio after display error:", err);
            });
            // User may have denied system audio permission or it's not available
            console.warn("System audio not available:", displayError);
            toast.info(i18n.t("recording:session.systemAudioUnavailable"));
          }

          const [videoStream, audioStream] = await Promise.all([
            navigator.mediaDevices.getUserMedia({
              audio: false,
              video: {
                mandatory: {
                  chromeMediaSource: "desktop",
                  chromeMediaSourceId: result.sourceId,
                  // Set to 4K resolution (3840x2160) and 30 FPS to ensure high-quality recordings.
                  maxWidth: 3840,
                  maxHeight: 2160,
                  maxFrameRate: 30,
                },
              } as ElectronVideoConstraints,
            }),
            navigator.mediaDevices.getUserMedia({
              audio: options?.micDeviceId ? { deviceId: { exact: options.micDeviceId } } : true,
              video: false,
            }),
          ]);

          const recorder = setupRecorder(videoStream, audioStream, systemAudioStream);
          await startRecorder(recorder, options?.cameraDeviceId);

          setIsRecording(true);
          toast.success(i18n.t("recording:session.started"));
        }
      } catch (error) {
        cleanup();
        toast.error(i18n.t("recording:session.startFailed", { error: formatErrorMessage(error) }));
        throw error;
      } finally {
        setIsProcessing(false);
      }
    },
    [cleanup, setupRecorder, startRecorder],
  );

  // Forces the recording UI back to an idle, usable state. Used both for the
  // happy path and for the "stuck" recovery cases below (#950) — e.g. no
  // MediaRecorder was ever created because audio/mic setup for this shave
  // never completed, so there is nothing to call .stop() on, but the UI must
  // not be left believing a recording is still active.
  const resetToIdle = useCallback(async () => {
    await window.electronAPI.screenRecording.hideControlBar().catch(() => {});
    // The backend may have already started its recording timer (e.g.
    // startRecordingTimer() ran) even though no MediaRecorder exists on the
    // renderer side, or the recorder went inactive mid-session on its own
    // (its underlying stream/track ended unexpectedly). Either way, tell the
    // backend to stop/clean up so its timer doesn't keep running until the
    // next recording or app quit. handleStopRecording() stops the timer as
    // its first action and safely no-ops on empty video data before writing
    // anything, so this is safe to call even when there's nothing to save.
    await window.electronAPI.screenRecording.stop(new Uint8Array()).catch(() => {});
    await cleanup();
    setIsRecording(false);
    setIsProcessing(false);
  }, [cleanup]);

  const stop = useCallback(async (): Promise<{
    blob: Blob;
    filePath: string;
    fileName: string;
  } | null> => {
    // A second concurrent invocation — e.g. the control bar's Stop button
    // (forwarded over IPC to this same handler) firing close together with
    // the in-window Stop button — must not re-register onstop/onerror on the
    // live recorder, which would silently clobber the first call's handlers
    // and leave it dangling forever. Treat a concurrent call as a no-op.
    if (isStoppingRef.current) {
      return null;
    }

    const recorder = mediaRecorderRef.current;

    // No recorder was ever created (e.g. audio was never opened/attached for
    // this shave) or it's already inactive — there's nothing to stop, but we
    // must still bring the app back to an idle state instead of silently
    // no-oping and leaving the Stop button stuck on a dead recording.
    if (!recorder || recorder.state === "inactive") {
      isStoppingRef.current = true;
      // Mirror the live-recorder path below: reflect the in-flight recovery
      // work on the button immediately rather than only after resetToIdle()
      // resolves, so the UI doesn't look idle while it's still tearing down.
      setIsProcessing(true);
      try {
        await resetToIdle();
      } finally {
        isStoppingRef.current = false;
      }
      toast.error(i18n.t("recording:session.nothingToStop"));
      return null;
    }

    isStoppingRef.current = true;
    setIsProcessing(true);

    try {
      return await new Promise((resolve, reject) => {
        // Detaches the handlers below on every settlement path (timeout,
        // success, error) so a late-firing onstop/onerror after this Promise
        // has already settled is a no-op instead of running stale side
        // effects — building a Blob from chunks cleanup() already cleared,
        // calling the stop IPC a second time, or showing a contradictory
        // success/error toast after the timeout toast has already fired.
        const detachHandlers = () => {
          recorder.onstop = null;
          recorder.onerror = null;
        };

        // Bounds this Promise so it can never hang forever if onstop/onerror
        // never fire (e.g. the recording device was revoked, or the browser
        // drops the event) — cleared on every settlement path below.
        const timeoutId: ReturnType<typeof setTimeout> = setTimeout(() => {
          detachHandlers();
          reject(
            new Error("Timed out waiting for the recorder to stop (no onstop/onerror event fired)"),
          );
        }, STOP_EVENT_TIMEOUT_MS);

        recorder.onstop = async () => {
          try {
            const blob = new Blob(chunksRef.current, { type: VIDEO_MIME_TYPE });
            const result = await window.electronAPI.screenRecording.stop(
              new Uint8Array(await blob.arrayBuffer()),
            );

            if (!result.success || !result.filePath) {
              throw resultError(result, i18n.t("recording:session.saveFailedNoReason"));
            }

            clearTimeout(timeoutId);
            detachHandlers();
            toast.success(i18n.t("recording:session.completed"));
            resolve({
              blob,
              filePath: result.filePath,
              fileName: result.fileName || result.filePath,
            });
          } catch (error) {
            clearTimeout(timeoutId);
            detachHandlers();
            reject(error instanceof Error ? error : new Error(String(error)));
          }
        };

        recorder.onerror = (event) => {
          clearTimeout(timeoutId);
          detachHandlers();
          const error = (event as MediaRecorderErrorEventLike).error ?? event;
          reject(new Error(`MediaRecorder error: ${String(error)}`));
        };

        // Only 'recording' actually has anything to stop; 'inactive' was
        // already handled above via resetToIdle(). 'paused' is unreachable
        // today (no pause feature exists), but guard it explicitly rather
        // than calling .stop() unconditionally, so a future pause feature
        // doesn't hit an unguarded call here. Since onstop/onerror won't fire
        // without an actual stop() call, reject in that case instead of
        // leaving the promise dangling forever.
        if (recorder.state === "recording") {
          recorder.stop();
        } else {
          clearTimeout(timeoutId);
          detachHandlers();
          reject(new Error(`Cannot stop recorder in unexpected state: ${recorder.state}`));
        }
      });
    } catch (error) {
      toast.error(i18n.t("recording:session.saveFailed", { error: formatErrorMessage(error) }));
      return null;
    } finally {
      // Always hide the control bar here too, not just on the onstop happy
      // path — if onerror fires (or recorder.stop() throws) without onstop
      // ever running, the control bar would otherwise stay visibly stuck even
      // though isRecording/isProcessing have been reset below.
      await window.electronAPI.screenRecording.hideControlBar().catch(() => {});
      await cleanup();
      setIsRecording(false);
      setIsProcessing(false);
      isStoppingRef.current = false;
    }
  }, [cleanup, resetToIdle]);

  return {
    isRecording,
    isProcessing,
    start,
    stop,
  };
}
