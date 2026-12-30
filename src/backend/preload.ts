import type { AppLanguage } from "@shared/types/language";
import type { Hotkeys, UserSettings } from "@shared/types/user-settings";
import type { GetWorkflowStateResult, WorkflowState } from "@shared/types/workflow";
import { contextBridge, type IpcRendererEvent, ipcRenderer } from "electron";
import type { TelemetrySettings } from "../shared/types/telemetry";
import type {
  CreateShaveData,
  CreateVideoData,
  CreateVideoSourceData,
  UpdateShaveData,
} from "./db/schema";
import type { VideoUploadResult } from "./services/auth/types";
import type { MCPServerConfig } from "./services/mcp/types";
import type { ReleaseChannel } from "./services/storage/release-channel-storage";
import type { ShaveStatus } from "./types";

// TODO: the IPC_CHANNELS constant is repeated in the channels.ts file;
// Need to make single source of truth
// Importing IPC_CHANNELS from channels.ts file is breaking the preload script
const IPC_CHANNELS = {
  // YouTube auth and config
  YOUTUBE_START_AUTH: "youtube:start-auth",
  YOUTUBE_GET_AUTH_STATUS: "youtube:get-auth-status",
  YOUTUBE_GET_CURRENT_USER: "youtube:get-current-user",
  YOUTUBE_DISCONNECT: "youtube:disconnect",
  YOUTUBE_REFRESH_TOKEN: "youtube:refresh-token",
  YOUTUBE_UPLOAD_VIDEO: "youtube:upload-video",

  // Microsoft auth
  MS_AUTH_LOGIN: "msauth:login",
  MS_AUTH_LOGOUT: "msauth:logout",
  MS_AUTH_STATUS: "msauth:status",
  MS_AUTH_ACCOUNT_INFO: "msgraph:get-me",

  // IdentityServer auth
  IS_AUTH_LOGIN: "identityserver:login",
  IS_AUTH_LOGOUT: "identityserver:logout",
  IS_AUTH_STATUS: "identityserver:status",
  IS_AUTH_ACCOUNT_INFO: "identityserver:account-info",

  // Screen recording
  START_SCREEN_RECORDING: "start-screen-recording",
  START_RECORDING_TIMER: "start-recording-timer",
  STOP_SCREEN_RECORDING: "stop-screen-recording",
  STOP_RECORDING_FROM_CONTROL_BAR: "stop-recording-from-control-bar",
  LIST_SCREEN_SOURCES: "list-screen-sources",
  CLEANUP_TEMP_FILE: "cleanup-temp-file",
  TRIGGER_TRANSCRIPTION: "trigger-transcription",
  SHOW_CONTROL_BAR: "show-control-bar",
  GET_RECORDING_TIME: "get-recording-time",
  HIGHLIGHT_SCREEN_SOURCE_SELECTION: "highlight-screen-source-selection",
  ENABLE_LOOPBACK_AUDIO: "enable-loopback-audio",
  DISABLE_LOOPBACK_AUDIO: "disable-loopback-audio",
  HIDE_CONTROL_BAR: "hide-control-bar",
  CHECK_VIDEO_HAS_AUDIO: "check-video-has-audio",
  MINIMIZE_MAIN_WINDOW: "minimize-main-window",
  RESTORE_MAIN_WINDOW: "restore-main-window",
  OPEN_SOURCE_PICKER: "open-source-picker",

  // LLM
  LLM_SET_CONFIG: "llm:set-config",
  LLM_GET_CONFIG: "llm:get-config",
  LLM_CLEAR_CONFIG: "llm:clear-config",
  LLM_CHECK_HEALTH: "llm:check-health",
  LLM_CHECK_ORCHESTRATOR_READINESS: "llm:check-orchestrator-readiness",

  // MCP
  MCP_PROCESS_MESSAGE: "mcp:process-message",
  MCP_PREFILL_PROMPT: "mcp:prefill-prompt",
  MCP_STEP_UPDATE: "mcp:step-update",
  MCP_LIST_SERVERS: "mcp:list-servers",
  MCP_ADD_SERVER: "mcp:add-server",
  MCP_UPDATE_SERVER: "mcp:update-server",
  MCP_REMOVE_SERVER: "mcp:remove-server",
  MCP_CHECK_SERVER_HEALTH: "mcp:check-server-health",
  MCP_LIST_SERVER_TOOLS: "mcp:list-server-tools",
  MCP_ADD_TOOL_TO_WHITELIST: "mcp:add-tool-to-whitelist",
  MCP_CLEAR_TOKENS: "mcp:clear-tokens",
  MCP_REAUTHORIZE: "mcp:reauthorize",

  // Automated workflow
  WORKFLOW_PROGRESS_NEO: "workflow:progress-neo",
  // Resume from failure: restores checkpoint data and re-runs from the failed stage onward.
  // Different from RERUN_TASK which is a user-initiated re-execution after success.
  WORKFLOW_RETRY_FROM_STAGE: "workflow:retry-from-stage",
  WORKFLOW_GET_STATE: "workflow:get-state",
  WORKFLOW_GET_RETRY_STATUS: "workflow:get-retry-status",
  WORKFLOW_CANCEL_RETRY: "workflow:cancel-retry",
  WORKFLOW_STOP: "workflow:stop",
  WORKFLOW_RETRY_SHAVE: "workflow:retry-shave",

  // Video upload with recorded file
  UPLOAD_RECORDED_VIDEO: "upload-recorded-video",

  // Video processing - the main process pipeline
  PROCESS_VIDEO_FILE: "process-video:file",
  PROCESS_VIDEO_URL: "process-video:url",
  // Re-execute: user-initiated re-run from SELECTING_PROMPT with modified input after a successful workflow.
  // Different from WORKFLOW_RETRY_FROM_STAGE which resumes from a failed checkpoint.
  RERUN_TASK: "rerun-task",

  // Settings
  SETTINGS_GET_ALL_PROMPTS: "settings:get-all-prompts",
  SETTINGS_GET_TEMPLATES: "settings:get-templates",
  SETTINGS_ADD_PROMPT: "settings:add-prompt",
  SETTINGS_UPDATE_PROMPT: "settings:update-prompt",
  SETTINGS_DELETE_PROMPT: "settings:delete-prompt",
  SETTINGS_CLEAR_CUSTOM_PROMPTS: "settings:clear-custom-prompts",

  // General User Settings
  SETTINGS_GET: "settings:get",
  SETTINGS_UPDATE: "settings:update",
  SETTINGS_GET_LANGUAGE: "settings:get-language",
  SETTINGS_LANGUAGE_UPDATE: "settings:language-update",
  SETTINGS_HOTKEY_UPDATE: "settings:hotkey-update",

  // Release Channel
  RELEASE_CHANNEL_GET: "release-channel:get",
  RELEASE_CHANNEL_SET: "release-channel:set",
  RELEASE_CHANNEL_LIST_RELEASES: "release-channel:list-releases",
  RELEASE_CHANNEL_CHECK_UPDATES: "release-channel:check-updates",
  RELEASE_CHANNEL_GET_CURRENT_VERSION: "release-channel:get-current-version",
  RELEASE_CHANNEL_DOWNLOAD_PROGRESS: "release-channel:download-progress",

  // App Control
  APP_RESTART: "app:restart",
  APP_OPEN_EXTERNAL: "app:open-external",

  // Protocol
  PROTOCOL_ERROR: "protocol:error",

  // Portal API
  PORTAL_GET_MY_PROJECTS: "portal:get-my-projects",
  PORTAL_CANCEL_WORK_ITEM: "portal:cancel-work-item",

  // Shave Management
  SHAVE_CREATE: "shave:create",
  SHAVE_ATTACH_VIDEO_SOURCE: "shave:attach-video-source",
  SHAVE_GET_BY_ID: "shave:get-by-id",
  SHAVE_GET_ALL: "shave:get-all",
  SHAVE_FIND_BY_VIDEO_URL: "shave:find-by-video-url",
  SHAVE_UPDATE: "shave:update",
  SHAVE_UPDATE_STATUS: "shave:update-status",
  SHAVE_DELETE: "shave:delete",

  // User Interaction (Generic)
  USER_INTERACTION_REQUEST: "user-interaction:request",
  USER_INTERACTION_RESPONSE: "user-interaction:response",
  USER_INTERACTION_GET_CURRENT: "user-interaction:get-current",

  // Telemetry
  TELEMETRY_GET_SETTINGS: "telemetry:get-settings",
  TELEMETRY_UPDATE_SETTINGS: "telemetry:update-settings",
  TELEMETRY_GET_CONSENT_STATUS: "telemetry:get-consent-status",
  TELEMETRY_REQUEST_CONSENT: "telemetry:request-consent",

  // Cloud 360 orchestration
  CLOUD360_EVENT: "cloud-360:event",
  CLOUD360_LIST_PROJECTS: "cloud-360:list-projects",
  CLOUD360_CHECK_CREDITS: "cloud-360:check-credits",
} as const;

