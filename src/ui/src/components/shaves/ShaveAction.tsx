import { ExternalLink, RefreshCw, Square } from "lucide-react";
import { useTranslation } from "react-i18next";
import { type Shave, ShaveStatus } from "../../types";
import { Button } from "../ui/button";

export function ShaveAction({ shave }: { shave: Shave }) {
  const { t } = useTranslation("home");
  if (shave.shaveStatus === ShaveStatus.Processing) {
    return (
      <Button variant="outline" size="sm" className="gap-1">
        <Square className="h-3 w-3" /> {t("shave.stop")}
      </Button>
    );
  }
  if (shave.shaveStatus === ShaveStatus.Failed) {
    return (
      <Button variant="outline" size="sm" className="gap-1">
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
