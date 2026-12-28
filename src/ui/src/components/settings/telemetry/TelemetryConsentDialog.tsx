import { Activity, BarChart3, Bug } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import yakShaverLogo from "/logos/SQ-YakShaver-LogoIcon-Red.svg?url";

interface TelemetryConsentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAccept: (options: {
    allowErrorReporting: boolean;
    allowWorkflowTracking: boolean;
    allowUsageMetrics: boolean;
  }) => void;
  onDecline: () => void;
}

export function TelemetryConsentDialog({
  open,
  onOpenChange,
  onAccept,
  onDecline,
}: TelemetryConsentDialogProps) {
  const { t } = useTranslation("settings");
  const [allowErrorReporting, setAllowErrorReporting] = useState(true);
  const [allowWorkflowTracking, setAllowWorkflowTracking] = useState(true);
  const [allowUsageMetrics, setAllowUsageMetrics] = useState(true);

  const handleAccept = () => {
    onAccept({
      allowErrorReporting,
      allowWorkflowTracking,
      allowUsageMetrics,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <img src={yakShaverLogo} alt="" className="h-5 w-5" />
            {t("telemetry.dialogTitle")}
          </DialogTitle>
          <DialogDescription className="pt-2">{t("telemetry.intro")}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="space-y-3">
            <h4 className="text-sm font-medium">{t("telemetry.collected")}</h4>

            <div className="flex items-start space-x-3">
              <div className="flex items-center min-h-11">
                <Bug className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="flex-1">
                <div className="flex items-center space-x-2 min-h-11">
                  <Checkbox
                    id="error-reporting"
                    checked={allowErrorReporting}
                    onCheckedChange={(checked) => setAllowErrorReporting(checked as boolean)}
                  />
                  <Label
                    htmlFor="error-reporting"
                    className="text-sm self-stretch flex items-center cursor-pointer"
                  >
                    {t("telemetry.errorReports.title")}
                  </Label>
                </div>
                <p className="text-xs text-muted-foreground mt-1 ml-6">
                  {t("telemetry.errorReports.description")}
                </p>
              </div>
            </div>

            <div className="flex items-start space-x-3">
              <div className="flex items-center min-h-11">
                <Activity className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="flex-1">
                <div className="flex items-center space-x-2 min-h-11">
                  <Checkbox
                    id="workflow-tracking"
                    checked={allowWorkflowTracking}
                    onCheckedChange={(checked) => setAllowWorkflowTracking(checked as boolean)}
                  />
                  <Label
                    htmlFor="workflow-tracking"
                    className="text-sm self-stretch flex items-center cursor-pointer"
                  >
                    {t("telemetry.workflow.title")}
                  </Label>
                </div>
                <p className="text-xs text-muted-foreground mt-1 ml-6">
                  {t("telemetry.workflow.description")}
                </p>
              </div>
            </div>

            <div className="flex items-start space-x-3">
              <div className="flex items-center min-h-11">
                <BarChart3 className="h-4 w-4 text-muted-foreground" />
              </div>
              <div className="flex-1">
                <div className="flex items-center space-x-2 min-h-11">
                  <Checkbox
                    id="usage-metrics"
                    checked={allowUsageMetrics}
                    onCheckedChange={(checked) => setAllowUsageMetrics(checked as boolean)}
                  />
                  <Label
                    htmlFor="usage-metrics"
                    className="text-sm self-stretch flex items-center cursor-pointer"
                  >
                    {t("telemetry.usage.title")}
                  </Label>
                </div>
                <p className="text-xs text-muted-foreground mt-1 ml-6">
                  {t("telemetry.usage.description")}
                </p>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter className="flex-col sm:flex-row gap-2">
          <Button variant="outline" onClick={onDecline} className="w-full sm:w-auto">
            {t("telemetry.decline")}
          </Button>
          <Button onClick={handleAccept} className="w-full sm:w-auto">
            {t("telemetry.accept")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