const onIpcEvent = <T>(channel: string, callback: (payload: T) => void) => {
  const listener = (_event: IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

const electronAPI = {
  pipelines: {
    processVideoFile: (
      filePath: string,
      shaveId?: string,
      shaveAutoApprove?: boolean,
      projectId?: string,
      durationSeconds?: number,
    ) =>
      ipcRenderer.invoke(
        IPC_CHANNELS.PROCESS_VIDEO_FILE,
        filePath,
        shaveId,
        shaveAutoApprove,
        projectId,
        durationSeconds,
      ),
    processVideoUrl: (url: string, shaveId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PROCESS_VIDEO_URL, url, shaveId),
    rerunTask: (
      intermediateOutput: string,
      videoUploadResult: VideoUploadResult,
      shaveId?: string,
    ) =>
      ipcRenderer.invoke(IPC_CHANNELS.RERUN_TASK, intermediateOutput, videoUploadResult, shaveId),
    onCloud360Event: (callback: (payload: unknown) => void) =>
      onIpcEvent(IPC_CHANNELS.CLOUD360_EVENT, callback),
  },
  youtube: {
    startAuth: () => ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_START_AUTH),
    getAuthStatus: () => ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_GET_AUTH_STATUS),
    getCurrentUser: () => ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_GET_CURRENT_USER),
    disconnect: () => ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_DISCONNECT),
    refreshToken: () => ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_REFRESH_TOKEN),
    uploadVideo: () => ipcRenderer.invoke(IPC_CHANNELS.YOUTUBE_UPLOAD_VIDEO),
    uploadRecordedVideo: (filePath?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.UPLOAD_RECORDED_VIDEO, filePath),
  },
  auth: {
    microsoft: {
      login: () => ipcRenderer.invoke(IPC_CHANNELS.MS_AUTH_LOGIN),
      logout: () => ipcRenderer.invoke(IPC_CHANNELS.MS_AUTH_LOGOUT),
      status: () => ipcRenderer.invoke(IPC_CHANNELS.MS_AUTH_STATUS),
      accountInfo: () => ipcRenderer.invoke(IPC_CHANNELS.MS_AUTH_ACCOUNT_INFO),
    },
    identityServer: {
      login: () => ipcRenderer.invoke(IPC_CHANNELS.IS_AUTH_LOGIN),
      logout: () => ipcRenderer.invoke(IPC_CHANNELS.IS_AUTH_LOGOUT),
      status: () => ipcRenderer.invoke(IPC_CHANNELS.IS_AUTH_STATUS),
      accountInfo: () => ipcRenderer.invoke(IPC_CHANNELS.IS_AUTH_ACCOUNT_INFO),
    },
  },
  screenRecording: {
    start: (sourceId?: string) => ipcRenderer.invoke(IPC_CHANNELS.START_SCREEN_RECORDING, sourceId),
    startTimer: () => ipcRenderer.invoke(IPC_CHANNELS.START_RECORDING_TIMER),
    stop: (videoData: Uint8Array) =>
      ipcRenderer.invoke(IPC_CHANNELS.STOP_SCREEN_RECORDING, videoData),
    listSources: () => ipcRenderer.invoke(IPC_CHANNELS.LIST_SCREEN_SOURCES),
    cleanupTempFile: (filePath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.CLEANUP_TEMP_FILE, filePath),
    hasAudio: (filePath: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.CHECK_VIDEO_HAS_AUDIO, filePath),
    showControlBar: (cameraDeviceId?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHOW_CONTROL_BAR, cameraDeviceId),
    highlightSourceSelection: async (sourceId?: string | null) =>
      await ipcRenderer.invoke(IPC_CHANNELS.HIGHLIGHT_SCREEN_SOURCE_SELECTION, sourceId),
    hideControlBar: () => ipcRenderer.invoke(IPC_CHANNELS.HIDE_CONTROL_BAR),
    stopFromControlBar: () => ipcRenderer.invoke(IPC_CHANNELS.STOP_RECORDING_FROM_CONTROL_BAR),
    minimizeMainWindow: () => ipcRenderer.invoke(IPC_CHANNELS.MINIMIZE_MAIN_WINDOW),
    restoreMainWindow: () => ipcRenderer.invoke(IPC_CHANNELS.RESTORE_MAIN_WINDOW),
    // System audio loopback APIs (provided by electron-audio-loopback package)
    enableLoopbackAudio: () => ipcRenderer.invoke(IPC_CHANNELS.ENABLE_LOOPBACK_AUDIO),
    disableLoopbackAudio: () => ipcRenderer.invoke(IPC_CHANNELS.DISABLE_LOOPBACK_AUDIO),
    onStopRequest: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on("stop-recording-request", listener);
      return () => ipcRenderer.removeListener("stop-recording-request", listener);
    },
    onOpenSourcePicker: (callback: () => void) => {
      const listener = () => callback();
      ipcRenderer.on(IPC_CHANNELS.OPEN_SOURCE_PICKER, listener);
      return () => ipcRenderer.removeListener(IPC_CHANNELS.OPEN_SOURCE_PICKER, listener);
    },
  },
  controlBar: {
    onTimeUpdate: (callback: (time: string) => void) => {
      const listener = (_: unknown, time: string) => callback(time);
      ipcRenderer.on("update-recording-time", listener);
      return () => ipcRenderer.removeListener("update-recording-time", listener);
    },
    // Pull the current recording time once the renderer has mounted and
    // subscribed, so a late-loading control bar isn't stuck on 00:00 (#870).
    getCurrentTime: (): Promise<string | null> =>
      ipcRenderer.invoke(IPC_CHANNELS.GET_RECORDING_TIME),
  },
  workflow: {
    onProgressNeo: (callback: (progress: unknown) => void) =>
      onIpcEvent(IPC_CHANNELS.WORKFLOW_PROGRESS_NEO, callback),
    retryFromStage: (stage: keyof WorkflowState, shaveId?: string, customPrompt?: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_RETRY_FROM_STAGE, stage, shaveId, customPrompt),
    getState: (shaveId: string): Promise<GetWorkflowStateResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_GET_STATE, shaveId),
    getRetryStatus: (shaveId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_GET_RETRY_STATUS, shaveId),
    cancelRetry: (shaveId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_CANCEL_RETRY, shaveId),
    stop: (shaveId: string) => ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_STOP, shaveId),
    retryShave: (shaveId: string) => ipcRenderer.invoke(IPC_CHANNELS.WORKFLOW_RETRY_SHAVE, shaveId),
  },
  cloud360: {
    listProjects: () => ipcRenderer.invoke(IPC_CHANNELS.CLOUD360_LIST_PROJECTS),
    checkCredits: () => ipcRenderer.invoke(IPC_CHANNELS.CLOUD360_CHECK_CREDITS),
  },
  llm: {
    setConfig: (config: unknown) => ipcRenderer.invoke(IPC_CHANNELS.LLM_SET_CONFIG, config),
    getConfig: () => ipcRenderer.invoke(IPC_CHANNELS.LLM_GET_CONFIG),
    clearConfig: () => ipcRenderer.invoke(IPC_CHANNELS.LLM_CLEAR_CONFIG),
    checkHealth: () => ipcRenderer.invoke(IPC_CHANNELS.LLM_CHECK_HEALTH),
    checkOrchestratorReadiness: () =>
      ipcRenderer.invoke(IPC_CHANNELS.LLM_CHECK_ORCHESTRATOR_READINESS),
  },
  mcp: {
    processMessage: (
      prompt: string,
      videoUploadResult?: VideoUploadResult,
      options?: { serverFilter?: string[] },
    ) => ipcRenderer.invoke(IPC_CHANNELS.MCP_PROCESS_MESSAGE, prompt, videoUploadResult, options),
    prefillPrompt: (text: string) => ipcRenderer.send(IPC_CHANNELS.MCP_PREFILL_PROMPT, text),
    onPrefillPrompt: (callback: (text: string) => void) =>
      onIpcEvent<string>(IPC_CHANNELS.MCP_PREFILL_PROMPT, callback),
    onStepUpdate: (
      callback: (step: {
        type: "start" | "reasoning" | "tool_call" | "tool_result" | "final_result" | "tool_denied";
        message?: string;
        toolName?: string;
        serverName?: string;
        reasoning?: string;
        args?: unknown;
        result?: unknown;
        error?: string;
        requestId?: string;
        autoApproveAt?: number;
      }) => void,
    ) => onIpcEvent(IPC_CHANNELS.MCP_STEP_UPDATE, callback),
    addToolToWhitelist: (toolName: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_ADD_TOOL_TO_WHITELIST, { toolName }),
    listServers: () => ipcRenderer.invoke(IPC_CHANNELS.MCP_LIST_SERVERS),
    addServerAsync: (config: MCPServerConfig) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_ADD_SERVER, config),
    updateServerAsync: (serverId: string, config: MCPServerConfig) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_UPDATE_SERVER, serverId, config),
    removeServerAsync: (serverId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_REMOVE_SERVER, serverId),
    checkServerHealthAsync: (serverId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_CHECK_SERVER_HEALTH, serverId),
    listServerTools: (serverId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_LIST_SERVER_TOOLS, serverId),
    clearTokensAsync: (serverId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_CLEAR_TOKENS, serverId),
    reauthorizeAsync: (serverId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.MCP_REAUTHORIZE, serverId),
  },
  settings: {
    getAllPrompts: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET_ALL_PROMPTS),
    getTemplates: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET_TEMPLATES),
    addPrompt: (prompt: {
      name: string;
      content: string;
      description?: string;
      selectedMcpServerIds?: string[];
    }) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_ADD_PROMPT, prompt),
    updatePrompt: (
      id: string,
      updates: {
        name?: string;
        content?: string;
        description?: string;
        selectedMcpServerIds?: string[];
      },
    ) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE_PROMPT, id, updates),
    deletePrompt: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_DELETE_PROMPT, id),
    clearCustomPrompts: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_CLEAR_CUSTOM_PROMPTS),
  },
  userInteraction: {
    getCurrentRequest: () => ipcRenderer.invoke(IPC_CHANNELS.USER_INTERACTION_GET_CURRENT),
    sendResponse: (responseData: unknown) =>
      ipcRenderer.invoke(IPC_CHANNELS.USER_INTERACTION_RESPONSE, responseData),
    onRequest: (callback: (request: unknown) => void) =>
      onIpcEvent(IPC_CHANNELS.USER_INTERACTION_REQUEST, callback),
  },
  releaseChannel: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.RELEASE_CHANNEL_GET),
    set: (channel: ReleaseChannel) => ipcRenderer.invoke(IPC_CHANNELS.RELEASE_CHANNEL_SET, channel),
    listReleases: () => ipcRenderer.invoke(IPC_CHANNELS.RELEASE_CHANNEL_LIST_RELEASES),
    checkUpdates: () => ipcRenderer.invoke(IPC_CHANNELS.RELEASE_CHANNEL_CHECK_UPDATES),
    getCurrentVersion: () => ipcRenderer.invoke(IPC_CHANNELS.RELEASE_CHANNEL_GET_CURRENT_VERSION),
    onDownloadProgress: (
      callback: (progress: { percent: number; transferred: number; total: number }) => void,
    ) => onIpcEvent(IPC_CHANNELS.RELEASE_CHANNEL_DOWNLOAD_PROGRESS, callback),
  },
  userSettings: {
    get: () => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET),
    update: (patch: Partial<UserSettings>) =>
      ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_UPDATE, patch),
    onHotkeyUpdate: (callback: (hotkeys: Hotkeys) => void) =>
      onIpcEvent(IPC_CHANNELS.SETTINGS_HOTKEY_UPDATE, callback),
    getLanguage: (): Promise<AppLanguage> => ipcRenderer.invoke(IPC_CHANNELS.SETTINGS_GET_LANGUAGE),
    onLanguageUpdate: (callback: (language: AppLanguage) => void) =>
      onIpcEvent(IPC_CHANNELS.SETTINGS_LANGUAGE_UPDATE, callback),
  },
  app: {
    restart: () => ipcRenderer.invoke(IPC_CHANNELS.APP_RESTART),
    openExternal: (url: string) => ipcRenderer.invoke(IPC_CHANNELS.APP_OPEN_EXTERNAL, url),
    onProtocolError: (callback: (message: string) => void) =>
      onIpcEvent<string>(IPC_CHANNELS.PROTOCOL_ERROR, callback),
  },
  portal: {
    getMyProjects: () => ipcRenderer.invoke(IPC_CHANNELS.PORTAL_GET_MY_PROJECTS),
    cancelWorkItem: (workItemId: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.PORTAL_CANCEL_WORK_ITEM, workItemId),
  },
  shave: {
    create: (
      shaveData: CreateShaveData,
      videoFile?: CreateVideoData,
      videoSource?: CreateVideoSourceData,
    ) => ipcRenderer.invoke(IPC_CHANNELS.SHAVE_CREATE, shaveData, videoFile, videoSource),
    attachVideoSource: (shaveId: string, videoSource: CreateVideoSourceData) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHAVE_ATTACH_VIDEO_SOURCE, shaveId, videoSource),
    getById: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SHAVE_GET_BY_ID, id),
    getAll: () => ipcRenderer.invoke(IPC_CHANNELS.SHAVE_GET_ALL),
    findByVideoUrl: (videoEmbedUrl: string) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHAVE_FIND_BY_VIDEO_URL, videoEmbedUrl),
    update: (id: string, data: UpdateShaveData) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHAVE_UPDATE, id, data),
    updateStatus: (id: string, status: ShaveStatus) =>
      ipcRenderer.invoke(IPC_CHANNELS.SHAVE_UPDATE_STATUS, id, status),
    delete: (id: string) => ipcRenderer.invoke(IPC_CHANNELS.SHAVE_DELETE, id),
  },
  telemetry: {
    getSettings: () => ipcRenderer.invoke(IPC_CHANNELS.TELEMETRY_GET_SETTINGS),
    updateSettings: (settings: Partial<TelemetrySettings>) =>
      ipcRenderer.invoke(IPC_CHANNELS.TELEMETRY_UPDATE_SETTINGS, settings),
    getConsentStatus: () => ipcRenderer.invoke(IPC_CHANNELS.TELEMETRY_GET_CONSENT_STATUS),
    requestConsent: (consent: { granted: boolean; userId?: string }) =>
      ipcRenderer.invoke(IPC_CHANNELS.TELEMETRY_REQUEST_CONSENT, consent),
  },
  // Camera window
  onSetCameraDevice: (callback: (deviceId: string) => void) => {
    const listener = (_: IpcRendererEvent, deviceId: string) => callback(deviceId);
    ipcRenderer.on("set-camera-device", listener);
    return () => ipcRenderer.removeListener("set-camera-device", listener);
  },
  cameraReady: () => ipcRenderer.send("camera-ready"),
};

contextBridge.exposeInMainWorld("electronAPI", electronAPI);

export type ElectronAPI = typeof electronAPI;
