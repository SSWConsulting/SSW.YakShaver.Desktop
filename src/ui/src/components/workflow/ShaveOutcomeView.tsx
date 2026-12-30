import {
  type FinalOutput,
  parseFinalOutput as parseFinalOutputEnvelope,
} from "@shared/utils/final-output";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { i18n } from "@/i18n";
import { getShaveTitle, getStatusVariant } from "@/lib/shave-utils";
import { cn } from "@/lib/utils";
import { describeError, resultError } from "@/utils/backend-message";
import { ipcClient } from "../../services/ipc-client";
import { type Shave, ShaveStatus } from "../../types";
import { LoadingState } from "../common/LoadingState";
import { Badge } from "../ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { FinalResultPanel } from "./FinalResultPanel";
import { WorkflowProgressPanel } from "./WorkflowProgressPanel";
import { reconstructWorkflowState } from "./workflow-state-reconstruct";

interface ShaveOutcomeViewProps {
  shaveId: string;
}

/**
 * The fence handling and field validation live in `@shared/utils/final-output`, which the backend
 * parses the same payload with — this view only adds its own "never throw, render nothing" contract
 * on top. The #888 fence-capture behaviour is tested here and in that module's own tests.
 */
export function parseFinalOutput(finalOutput: string | null | undefined): FinalOutput | null {
  if (!finalOutput) return null;
  try {
    return parseFinalOutputEnvelope(finalOutput);
  } catch {
    return null;
  }
}

/**
 * #821: load the selected shave reached via `/workflow/:shaveId`. Active and failed
 * shaves reconnect to their in-memory workflow state; the others render their persisted outcome.
 */
export function ShaveOutcomeView({ shaveId }: ShaveOutcomeViewProps) {
  const { t } = useTranslation("workflow");
  const [shave, setShave] = useState<Shave | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [workflowUnavailable, setWorkflowUnavailable] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setWorkflowUnavailable(false);
    try {
      const result = await ipcClient.shave.getById(shaveId);
      if (!result.success || !result.data) {
        setError(describeError(resultError(result, i18n.t("workflow:outcome.notFound"))));
        return;
      }
      setShave(result.data);
    } catch (err) {
      setError(err instanceof Error ? describeError(err) : i18n.t("workflow:outcome.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [shaveId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleWorkflowAvailabilityChange = useCallback((available: boolean) => {
    setWorkflowUnavailable(!available);
  }, []);

  if (loading) {
    return <LoadingState />;
  }

  if (error || !shave) {
    return (
      <Card className="w-[500px] mx-auto my-4 bg-black/20 backdrop-blur-md border-white/10">
        <CardContent className="py-6 text-center text-muted-foreground">
          {error || t("outcome.notFound")}
        </CardContent>
      </Card>
    );
  }

  const isActive =
    shave.shaveStatus === ShaveStatus.Pending || shave.shaveStatus === ShaveStatus.Processing;
  const parsed = parseFinalOutput(shave.finalOutput);
  const workItemUrl = parsed?.URL || shave.workItemUrl || undefined;
  const reconstructed = reconstructWorkflowState(shave.shaveStatus);
  const isFailed = shave.shaveStatus === ShaveStatus.Failed;

  const persistedOutcome = (
    <div className="w-[500px] mx-auto my-4 space-y-4">
      <Card className="bg-black/20 backdrop-blur-md border-white/10">
        <CardHeader className="flex flex-row items-center justify-between gap-3">
          <CardTitle className="text-xl truncate" title={shave.title}>
            {shave.title ? getShaveTitle(shave) : t("outcome.untitled")}
          </CardTitle>
          <Badge variant={getStatusVariant(shave.shaveStatus)}>
            {t(`shaveStatus.${shave.shaveStatus}`)}
          </Badge>
        </CardHeader>
        <CardContent className="space-y-3">
          {isFailed && (shave.errorMessage || shave.errorCode) && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 p-3">
              <div className="flex items-center gap-2 text-red-300 font-medium mb-1">
                <AlertTriangle className="h-4 w-4" />
                {t("outcome.failed")}
              </div>
              {shave.errorMessage && (
                <p className="text-sm text-red-200/90 break-words">{shave.errorMessage}</p>
              )}
              {shave.errorCode && (
                <p className="text-xs text-red-200/60 mt-1">
                  {t("outcome.code", { code: shave.errorCode })}
                </p>
              )}
            </div>
          )}

          {isActive && (
            <div className="rounded-md border border-white/15 bg-white/5 p-3">
              <div className="flex items-center gap-2 text-white/80 font-medium">
                <LoadingState inline className="h-4 w-4" />
                {t("outcome.running")}
              </div>
              <p className="text-sm text-white/60 mt-1">{t("outcome.runningHint")}</p>
            </div>
          )}

          {workItemUrl && (
            <a
              href={workItemUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm text-blue-300 hover:underline"
            >
              <ExternalLink className="h-4 w-4" />
              {t("outcome.openWorkItem")}
            </a>
          )}

          {parsed?.Description && (
            <p className="text-sm text-white/80 whitespace-pre-wrap">{parsed.Description}</p>
          )}

          {shave.videoEmbedUrl && (
            <a
              href={shave.videoEmbedUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-sm text-blue-300 hover:underline"
            >
              <ExternalLink className="h-4 w-4" />
              {t("outcome.viewRecording")}
            </a>
          )}
        </CardContent>
      </Card>

      {/* For a completed shave we can honestly show the full stage view (every stage ran). */}
      {reconstructed && <WorkflowProgressPanel mode="hydrated" hydratedState={reconstructed} />}
    </div>
  );

  // A failed run keeps its stages, errors and Retry button until the app restarts.
  if (isActive || isFailed) {
    return (
      <>
        {/* Keep the live panels mounted while showing the persisted fallback so their subscriptions
            can restore this view when matching progress arrives. `contents` avoids changing the
            visible layout. */}
        <div hidden={workflowUnavailable} className={cn(!workflowUnavailable && "contents")}>
          <WorkflowProgressPanel
            mode="selected"
            shaveId={shaveId}
            onAvailabilityChange={handleWorkflowAvailabilityChange}
          />
          <FinalResultPanel selectedShaveId={shaveId} />
        </div>
        {workflowUnavailable && persistedOutcome}
      </>
    );
  }

  return persistedOutcome;
}
