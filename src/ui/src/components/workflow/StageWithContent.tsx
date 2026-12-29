import { AlertTriangle, Check, Play, Wrench, X } from "lucide-react";
import type React from "react";
import { useTranslation } from "react-i18next";
import { getStepMessage, translateError } from "@/utils/backend-message";
import { type MCPStep, MCPStepType, type MetadataPreview, type VideoChapter } from "../../types";
import { formatToolName, isErrorStep } from "../../utils";
import { JsonDetails } from "./JsonDetails";
import { ReasoningStep } from "./ReasoningStep";

interface StageWithContentProps {
  stage: string;
  payload: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function getVideoUrl(payload: unknown): string | undefined {
  if (typeof payload === "string") {
    return payload;
  }

  if (!isRecord(payload)) {
    return undefined;
  }

  const uploadResult = isRecord(payload.uploadResult) ? payload.uploadResult : undefined;
  const uploadData = uploadResult && isRecord(uploadResult.data) ? uploadResult.data : undefined;

  if (typeof uploadData?.url === "string") {
    return uploadData.url;
  }

  if (typeof payload.url === "string") {
    return payload.url;
  }

  if (typeof payload.downloadUrl === "string") {
    return payload.downloadUrl;
  }

  return undefined;
}

function VideoUrlContent({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      className="text-sm text-blue-300 hover:text-blue-200 break-all"
    >
      {url}
    </a>
  );
}

function ToolResultError({ error }: { error: string }) {
  const { t } = useTranslation("workflow");
  return (
    <div className="text-red-400 flex items-center gap-1">
      <X className="w-3 h-3" />
      {t("steps.error", { error })}
    </div>
  );
}

function ToolResultSuccess({ result }: { result: unknown }) {
  const { t } = useTranslation("workflow");
  return (
    <div className="space-y-1">
      {result !== undefined && result !== null && (
        <JsonDetails
          label={t("steps.result")}
          data={result}
          summaryClassName="text-zinc-400 hover:text-zinc-400/80"
          contentClassName="text-zinc-400 max-h-[200px] overflow-y-auto whitespace-pre-wrap break-all"
        />
      )}
    </div>
  );
}

function ToolDeniedNotice({ message }: { message?: string }) {
  const { t } = useTranslation("workflow");
  return (
    <div className="text-red-400 flex items-center gap-2">
      <X className="w-3 h-3" />
      <span className="whitespace-pre-line">{message ?? t("steps.denied")}</span>
    </div>
  );
}

function MetadataPreviewCard({ preview, error }: { preview?: MetadataPreview; error?: string }) {
  const { t } = useTranslation("workflow");
  if (error) {
    return (
      <div className="p-3 bg-black/30 border border-white/10 rounded-md text-white/80 text-sm">
        {t("metadata.failed", { error })}
      </div>
    );
  }

  if (!preview) {
    return (
      <div className="p-3 bg-black/30 border border-white/10 rounded-md text-white/80 text-sm">
        {t("metadata.generating")}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <MetadataField label={t("metadata.title")}>
        <p className="text-white font-semibold">{preview.title}</p>
      </MetadataField>
      <MetadataField label={t("metadata.description")}>
        <pre className="text-sm text-white/80 whitespace-pre-wrap break-words font-sans overflow-hidden">
          {preview.description}
        </pre>
      </MetadataField>
      {preview.tags && preview.tags.length > 0 && (
        <MetadataField label={t("metadata.tags")}>
          <div className="flex flex-wrap gap-2">
            {preview.tags.map((tag) => (
              <span
                key={tag}
                className="text-xs uppercase tracking-wide px-2 py-1 rounded-full bg-white/10 text-white/80"
              >
                {tag}
              </span>
            ))}
          </div>
        </MetadataField>
      )}
      {preview.chapters && preview.chapters.length > 0 && (
        <MetadataField label={t("metadata.chapters")}>
          <div className="space-y-1">
            {preview.chapters.map((chapter) => (
              <ChapterRow key={`${chapter.timestamp}-${chapter.label}`} chapter={chapter} />
            ))}
          </div>
        </MetadataField>
      )}
    </div>
  );
}

function MetadataField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="p-3 bg-black/30 border border-white/10 rounded-md space-y-2">
      <p className="text-xs uppercase tracking-wide text-white/50">{label}</p>
      {children}
    </div>
  );
}

function ChapterRow({ chapter }: { chapter: VideoChapter }) {
  const timestamp = chapter.timestamp;
  return (
    <div className="flex items-center gap-3 text-sm text-white/80">
      <span className="font-mono text-white/60">{timestamp}</span>
      <span>{chapter.label}</span>
    </div>
  );
}

function ToolCallStep({ toolName, args }: { toolName?: string; args?: unknown }) {
  const { t } = useTranslation("workflow");
  const hasArgs =
    typeof args === "object" &&
    args !== null &&
    !Array.isArray(args) &&
    Object.keys(args).length > 0;

  return (
    <div className="space-y-1">
      <div className="font-medium flex items-center gap-2">
        <Wrench className="w-4 h-4" />
        {toolName ? formatToolName(toolName) : t("steps.unknownTool")}
      </div>
      {hasArgs && (
        <JsonDetails
          label={t("steps.arguments")}
          data={args}
          className="ml-4"
          summaryClassName="text-zinc-400 hover:text-zinc-400/80"
          contentClassName="text-zinc-400 whitespace-pre-wrap break-all"
        />
      )}
    </div>
  );
}

