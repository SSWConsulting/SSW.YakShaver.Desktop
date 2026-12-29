import { Check, Undo2, Wrench, X } from "lucide-react";
import type React from "react";
import { useTranslation } from "react-i18next";
import { getStepMessage } from "@/utils/backend-message";
import { type MCPStep, MCPStepType } from "../../types";
import { formatToolName } from "../../utils";
import { LoadingState } from "../common/LoadingState";
import { JsonDetails } from "./JsonDetails";
import { ReasoningStep } from "./ReasoningStep";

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
          summaryClassName="text-zinc-300 hover:text-zinc-200 transition-colors"
          contentClassName="text-zinc-200 max-h-[200px] overflow-y-auto"
        />
      )}
    </div>
  );
}

function ToolCallStep({ toolName, args }: { toolName?: string; args?: unknown }) {
  const { t } = useTranslation("workflow");
  const hasArgs = typeof args === "object" && args !== null && Object.keys(args).length > 0;

  return (
    <div className="space-y-1">
      <div className="text-purple-200 font-medium flex items-center gap-2">
        <Wrench className="w-4 h-4" />
        {toolName ? formatToolName(toolName) : t("steps.unknownTool")}
      </div>
      {hasArgs && (
        <JsonDetails
          label={t("steps.arguments")}
          data={args}
          className="ml-4"
          summaryClassName="text-zinc-300 hover:text-zinc-100 transition-colors"
          contentClassName="text-zinc-200"
        />
      )}
    </div>
  );
}

interface UndoStagePanelProps {
  steps: MCPStep[];
  status: "idle" | "in_progress" | "completed" | "error";
  stepsRef: React.RefObject<HTMLDivElement | null>;
}

const StatusBadge = ({ status }: { status: UndoStagePanelProps["status"] }) => {
  if (status === "in_progress") {
    return <LoadingState inline className="w-4 h-4 text-purple-200" />;
  }
  if (status === "completed") {
    return <Check className="w-4 h-4 text-green-300" />;
  }
  if (status === "error") {
    return <X className="w-4 h-4 text-red-400" />;
  }
  return null;
};

export function UndoStagePanel({ steps, status, stepsRef }: UndoStagePanelProps) {
  const { t } = useTranslation("workflow");
  return (
    <div className="border border-purple-500/40 rounded-xl bg-purple-500/10 backdrop-blur px-4 py-3 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-purple-100 font-semibold">
          <Undo2 className="w-4 h-4" />
          {t("undo.title")}
        </div>
        <StatusBadge status={status} />
      </div>

      <div
        ref={stepsRef}
        className="bg-black/40 border border-purple-500/30 rounded-md p-3 max-h-[400px] overflow-y-auto space-y-2"
      >
        {steps.length === 0 ? (
          <p className="text-sm text-purple-100/70">{t("undo.starting")}</p>
        ) : (
          steps.map((step) => (
            <div
              key={step.timestamp}
              className="border-l-2 border-purple-400/50 pl-3 py-1 space-y-1 text-white/90"
            >
              {step.type === MCPStepType.START && (
                <div className="text-purple-200 font-medium flex items-center gap-2">
                  <Undo2 className="w-4 h-4" />
                  {getStepMessage(step) || t("undo.started")}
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
              {step.type === MCPStepType.FINAL_RESULT && (
                <div className="text-purple-100 font-medium flex items-center gap-2">
                  <Check className="w-4 h-4" />
                  {getStepMessage(step) || t("undo.completed")}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
