import type { ErrorCodeFields } from "@shared/types/backend-message";
import type {
  Cloud360EventPayload,
  Cloud360Project,
  CreditPrecheckResult,
} from "@shared/types/cloud360";
import type { AppLanguage } from "@shared/types/language";
import type { LLMConfigV2, OrchestratorReadiness } from "@shared/types/llm";
import type { ReleaseListResult, ReleaseUpdateCheckResult } from "@shared/types/release-channel";
import type { TelemetrySettings } from "@shared/types/telemetry";
import type { InteractionRequest } from "@shared/types/user-interaction";
import type { UserSettings } from "@shared/types/user-settings";
import type { GetWorkflowStateResult, WorkflowState } from "@shared/types/workflow";
import type { MCPServerConfig } from "@/components/settings/mcp/McpServerForm";
import type { ReleaseChannel } from "@/components/settings/release-channels/types";
import type {
  CreateShaveData,
  CreateVideoData,
  CreateVideoSourceData,
  UpdateShaveData,
} from "../../../backend/db/schema";
import type {
  AuthResult,
  AuthState,
  ConvertVideoToMp3Result,
  CustomPrompt,
  GetMyProjectsErrorCode,
  GetMyProjectsResponse,
  HealthStatusInfo,
  MCPStep,
  ScreenRecordingStartResult,
  ScreenRecordingStopResult,
  ScreenSource,
  Shave,
  ShaveStatus,
  TranscriptEntry,
  UserInfo,
  VersionInfo,
  VideoUploadResult,
} from "../types";
import { restoreIpcErrors } from "./ipc-errors";

