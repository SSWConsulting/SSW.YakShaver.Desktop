import type {
  InteractionRequest,
  ProjectSelectionPayload,
  ProjectSelectionResponse,
} from "@shared/types/user-interaction";
import { ChevronRight, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { describeError } from "@/utils/backend-message";
import { LoadingState } from "../common/LoadingState";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScrollArea } from "../ui/scroll-area";

interface PromptSelectionDialogProps {
  request: InteractionRequest;
  onSubmit: (data: unknown) => Promise<void>;
  error?: string | null;
}

export function PromptSelectionDialog({
  request,
  onSubmit,
  error: pError,
}: PromptSelectionDialogProps) {
  const { t } = useTranslation(["workflow", "common"]);
  const payload = request.payload as ProjectSelectionPayload;
  const { selectedProject: initialProject, allProjects, portalUnavailable } = payload;
  const autoApproveAt = request.autoApproveAt;

  // Which action is in flight, so Stop and Continue each show their own progress label while
  // the rest of the dialog stays disabled.
  const [pendingAction, setPendingAction] = useState<"select" | "stop" | null>(null);
  const submitting = pendingAction !== null;
  const [localError, setLocalError] = useState<string | null>(null);
  const [autoApprovalCountdown, setAutoApprovalCountdown] = useState<number | null>(null);

  // View state: 'confirm' or 'select'. Without a suggestion there is nothing to confirm.
  const initialView = initialProject ? "confirm" : "select";
  const [view, setView] = useState<"confirm" | "select">(initialView);

  // Selection state
  const [searchQuery, setSearchQuery] = useState("");
  const [tempSelectedProjectId, setTempSelectedProjectId] = useState<string | null>(null);

  const displayError = pError || localError;

  // Reset internal state when request changes
  useEffect(() => {
    if (!request) return;
    setPendingAction(null);
    setLocalError(null);
    setAutoApprovalCountdown(null);
    setView(initialView);
    setSearchQuery("");
    setTempSelectedProjectId(null);
  }, [request, initialView]);

  const resolveSelection = useCallback(
    async (projectId: string) => {
      setPendingAction("select");
      setLocalError(null);
      try {
        await onSubmit({ kind: "select", projectId } satisfies ProjectSelectionResponse);
      } catch (error) {
        setLocalError(describeError(error));
        setPendingAction(null);
      }
    },
    [onSubmit],
  );

  /** Abort the whole run. The backend ends the workflow instead of picking a prompt for us. */
  const stopWorkflow = useCallback(async () => {
    setPendingAction("stop");
    setLocalError(null);
    try {
      await onSubmit({ kind: "stop" } satisfies ProjectSelectionResponse);
    } catch (error) {
      setLocalError(describeError(error));
      setPendingAction(null);
    }
  }, [onSubmit]);

  // Auto-approval logic
  useEffect(() => {
    // If we're not in confirm view (user is changing project), stop countdown
    if (view !== "confirm") {
      setAutoApprovalCountdown(null);
      return;
    }

    if (!autoApproveAt || !initialProject) {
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
      // Only auto-approve if we are still in confirm view
      if (view === "confirm") {
        updateCountdown();
        void resolveSelection(initialProject.id);
      }
    }, timeoutDelay);

    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(timeoutId);
    };
  }, [autoApproveAt, resolveSelection, initialProject, view]);

  const lowerQuery = searchQuery.toLowerCase();
  const filteredProjects = allProjects
    .filter(
      (p) =>
        p.name.toLowerCase().includes(lowerQuery) ||
        p.description?.toLowerCase().includes(lowerQuery),
    )
    .sort((a, b) => {
      // 1. Projects with name matches come first
      const aNameMatch = a.name.toLowerCase().includes(lowerQuery);
      const bNameMatch = b.name.toLowerCase().includes(lowerQuery);

      if (aNameMatch && !bNameMatch) return -1;
      if (!aNameMatch && bNameMatch) return 1;

      // 2. Alphabetical sort by name
      return a.name.localeCompare(b.name);
    });

  const stopButton = (
    <Button
      type="button"
      variant="destructiveOutline"
      className="sm:mr-auto"
      disabled={submitting}
      onClick={(e) => {
        e.preventDefault();
        void stopWorkflow();
      }}
    >
      {pendingAction === "stop" ? (
        <>
          <LoadingState inline />
          {t("stopping")}
        </>
      ) : (
        t("stop")
      )}
    </Button>
  );

  return (
    <AlertDialog open={true}>
      <AlertDialogContent className="sm:max-w-125">
        {view === "confirm" && initialProject ? (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("project.confirmTitle")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t(initialProject.confident ? "project.confirmDescription" : "project.unsure")}
              </AlertDialogDescription>
            </AlertDialogHeader>

            <div className="bg-secondary/20 p-4 rounded-md space-y-2 mt-2">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-medium text-lg text-primary">{initialProject.name}</h3>
                <Badge variant="outline">
                  {t(
                    initialProject.source === "local"
                      ? "project.source.local"
                      : "project.source.portal",
                  )}
                </Badge>
              </div>
              {initialProject.description && (
                <p className="text-sm text-muted-foreground">{initialProject.description}</p>
              )}
              <details
                className="group pt-2 border-t border-border/50"
                open={!initialProject.confident}
              >
                <summary className="flex items-center gap-1 cursor-pointer text-xs font-semibold text-muted-foreground hover:text-foreground list-none [&::-webkit-details-marker]:hidden">
                  <ChevronRight className="h-3 w-3 shrink-0 transition-transform group-open:rotate-90" />
                  {t("project.why")}
                </summary>
                <p className="text-sm italic text-foreground/80 mt-1 ml-4">
                  {initialProject.reason}
                </p>
              </details>
            </div>

            {autoApprovalCountdown !== null && (
              <p className="text-xs text-yellow-500 font-medium">
                {t("project.autoContinuing", { seconds: autoApprovalCountdown })}
              </p>
            )}

            {displayError && <p className="text-destructive text-sm font-medium">{displayError}</p>}

            <AlertDialogFooter className="mt-4">
              {stopButton}
              <Button
                variant="outline"
                disabled={submitting}
                onClick={(e) => {
                  e.preventDefault();
                  setView("select");
                }}
              >
                {t("project.change")}
              </Button>
              <AlertDialogAction
                disabled={submitting}
                onClick={(e) => {
                  e.preventDefault();
                  void resolveSelection(initialProject.id);
                }}
              >
                {pendingAction === "select" ? (
                  <>
                    <LoadingState inline />
                    {t("project.continuing")}
                  </>
                ) : (
                  t("common:continue")
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        ) : (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("project.selectTitle")}</AlertDialogTitle>
              <AlertDialogDescription>
                {portalUnavailable ? (
                  <>{t("project.portalUnavailable")} </>
                ) : (
                  !initialProject && <>{t("project.noMatch")} </>
                )}
                {t("project.selectDescription")}{" "}
                <span className="text-foreground/60">{t("project.sourceHint")}</span>
              </AlertDialogDescription>
            </AlertDialogHeader>

            <div className="mt-2 space-y-4">
              <div className="relative">
                <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder={t("project.search")}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8"
                  autoFocus
                />
              </div>

              <ScrollArea className="h-50 rounded-md border p-2">
                {filteredProjects.length === 0 ? (
                  <p className="text-center text-sm text-muted-foreground py-4">
                    {t("project.noneFound")}
                  </p>
                ) : (
                  <div className="space-y-1">
                    {filteredProjects.map((project) => (
                      <button
                        key={project.id}
                        type="button"
                        className={`w-full text-left p-3 rounded-md transition-colors outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 ${
                          tempSelectedProjectId === project.id
                            ? "bg-primary text-primary-foreground"
                            : "hover:bg-secondary focus:bg-secondary"
                        }`}
                        onClick={() => setTempSelectedProjectId(project.id)}
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium">{project.name}</span>
                          <Badge
                            variant="outline"
                            className={
                              tempSelectedProjectId === project.id
                                ? "border-primary-foreground/40 text-primary-foreground/80"
                                : undefined
                            }
                          >
                            {t(
                              project.source === "local"
                                ? "project.source.local"
                                : "project.source.portal",
                            )}
                          </Badge>
                        </div>
                        {project.description && (
                          <div
                            className={`text-xs mt-1 ${
                              tempSelectedProjectId === project.id
                                ? "text-primary-foreground/80"
                                : "text-muted-foreground"
                            }`}
                          >
                            {project.description}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </ScrollArea>
            </div>

            {displayError && (
              <p className="text-destructive text-sm font-medium mt-2">{displayError}</p>
            )}

            <AlertDialogFooter className="mt-4">
              {initialProject ? (
                <Button
                  variant="ghost"
                  disabled={submitting}
                  onClick={(e) => {
                    e.preventDefault();
                    setView("confirm");
                    setTempSelectedProjectId(null);
                  }}
                >
                  {t("common:cancel")}
                </Button>
              ) : (
                stopButton
              )}
              <Button
                disabled={submitting || !tempSelectedProjectId}
                onClick={(e) => {
                  e.preventDefault();
                  if (tempSelectedProjectId) {
                    void resolveSelection(tempSelectedProjectId);
                  }
                }}
              >
                {pendingAction === "select" ? (
                  <>
                    <LoadingState inline />
                    {t("project.selecting")}
                  </>
                ) : (
                  t("project.select")
                )}
              </Button>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
