import type { InteractionRequest, ToolApprovalPayload } from "@shared/types/user-interaction";
import { Terminal } from "lucide-react";
import { type ReactElement, useCallback, useEffect, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { i18n } from "@/i18n";
import { describeError, resultError } from "@/utils/backend-message";
import { ipcClient } from "../../services/ipc-client";
import { parseToolName, splitToolName } from "../../utils";
import { LoadingState } from "../common/LoadingState";
import { AzureDevOpsIcon } from "../settings/mcp/devops/devops-icon";
import { GitHubIcon } from "../settings/mcp/github/github-icon";
import { AtlassianIcon } from "../settings/mcp/jira/atlassian";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "../ui/accordion";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Textarea } from "../ui/textarea";

interface ApprovalDialogProps {
  request: InteractionRequest;
  onSubmit: (data: unknown) => Promise<void>;
  error?: string | null;
}
function getServiceIcon(serverName: string | null): ReactElement {
  const lower = serverName?.toLowerCase() ?? "";
  if (lower.includes("github")) {
    return <GitHubIcon className="w-5 h-5" />;
  }
  if (lower.includes("azure") || lower.includes("devops")) {
    return <AzureDevOpsIcon className="w-5 h-5" />;
  }
  if (lower.includes("jira") || lower.includes("atlassian")) {
    return <AtlassianIcon className="w-5 h-5" />;
  }
  return <Terminal className="w-5 h-5 text-white/70" />;
}

/**
 * Plain-language explanations of why specific tools are needed, so non-technical
 * users can make an informed choice (issue #783 AC2, shortened further per #968).
 * Returns null for tools without a bespoke explanation, in which case the generic
 * description is used.
 *
 * Keyed on the raw, unformatted tool id (the segment after any server prefix) via
 * the shared {@link splitToolName} so it survives both MCP separators ("__" and ".").
 */
function getToolPurpose(rawToolName: string): string | null {
  switch (splitToolName(rawToolName).tool) {
    case "capture_video_frame":
      return i18n.t("workflow:approval.captureFramePurpose");
    default:
      return null;
  }
}

/** The dialog's buttons, in the order the "More info" list explains them. */
const APPROVAL_OPTIONS = ["allow", "allowAlways", "review", "stop"] as const;

type ApprovalAction =
  | { kind: "approve"; whitelist?: boolean }
  | { kind: "deny_stop"; feedback?: string }
  | { kind: "request_changes"; feedback: string };

type ApprovalActionKind = ApprovalAction["kind"];