export function StageWithContent({ stage, payload }: StageWithContentProps) {
  const { t } = useTranslation("workflow");
  // If no payload or empty object, nothing to render
  if (!payload) return null;

  if (stage === "uploading_video" || stage === "downloading_video") {
    const url = getVideoUrl(payload);
    return url ? <VideoUrlContent url={url} /> : null;
  }

  // Handing executing_task (MCP Steps)
  if (stage === "executing_task" && isRecord(payload) && Array.isArray(payload.steps)) {
    const mcpSteps = payload.steps as MCPStep[];

    const errorSteps = mcpSteps.filter(isErrorStep);

    return (
      <div className="max-h-[400px] overflow-y-auto space-y-2">
        {errorSteps.length > 0 && (
          <div className="flex items-start gap-2 p-2 bg-amber-500/5 border border-amber-500/20 rounded text-amber-400/80 text-sm">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{t("steps.errorCount", { count: errorSteps.length })}</span>
          </div>
        )}
        {mcpSteps.map((step, idx) => {
          const isError = isErrorStep(step);
          return (
            <div
              // timestamp might be undefined or duplicated, using index as fallback
              key={`${step.timestamp}-${idx}`}
              className={
                isError
                  ? "border-l-2 border-amber-400/40 pl-3 py-1 bg-amber-500/5 rounded-r"
                  : "border-l-2 border-green-400/30 pl-3 py-1"
              }
            >
              {step.type === MCPStepType.START && (
                <div className="font-medium flex items-center gap-2">
                  <Play className="w-4 h-4" />
                  {getStepMessage(step) || t("steps.started")}
                </div>
              )}
              {step.type === MCPStepType.REASONING && step.reasoning && (
                <ReasoningStep reasoning={step.reasoning} />
              )}
              {step.type === MCPStepType.TOOL_CALL && (
                <ToolCallStep toolName={step.toolName} args={step.args} />
              )}
              {step.type === MCPStepType.TOOL_RESULT && (
                <div className="ml-4 space-y-1">
                  {step.error ? (
                    <ToolResultError error={step.error} />
                  ) : (
                    <ToolResultSuccess result={step.result} />
                  )}
                </div>
              )}
              {step.type === MCPStepType.TOOL_DENIED && (
                <div className="ml-4">
                  <ToolDeniedNotice message={getStepMessage(step)} />
                </div>
              )}
              {step.type === MCPStepType.FINAL_RESULT && (
                <div className="font-medium flex items-center gap-2">
                  <Check className="w-4 h-4" />
                  {getStepMessage(step) || t("steps.finished")}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  }

  if (stage === "selecting_prompt" && isRecord(payload)) {
    const { name, description, selectionReason } = payload as {
      name?: string;
      description?: string;
      selectionReason?: string;
    };
    return (
      <div className="space-y-2">
        <div className="font-medium text-sm">{name || t("steps.unknownProject")}</div>
        {description && <div className="text-xs text-white/70">{description}</div>}
        {selectionReason && (
          <div className="text-xs text-white/50 italic">
            {t("steps.reason", { reason: selectionReason })}
          </div>
        )}
      </div>
    );
  }

  if (stage === "transcribing" && typeof payload === "string") {
    return (
      <div className="text-sm whitespace-pre-wrap break-words overflow-hidden">
        {payload.trim()}
      </div>
    );
  }

  if (stage === "transcribing" && isRecord(payload) && typeof payload.transcriptText === "string") {
    return (
      <div className="text-sm whitespace-pre-wrap break-words overflow-hidden">
        {(payload.transcriptText as string).trim()}
      </div>
    );
  }

  if (stage === "updating_metadata" && isRecord(payload)) {
    const preview = isRecord(payload.metadataPreview)
      ? (payload.metadataPreview as unknown as MetadataPreview)
      : undefined;
    const error =
      typeof payload.metadataUpdateError === "string"
        ? payload.metadataUpdateError
        : typeof payload.error === "string"
          ? translateError({ ...payload, error: payload.error })
          : undefined;

    if (preview || error) {
      return <MetadataPreviewCard preview={preview} error={error} />;
    }
  }

  if (stage === "analyzing_transcript" || stage === "executing_task") {
    // Could be intermediate output or other json
    if (isRecord(payload) && payload.intermediateOutput) {
      return (
        <div className="text-xs font-mono whitespace-pre-wrap break-all overflow-hidden">
          {typeof payload.intermediateOutput === "string"
            ? payload.intermediateOutput
            : JSON.stringify(payload.intermediateOutput, null, 2)}
        </div>
      );
    }
  }

  // Fallback to JSON view
  return (
    <div className="text-xs font-mono whitespace-pre-wrap break-all overflow-hidden">
      {typeof payload === "string" ? payload : JSON.stringify(payload, null, 2)}
    </div>
  );
}
