import { AppError, formatBackendMessage } from "../../../shared/utils/app-error";

/**
 * Turns a raw YouTube upload error into user-facing copy. In particular it detects the
 * "this Google account has no YouTube channel yet" case (#672), which the YouTube API reports
 * as `youtubeSignupRequired` — previously this surfaced as an opaque failure (or a green tick
 * with no link). Pure + string-based so it can be unit-tested without the Google client.
 */
/**
 * Connect-time copy for the "this Google account has no YouTube channel" case (#672).
 * Surfaced when channel validation fails during the YouTube CONNECTION flow, so the
 * user is told to create a channel up front instead of only discovering it at upload.
 */
export const NO_YOUTUBE_CHANNEL_CONNECT_MESSAGE = formatBackendMessage(
  "youtube.noChannelOnConnect",
);

export function toYouTubeUploadAppError(error: unknown): AppError {
  const base = error instanceof Error ? error.message : String(error);
  let haystack = base;
  try {
    haystack += ` ${JSON.stringify(error)}`;
  } catch {
    // non-serialisable error — the base message is enough to match on
  }

  if (/youtubeSignupRequired|not a YouTube user|channelNotFound|no\s+channel/i.test(haystack)) {
    return new AppError("youtube.noChannelOnUpload");
  }
  // Some errors have no message, such as the AggregateError of a failed connection.
  if (!base.trim()) return new AppError("youtube.uploadFailed");
  return new AppError("youtube.uploadFailedWithReason", { detail: base });
}

export function describeYouTubeUploadError(error: unknown): string {
  return toYouTubeUploadAppError(error).message;
}
