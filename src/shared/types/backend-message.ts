/**
 * Every backend message the UI can translate, with the params its text uses. The texts are in
 * shared/locales/<language>/backend.json under the same keys; app-error.test.ts keeps them in step.
 *
 * Give a code to anything a user meets in normal use and can act on. Internal errors don't need
 * one: the UI shows their English text.
 */
export const BACKEND_MESSAGE_PARAMS = {
  "auth.failed": [],
  "auth.timedOut": [],
  "auth.cancelled": [],
  "auth.disconnectFailed": [],
  "auth.noAccessToken": [],
  "youtube.notSignedIn": [],
  "youtube.backendUnreachable": [],
  "youtube.authStartFailed": [],
  "youtube.authTimedOut": [],
  "youtube.authDeclined": [],
  "youtube.authIncomplete": [],
  "youtube.noChannelOnConnect": [],
  "youtube.noChannelOnUpload": [],
  "youtube.uploadFailed": [],
  "youtube.uploadFailedWithReason": ["detail"],
  "youtube.metadataUpdateFailed": ["detail"],
  "video.fileNotFound": [],
  "video.fileMissing": [],
  "video.originalFileMissing": [],
  "video.originalUrlMissing": [],
  "video.downloadFailed": ["detail"],
  "video.downloaderMissing": ["detail"],
  "video.noAudio": [],
  "video.noSpeech": [],
  "workflow.alreadyRunning": [],
  "workflow.stillRunning": [],
  "workflow.retryInProgress": [],
  "workflow.cannotRetryStage": ["stage"],
  "workflow.checkpointMissing": [],
  "workflow.cannotResume": ["stage", "missing"],
  "workflow.stoppedByUser": [],
  "workflow.unverified": [],
  "workflow.outOfRoom": [],
  "workflow.contentFiltered": [],
  "workflow.taskTimedOut": [],
  "workflow.noWorkItem": [],
  "workflow.projectsUnavailable": ["detail"],
  "workflow.cannotStop": [],
  "workflow.cannotRetryShave": [],
  "recording.permissionDenied": [],
  "recording.noSources": [],
  "recording.sourceNotFound": [],
  "recording.noVideoData": [],
  "shortcut.inUse": ["shortcut"],
  "llm.notConfigured": [],
  "llm.requestFailed": ["detail"],
  "llm.transcriptionNotConfigured": [],
  "llm.transcriptionUnsupported": ["provider"],
  "mcp.duplicateName": ["name"],
  "mcp.nameRequired": [],
  "mcp.nameReserved": ["name"],
  "mcp.nameInvalid": ["name"],
  "mcp.urlRequired": [],
  "mcp.urlInvalid": ["url", "name"],
  "mcp.commandRequired": [],
  "mcp.noServers": [],
  "mcp.noSelectedServers": ["servers"],
  "mcp.noTools": ["total", "succeeded", "failed"],
  "mcp.noSelectedTools": ["total", "succeeded", "failed", "servers"],
  "mcp.signInRequired": [],
  "mcp.oauthTimedOut": [],
  "mcp.oauthSessionExpired": [],
  "mcp.signInExpired": [],
  "mcp.accountNotLinked": [],
  "mcp.oauthDeclined": [],
  "mcp.oauthStartTimedOut": [],
  "mcp.oauthStartUnreachable": [],
  "mcp.oauthStartFailed": ["detail"],
  "mcp.oauthResultTimedOut": [],
  "mcp.oauthResultUnreachable": [],
  "claude.notInstalled": [],
  "claude.notSignedIn": [],
  "claude.launchFailed": ["detail"],
  "claude.versionCheckFailed": [],
  "claude.timedOut": ["seconds"],
  "claude.startFailed": ["detail"],
  "claude.bridgeNotRunning": [],
  "claude.exited": ["exitCode"],
  "claude.exitedWithOutput": ["exitCode", "detail"],
  "releases.rateLimited": [],
  "releases.rateLimitedCached": [],
  "releases.fetchFailed": [],
  "releases.fetchFailedWithReason": ["detail"],
  "releases.packagedOnly": [],
  "releases.noneForPr": ["number"],
  "releases.manifestMissing": [],
  "health.ok": [],
  "health.tools": ["count"],
  "health.model": ["model"],
  "step.claudeStarted": [],
  "step.toolCancelled": [],
  "step.toolCancelledWithFeedback": ["feedback"],
  "step.feedback": ["feedback"],
  "step.changesRequested": [],
} as const satisfies Record<string, readonly string[]>;

export type BackendMessageCode = keyof typeof BACKEND_MESSAGE_PARAMS;

export type BackendMessageParams<Code extends BackendMessageCode = BackendMessageCode> = Record<
  (typeof BACKEND_MESSAGE_PARAMS)[Code][number],
  string | number
>;

/** Leaves the params argument out for a message that has none. */
export type BackendMessageArgs<Code extends BackendMessageCode> =
  (typeof BACKEND_MESSAGE_PARAMS)[Code] extends readonly []
    ? [code: Code]
    : [code: Code, params: BackendMessageParams<Code>];

/** Params after a trip through IPC or JSON, where their link to the code is lost. */
export type SerializedParams = Record<string, string | number>;

/** Sent next to an `error` text, which stays English for logs and as a fallback. */
export interface ErrorCodeFields {
  errorCode?: string;
  errorParams?: SerializedParams;
}

/** Sent next to a text that isn't an error, such as a status, warning or workflow step. */
export interface MessageCodeFields {
  messageCode?: string;
  messageParams?: SerializedParams;
}

export interface ErrorInfo extends ErrorCodeFields {
  error: string;
}

export function isBackendMessageCode(code: unknown): code is BackendMessageCode {
  return typeof code === "string" && Object.keys(BACKEND_MESSAGE_PARAMS).includes(code);
}