declare global {
  interface Window {
    electronAPI: {
      pipelines: {
        processVideoFile: (
          filePath: string,
          shaveId?: string,
          shaveAutoApprove?: boolean,
          projectId?: string,
          durationSeconds?: number,
          // The 360 path resolves to a { success, error? } result; the classic path resolves undefined.
        ) => Promise<{ success: boolean; error?: string } | undefined>;
        processVideoUrl: (url: string, shaveId?: string) => Promise<void>;
        rerunTask: (
          intermediateOutput: string,
          videoUploadResult: VideoUploadResult,
          shaveId?: string,
        ) => Promise<
          {
            success: boolean;
            youtubeResult?: VideoUploadResult;
            mcpResult?: string;
            error?: string;
          } & ErrorCodeFields
        >;
        onCloud360Event: (callback: (payload: Cloud360EventPayload) => void) => () => void;
      };
      cloud360: {
        listProjects: () => Promise<Cloud360Project[]>;
        checkCredits: () => Promise<CreditPrecheckResult>;
      };
      youtube: {
        startAuth: () => Promise<AuthResult>;
        getAuthStatus: () => Promise<AuthState>;
        getCurrentUser: () => Promise<UserInfo | null>;
        disconnect: () => Promise<boolean>;
        refreshToken: () => Promise<boolean>;
        uploadVideo: () => Promise<VideoUploadResult>;
        uploadRecordedVideo: (filePath?: string) => Promise<VideoUploadResult>;
      };
      llm: {
        setConfig: (config: LLMConfigV2) => Promise<{ success: boolean }>;
        getConfig: () => Promise<LLMConfigV2 | null>;
        clearConfig: () => Promise<{ success: boolean }>;
        checkHealth: () => Promise<HealthStatusInfo>;
        checkOrchestratorReadiness: () => Promise<OrchestratorReadiness>;
      };
      auth: {
        microsoft: {
          login: () => Promise<AuthResult>;
          logout: () => Promise<boolean>;
          status: () => Promise<AuthState>;
          accountInfo: () => Promise<{ success: boolean; data?: unknown; error?: string }>;
        };
        identityServer: {
          login: () => Promise<AuthResult>;
          logout: () => Promise<boolean>;
          status: () => Promise<AuthState>;
          accountInfo: () => Promise<{ success: boolean; data?: UserInfo | null; error?: string }>;
        };
      };
      video: {
        selectVideoFile: () => Promise<string | null>;
        selectOutputDirectory: () => Promise<string | null>;
        convertVideoToMp3: (
          inputPath: string,
          outputPath: string,
        ) => Promise<ConvertVideoToMp3Result>;
      };
      screenRecording: {
        start: (sourceId?: string) => Promise<ScreenRecordingStartResult>;
        startTimer: () => Promise<void>;
        stop: (videoData: Uint8Array) => Promise<ScreenRecordingStopResult>;
        listSources: () => Promise<ScreenSource[]>;
        cleanupTempFile: (filePath: string) => Promise<void>;
        highlightSourceSelection: (sourceId?: string | null) => Promise<void>;
        hasAudio: (
          filePath: string,
        ) => Promise<{ success: boolean; hasAudio?: boolean; error?: string }>;
        showControlBar: (cameraDeviceId?: string) => Promise<{ success: boolean }>;
        hideControlBar: () => Promise<{ success: boolean }>;
        stopFromControlBar: () => Promise<{ success: boolean }>;
        minimizeMainWindow: () => Promise<{ success: boolean }>;
        restoreMainWindow: () => Promise<{ success: boolean }>;
        enableLoopbackAudio: () => Promise<void>;
        disableLoopbackAudio: () => Promise<void>;
        onStopRequest: (callback: () => void) => () => void;
        onOpenSourcePicker: (callback: () => void) => () => void;
      };
      controlBar: {
        onTimeUpdate: (callback: (time: string) => void) => () => void;
        getCurrentTime: () => Promise<string | null>;
      };
      workflow: {
        onProgressNeo: (callback: (progress: unknown) => void) => () => void;
        retryFromStage: (
          stage: keyof WorkflowState,
          shaveId?: string,
          customPrompt?: string,
        ) => Promise<
          {
            success: boolean;
            error?: string;
            workflowId?: string;
            youtubeResult?: unknown;
            mcpResult?: string;
          } & ErrorCodeFields
        >;
        getState: (shaveId: string) => Promise<GetWorkflowStateResult>;
        getRetryStatus: (shaveId: string) => Promise<{
          success: boolean;
          stages?: Array<{
            stage: keyof WorkflowState;
            lastError?: string;
          }>;
          error?: string;
        }>;
        cancelRetry: (shaveId: string) => Promise<{ success: boolean; error?: string }>;
        stop: (shaveId: string) => Promise<{ success: boolean; error?: string } & ErrorCodeFields>;
        retryShave: (
          shaveId: string,
        ) => Promise<{ success: boolean; error?: string } & ErrorCodeFields>;
      };
      mcp: {
        processMessage: (
          prompt: string,
          videoUrl?: string,
          options?: { serverFilter?: string[] },
        ) => Promise<{
          final: string | null;
          transcript: TranscriptEntry[];
        }>;
        prefillPrompt: (text: string) => void;
        onPrefillPrompt: (callback: (text: string) => void) => () => void;
        onStepUpdate: (callback: (step: MCPStep) => void) => () => void;
        respondToToolApproval: (
          requestId: string,
          decision: ToolApprovalDecisionPayload,
        ) => Promise<{ success: boolean }>;
        listServers: () => Promise<MCPServerConfig[]>;
        addToolToWhitelist: (toolName: string) => Promise<{ success: boolean }>;
        addServerAsync: (
          config: MCPServerConfig,
        ) => Promise<{ success: true; data: MCPServerConfig }>;
        updateServerAsync: (
          serverId: string,
          config: MCPServerConfig,
        ) => Promise<{ success: boolean }>;
        removeServerAsync: (serverId: string) => Promise<{ success: boolean }>;
        checkServerHealthAsync: (serverId: string) => Promise<HealthStatusInfo>;
        listServerTools: (
          serverId: string,
        ) => Promise<Array<{ name: string; description?: string }>>;
        clearTokensAsync: (serverId: string) => Promise<{ success: boolean }>;
        reauthorizeAsync: (serverId: string) => Promise<{ success: boolean }>;
      };
      settings: {
        getAllPrompts: () => Promise<Array<CustomPrompt>>;
        getTemplates: () => Promise<Array<CustomPrompt>>;
        addPrompt: (prompt: {
          name: string;
          description?: string;
          content: string;
          selectedMcpServerIds?: string[];
        }) => Promise<CustomPrompt>;
        updatePrompt: (
          id: string,
          updates: {
            name?: string;
            description?: string;
            content?: string;
            selectedMcpServerIds?: string[];
          },
        ) => Promise<boolean>;
        deletePrompt: (id: string) => Promise<boolean>;
        clearCustomPrompts: () => Promise<void>;
      };
      userInteraction: {
        getCurrentRequest(): Promise<InteractionRequest | null>;
        sendResponse(data: unknown): Promise<boolean>;
        onRequest(callback: (request: unknown) => void): () => void;
      };
      releaseChannel: {
        get: () => Promise<ReleaseChannel>;
        set: (channel: ReleaseChannel) => Promise<void>;
        listReleases: () => Promise<ReleaseListResult>;
        checkUpdates: () => Promise<ReleaseUpdateCheckResult>;
        getCurrentVersion: () => Promise<VersionInfo>;
        onDownloadProgress: (
          callback: (progress: { percent: number; transferred: number; total: number }) => void,
        ) => () => void;
      };
      userSettings: {
        get: () => Promise<UserSettings>;
        update: (
          patch: Partial<UserSettings>,
        ) => Promise<{ success: boolean; error?: string } & ErrorCodeFields>;
        onHotkeyUpdate: (callback: (hotkeys: UserSettings["hotkeys"]) => void) => () => void;
        getLanguage: () => Promise<AppLanguage>;
        onLanguageUpdate: (callback: (language: AppLanguage) => void) => () => void;
      };
      app: {
        restart: () => Promise<{ success: boolean; error?: string }>;
        openExternal: (url: string) => Promise<{ success: boolean; error?: string }>;
        onProtocolError: (callback: (message: string) => void) => () => void;
      };
      portal: {
        getMyProjects: () => Promise<{
          success: boolean;
          data?: GetMyProjectsResponse;
          code?: GetMyProjectsErrorCode;
          error?: string;
        }>;
        cancelWorkItem: (workItemId: string) => Promise<{
          success: boolean;
          error?: string;
        }>;
      };
      shave: {
        create: (
          shaveData: CreateShaveData,
          videoFile?: CreateVideoData,
          videoSource?: CreateVideoSourceData,
        ) => Promise<{ success: boolean; data?: Shave; error?: string }>;
        getById: (
          id: string,
        ) => Promise<{ success: boolean; data?: Shave | undefined; error?: string }>;
        getAll: () => Promise<{ success: boolean; data?: Shave[]; error?: string }>;
        findByVideoUrl: (
          videoEmbedUrl: string,
        ) => Promise<{ success: boolean; data?: Shave | undefined; error?: string }>;
        attachVideoSource: (
          shaveId: string,
          videoSource: CreateVideoSourceData,
        ) => Promise<{ success: boolean; data?: Shave | undefined; error?: string }>;
        update: (
          id: string,
          data: UpdateShaveData,
        ) => Promise<{ success: boolean; data?: Shave | undefined; error?: string }>;
        updateStatus: (
          id: string,
          status: ShaveStatus,
        ) => Promise<{ success: boolean; data?: Shave | undefined; error?: string }>;
        delete: (id: string) => Promise<{ success: boolean; data?: boolean; error?: string }>;
      };
      telemetry: {
        getSettings: () => Promise<{ success: boolean; data?: TelemetrySettings; error?: string }>;
        updateSettings: (
          settings: Partial<TelemetrySettings>,
        ) => Promise<{ success: boolean; data?: TelemetrySettings; error?: string }>;
        getConsentStatus: () => Promise<{
          success: boolean;
          data?: { hasMadeDecision: boolean; isEnabled: boolean };
          error?: string;
        }>;
        requestConsent: (consent: {
          granted: boolean;
          userId?: string;
        }) => Promise<{ success: boolean; error?: string }>;
      };
    };
  }
}

type ToolApprovalDecisionPayload =
  | { kind: "approve" }
  | { kind: "deny_stop"; feedback?: string }
  | { kind: "request_changes"; feedback: string };

export const ipcClient = restoreIpcErrors(window.electronAPI);
