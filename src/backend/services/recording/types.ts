import type { ErrorCodeFields } from "../../../shared/types/backend-message";

export interface StartRecordingResult extends ErrorCodeFields {
  success: boolean;
  sourceId?: string;
  error?: string;
}

export interface StopRecordingResult extends ErrorCodeFields {
  success: boolean;
  filePath?: string;
  fileName?: string;
  /** Recording duration in seconds (only present on success) */
  duration?: number;
  error?: string;
}

export interface ScreenSource {
  id: string;
  name: string;
  displayId?: string;
  appIconDataURL?: string;
  thumbnailDataURL?: string;
  type: "screen" | "window";
  isMainWindow?: boolean;
}
