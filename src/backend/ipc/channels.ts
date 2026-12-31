export const IPC_CHANNELS = {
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
  HIGHLIGHT_SCREEN_SOURCE_SELECTION: "highlight-screen-source-selection",
  CLEANUP_TEMP_FILE: "cleanup-temp-file",
  TRIGGER_TRANSCRIPTION: "trigger-transcription",
  SHOW_CONTROL_BAR: "show-control-bar",
  HIDE_CONTROL_BAR: "hide-control-bar",
  RECORDING_TIME_UPDATE: "recording-time-update",
  // Renderer -> main handshake: the control bar asks for the current recording
  // time once it has mounted and subscribed, so a late-loading renderer is
  // synced regardless of load/subscribe timing (#870).
  GET_RECORDING_TIME: "get-recording-time",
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
  // Retry from the shave list: resumes the failed stage, or starts over when its data is gone.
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
  SETTINGS_HOTKEY_UPDATE: "settings:hotkey-update",

  // Release Channel
  RELEASE_CHANNEL_GET: "release-channel:get",
  RELEASE_CHANNEL_SET: "release-channel:set",
  RELEASE_CHANNEL_LIST_RELEASES: "release-channel:list-releases",
  RELEASE_CHANNEL_CHECK_UPDATES: "release-channel:check-updates",
  RELEASE_CHANNEL_GET_CURRENT_VERSION: "release-channel:get-current-version",
  RELEASE_CHANNEL_DOWNLOAD_PROGRESS: "release-channel:download-progress",

  // General Settings
  SETTINGS_GET: "settings:get",
  SETTINGS_UPDATE: "settings:update",
  SETTINGS_GET_LANGUAGE: "settings:get-language",
  SETTINGS_LANGUAGE_UPDATE: "settings:language-update",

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