export function ApprovalDialog({ request, onSubmit, error: pError }: ApprovalDialogProps) {
  const { t } = useTranslation(["workflow", "common"]);
  const payload = request.payload as ToolApprovalPayload;
  const { toolName } = payload;
  const autoApproveAt = request.autoApproveAt;

  // Which action is in flight, so each button shows its own progress label ("Stopping..." vs
  // "Processing...") while the rest stay disabled.
  const [pendingAction, setPendingAction] = useState<ApprovalActionKind | null>(null);
  const approvalSubmitting = pendingAction !== null;
  const [localError, setLocalError] = useState<string | null>(null);
  const [autoApprovalCountdown, setAutoApprovalCountdown] = useState<number | null>(null);
  const [showCorrectionForm, setShowCorrectionForm] = useState(false);
  const [correctionText, setCorrectionText] = useState("");

  const displayError = pError || localError;

  // Reset internal state when request changes
  useEffect(() => {
    setPendingAction(null);
    setLocalError(null);
    setShowCorrectionForm(false);
    setCorrectionText("");
    setAutoApprovalCountdown(null);
  }, []);

  const resolveToolApproval = useCallback(
    async (action: ApprovalAction) => {
      setPendingAction(action.kind);
      setLocalError(null);
      try {
        if (action.kind === "approve" && action.whitelist) {
          if (!toolName) {
            throw resultError(undefined, i18n.t("workflow:approval.toolNameMissing"));
          }
          const whitelistResponse = await ipcClient.mcp.addToolToWhitelist(toolName);
          if (!whitelistResponse?.success) {
            throw resultError(undefined, i18n.t("workflow:approval.whitelistFailed"));
          }
        }

        const decisionPayload = (() => {
          if (action.kind === "request_changes") {
            const trimmed = action.feedback.trim();
            if (!trimmed) {
              throw resultError(undefined, i18n.t("workflow:approval.correctionRequired"));
            }
            return { kind: action.kind, feedback: trimmed } as const;
          }
          if (action.kind === "deny_stop") {
            return action.feedback?.trim()
              ? { kind: action.kind, feedback: action.feedback.trim() }
              : { kind: action.kind };
          }
          return { kind: "approve" } as const;
        })();

        await onSubmit(decisionPayload);
      } catch (error) {
        setLocalError(describeError(error));
        setPendingAction(null); // Only stop loading on error, otherwise allow parent to unmount
      }
    },
    [toolName, onSubmit],
  );

  useEffect(() => {
    if (!autoApproveAt) {
      setAutoApprovalCountdown(null);
      return;
    }

    const updateCountdown = () => {
      const remainingMs = autoApproveAt - Date.now();
      setAutoApprovalCountdown(Math.max(0, Math.ceil(remainingMs / 1000)));
    };

    updateCountdown();

    const intervalId = window.setInterval(updateCountdown, 500);
    const timeoutDelay = Math.max(0, autoApproveAt - Date.now());
    const timeoutId = window.setTimeout(() => {
      updateCountdown();
      void resolveToolApproval({ kind: "approve" });
    }, timeoutDelay);

    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(timeoutId);
    };
  }, [autoApproveAt, resolveToolApproval]);

  // Always open if we have a request
  const isOpen = true;

  const readableToolInfo = toolName ? parseToolName(toolName) : null;
  const dialogTitle = readableToolInfo
    ? t("approval.titleForTool", { tool: readableToolInfo.tool })
    : t("approval.title");

  // Some tools have a clear, user-facing purpose that non-technical users benefit
  // from understanding (issue #783 AC2, shortened further per #968). Keyed on the raw,
  // unformatted tool id so it survives both MCP separators ("__" and ".") and any
  // display-label changes.
  const toolPurpose = toolName ? getToolPurpose(toolName) : null;
  const dialogDescription =
    toolPurpose ??
    (readableToolInfo?.server
      ? t("approval.descriptionForTool", {
          tool: readableToolInfo.tool,
          server: readableToolInfo.server,
        })
      : t("approval.description"));

  return (
    <AlertDialog open={isOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="flex items-center gap-3">
            <div className="flex-shrink-0 w-5 h-5">
              {getServiceIcon(readableToolInfo?.server ?? null)}
            </div>
            <AlertDialogTitle>{dialogTitle}</AlertDialogTitle>
          </div>
          <AlertDialogDescription>{dialogDescription}</AlertDialogDescription>
        </AlertDialogHeader>
        {!showCorrectionForm && (
          <Accordion type="single" collapsible>
            <AccordionItem value="more-info">
              <AccordionTrigger className="flex-row-reverse justify-end gap-1.5 text-sm font-normal text-white/70">
                {t("approval.moreInfo")}
              </AccordionTrigger>
              <AccordionContent className="pt-1 pb-1">
                <ul className="space-y-1.5 text-sm text-white/70">
                  {APPROVAL_OPTIONS.map((option) => (
                    <li key={option}>
                      <Trans
                        t={t}
                        i18nKey={`approval.options.${option}`}
                        components={{ name: <span className="font-medium text-white/90" /> }}
                      />
                    </li>
                  ))}
                </ul>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        )}
        {autoApprovalCountdown !== null && (
          <p className="text-xs text-yellow-300">
            {t("approval.autoApproving", { seconds: autoApprovalCountdown })}
          </p>
        )}
        {displayError && <p className="text-red-400 text-sm">{displayError}</p>}
        {showCorrectionForm && (
          <div className="space-y-2">
            <div className="space-y-1">
              <Label htmlFor="tool-correction-text">{t("approval.shareCorrections")}</Label>
              <Textarea
                id="tool-correction-text"
                rows={4}
                placeholder={t("approval.correctionPlaceholder")}
                value={correctionText}
                onChange={(event) => setCorrectionText(event.target.value)}
                disabled={approvalSubmitting}
              />
            </div>
            <p className="text-xs text-white/60">{t("approval.correctionHint")}</p>
          </div>
        )}
        <AlertDialogFooter className="flex flex-col gap-2 sm:flex-row sm:justify-end">
          {showCorrectionForm ? (
            <>
              <Button
                type="button"
                variant="ghost"
                disabled={approvalSubmitting}
                onClick={(event) => {
                  event.preventDefault();
                  setShowCorrectionForm(false);
                  setCorrectionText("");
                }}
              >
                {t("common:cancel")}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={approvalSubmitting}
                onClick={(event) => {
                  event.preventDefault();
                  void resolveToolApproval({
                    kind: "deny_stop",
                    feedback: correctionText.trim() || undefined,
                  });
                }}
              >
                {pendingAction === "deny_stop" ? (
                  <span className="flex items-center gap-2">
                    <LoadingState inline />
                    {t("approval.cancelling")}
                  </span>
                ) : (
                  t("approval.dontAllow")
                )}
              </Button>
              <Button
                type="button"
                disabled={approvalSubmitting || !correctionText.trim().length}
                onClick={(event) => {
                  event.preventDefault();
                  const trimmed = correctionText.trim();
                  if (!trimmed) {
                    return;
                  }
                  void resolveToolApproval({ kind: "request_changes", feedback: trimmed });
                }}
              >
                {pendingAction === "request_changes" ? (
                  <span className="flex items-center gap-2">
                    <LoadingState inline />
                    {t("approval.sending")}
                  </span>
                ) : (
                  t("approval.sendCorrection")
                )}
              </Button>
            </>
          ) : (
            <>
              <Button
                type="button"
                variant="destructiveOutline"
                className="sm:mr-auto"
                disabled={approvalSubmitting}
                onClick={(event) => {
                  event.preventDefault();
                  void resolveToolApproval({ kind: "deny_stop" });
                }}
              >
                {pendingAction === "deny_stop" ? (
                  <span className="flex items-center gap-2">
                    <LoadingState inline />
                    {t("stopping")}
                  </span>
                ) : (
                  t("stop")
                )}
              </Button>
              <AlertDialogCancel
                disabled={approvalSubmitting}
                onClick={(event) => {
                  event.preventDefault();
                  setShowCorrectionForm(true);
                }}
              >
                {t("approval.review")}
              </AlertDialogCancel>
              <Button
                type="button"
                variant="secondary"
                disabled={approvalSubmitting || !toolName}
                onClick={(event) => {
                  event.preventDefault();
                  void resolveToolApproval({ kind: "approve", whitelist: true });
                }}
              >
                {pendingAction === "approve" ? (
                  <span className="flex items-center gap-2">
                    <LoadingState inline />
                    {t("common:saving")}
                  </span>
                ) : (
                  t("approval.allowAlways")
                )}
              </Button>
              <AlertDialogAction
                disabled={approvalSubmitting}
                onClick={(event) => {
                  event.preventDefault();
                  void resolveToolApproval({ kind: "approve" });
                }}
              >
                {pendingAction === "approve" ? (
                  <span className="flex items-center gap-2">
                    <LoadingState inline />
                    {t("approval.processing")}
                  </span>
                ) : (
                  t("approval.allow")
                )}
              </AlertDialogAction>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
