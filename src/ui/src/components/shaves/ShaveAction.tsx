import { ExternalLink, RefreshCw, Square } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useWorkflowNavigation } from "@/hooks/useWorkflowNavigation";
import { i18n } from "@/i18n";
import { describeError, resultError } from "@/utils/backend-message";
import { ipcClient } from "../../services/ipc-client";
import { type Shave, ShaveStatus } from "../../types";
import { Button } from "../ui/button";

export function ShaveAction({ shave }: { shave: Shave }) {
  const { t } = useTranslation("home");
  const navigateToWorkflow = useWorkflowNavigation();
  const [isStopping, setIsStopping] = useState(false);

  const handleStop = async () => {
    setIsStopping(true);
    try {
      const result = await ipcClient.workflow.stop(shave.id);
      if (!result.success) throw resultError(result, i18n.t("home:shave.stopFailed"));
      toast.info(i18n.t("home:shave.stopping"));
    } catch (error) {
      setIsStopping(false);
      toast.error(i18n.t("home:shave.stopFailed"), { description: describeError(error) });
    }
  };

  const handleRetry = async () => {
    try {
      const retrying = ipcClient.workflow.retryShave(shave.id);
      navigateToWorkflow({ shaveId: shave.id });
      const result = await retrying;
      if (!result.success) throw resultError(result, i18n.t("home:shave.retryFailed"));
    } catch (error) {
      toast.error(i18n.t("home:shave.retryFailed"), { description: describeError(error) });
    }
  };

  if (shave.shaveStatus === ShaveStatus.Processing) {
    return (
      <Button
        variant="outline"
        size="sm"
        className="gap-1"
        disabled={isStopping}
        onClick={handleStop}
      >
        <Square className="h-3 w-3" /> {t("shave.stop")}
      </Button>
    );
  }
  // Starting over would file a work item that already exists a second time.
  if (shave.shaveStatus === ShaveStatus.Failed && !shave.workItemUrl) {
    return (
      <Button variant="outline" size="sm" className="gap-1" onClick={handleRetry}>
        <RefreshCw className="h-3 w-3" /> {t("retry")}
      </Button>
    );
  }
  if (shave.workItemUrl) {
    return (
      <a href={shave.workItemUrl} target="_blank" rel="noopener noreferrer">
        <Button variant="ghost" size="icon" className="h-8 w-8" title={t("shave.viewWorkItem")}>
          <ExternalLink className="h-4 w-4" />
        </Button>
      </a>
    );
  }
  return null;
}
