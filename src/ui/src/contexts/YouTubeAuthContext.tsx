import type { BackendMessageCode } from "@shared/types/backend-message";
import { AppError, toErrorInfo } from "@shared/utils/app-error";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { parseWorkflowProgressNeoPayload, parseWorkflowStepPayload } from "@/utils";
import { ipcClient } from "../services/ipc-client";
import { type AuthState, AuthStatus, UploadStatus, type VideoUploadResult } from "../types";

interface YouTubeAuthContextType {
  authState: AuthState;
  isLoading: boolean;
  uploadStatus: UploadStatus;
  uploadResult: VideoUploadResult | null;
  startAuth: () => Promise<void>;
  disconnect: () => Promise<void>;
  refreshToken: () => Promise<boolean>;
  checkAuthStatus: () => Promise<void>;
  setUploadResult: (result: VideoUploadResult | null) => void;
  setUploadStatus: (status: UploadStatus) => void;
}

type FallbackError = Extract<BackendMessageCode, "auth.failed" | "auth.disconnectFailed">;

const YouTubeAuthContext = createContext<YouTubeAuthContextType | undefined>(undefined);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isVideoUploadResult(value: unknown): value is VideoUploadResult {
  return isRecord(value) && typeof value.success === "boolean";
}

function getUploadResult(payload: unknown): VideoUploadResult | undefined {
  return isRecord(payload) && isVideoUploadResult(payload.uploadResult)
    ? payload.uploadResult
    : undefined;
}

export const YouTubeAuthProvider = ({ children }: { children: ReactNode }) => {
  const [authState, setAuthState] = useState<AuthState>({
    status: AuthStatus.NOT_AUTHENTICATED,
  });
  const [isLoading, setIsLoading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<UploadStatus>(UploadStatus.IDLE);
  const [uploadResult, setUploadResult] = useState<VideoUploadResult | null>(null);

  const setError = useCallback((error: unknown, fallback: FallbackError) => {
    setAuthState({
      status: AuthStatus.ERROR,
      ...toErrorInfo(error instanceof Error ? error : new AppError(fallback)),
    });
  }, []);

  const withLoading = useCallback(async (operation: () => Promise<void>) => {
    setIsLoading(true);
    try {
      await operation();
    } finally {
      setIsLoading(false);
    }
  }, []);

  const checkAuthStatus = useCallback(async () => {
    await withLoading(async () => {
      if (!window.electronAPI) throw new Error("electronAPI not available");

      const status = await ipcClient.youtube.getAuthStatus();
      setAuthState(status);
    });
  }, [withLoading]);

  const startAuth = useCallback(async () => {
    setAuthState({ status: AuthStatus.AUTHENTICATING });

    await withLoading(async () => {
      try {
        const result = await ipcClient.youtube.startAuth();
        if (result.success && result.userInfo) {
          setAuthState({ status: AuthStatus.AUTHENTICATED, userInfo: result.userInfo });
        } else if (result.error) {
          const { error, errorCode, errorParams } = result;
          setAuthState({ status: AuthStatus.ERROR, error, errorCode, errorParams });
        } else {
          setError(undefined, "auth.failed");
        }
      } catch (error) {
        setError(error, "auth.failed");
      }
    });
  }, [withLoading, setError]);

  const disconnect = useCallback(async () => {
    await withLoading(async () => {
      try {
        const success = await ipcClient.youtube.disconnect();
        if (success) setAuthState({ status: AuthStatus.NOT_AUTHENTICATED });
        else setError(undefined, "auth.disconnectFailed");
      } catch (error) {
        setError(error, "auth.disconnectFailed");
      }
    });
  }, [withLoading, setError]);

  const refreshToken = useCallback(async () => {
    try {
      const success = await ipcClient.youtube.refreshToken();
      if (success) await checkAuthStatus();
      return success;
    } catch {
      return false;
    }
  }, [checkAuthStatus]);

  useEffect(() => {
    checkAuthStatus();
  }, [checkAuthStatus]);

  // Listen to workflow progress for upload results
  useEffect(() => {
    return ipcClient.workflow.onProgressNeo((data: unknown) => {
      const progress = parseWorkflowProgressNeoPayload(data);
      if (!progress.state) {
        return;
      }

      const uploadPayload = parseWorkflowStepPayload(progress.state.uploading_video);
      const downloadPayload = parseWorkflowStepPayload(progress.state.downloading_video);
      const nextUploadResult = getUploadResult(uploadPayload) ?? getUploadResult(downloadPayload);

      if (nextUploadResult) {
        setUploadResult(nextUploadResult);
        setUploadStatus(nextUploadResult.success ? UploadStatus.SUCCESS : UploadStatus.ERROR);
      }
    });
  }, []);

  const value = {
    authState,
    isLoading,
    uploadStatus,
    uploadResult,
    startAuth,
    disconnect,
    refreshToken,
    checkAuthStatus,
    setUploadResult,
    setUploadStatus,
  };

  return <YouTubeAuthContext.Provider value={value}>{children}</YouTubeAuthContext.Provider>;
};

export const useYouTubeAuth = () => {
  const context = useContext(YouTubeAuthContext);
  if (!context) {
    throw new Error("useYouTubeAuth must be used within a YouTubeAuthProvider");
  }
  return context;
};
