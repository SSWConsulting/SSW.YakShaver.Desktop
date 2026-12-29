import type { Project } from "@shared/types/portal";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Heading } from "@/components/typography/heading-tag";
import { i18n } from "@/i18n";
import { formatErrorMessage } from "@/utils";
import { resultError, TranslatedError } from "@/utils/backend-message";
import { LoadingState } from "../components/common/LoadingState";
import { NoProjects } from "../components/projects/NoProjects";
import { Button } from "../components/ui/button";
import { pageCache } from "../lib/page-cache";
import { ipcClient } from "../services/ipc-client";

export function ProjectsPage() {
  const { t } = useTranslation("home");
  const [projects, setProjects] = useState<Project[]>(() => pageCache.projects ?? []);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [signedOut, setSignedOut] = useState(false);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSignedOut(false);
    try {
      let generation: number;
      let result: Awaited<ReturnType<typeof ipcClient.portal.getMyProjects>>;
      do {
        generation = pageCache.projectsGeneration;
        result = await ipcClient.portal.getMyProjects();
        // Ask again if the account changed meanwhile: this answer is for the previous one.
      } while (generation !== pageCache.projectsGeneration);

      if (!result.success) {
        if (result.code === "NOT_SIGNED_IN") {
          setSignedOut(true);
          setProjects([]);
          pageCache.projects = null;
        } else {
          setError(resultError(result, i18n.t("home:projects.loadFailed")));
        }
        return;
      }
      const items = result.data?.items ?? [];
      setProjects(items);
      pageCache.projects = items;
    } catch (err) {
      setError(
        err instanceof Error ? err : new TranslatedError(i18n.t("home:projects.loadFailed")),
      );
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  return (
    <main className="z-10 flex flex-col p-8 h-full gap-6 w-full min-w-0">
      <div className="flex items-center justify-between">
        <Heading>{t("projects.title")}</Heading>
        <Button variant="outline" size="sm" onClick={loadProjects} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          {t("projects.refresh")}
        </Button>
      </div>

      {loading && projects.length === 0 ? (
        <LoadingState />
      ) : signedOut ? (
        <div className="rounded-md border border-white/10 bg-white/5 p-8 text-center">
          <p className="text-muted-foreground">{t("projects.signIn")}</p>
        </div>
      ) : error ? (
        <div className="rounded-md border border-white/10 bg-white/5 p-8 text-center">
          <p className="text-muted-foreground">{t("projects.loadError")}</p>
          <p className="mt-1 text-sm text-muted-foreground/70">{formatErrorMessage(error)}</p>
          <Button variant="outline" size="sm" className="mt-4" onClick={loadProjects}>
            {t("projects.tryAgain")}
          </Button>
        </div>
      ) : projects.length === 0 ? (
        <NoProjects />
      ) : (
        <ul className="flex flex-col gap-3">
          {projects.map((project) => (
            <li
              key={project.id}
              className="rounded-md border border-white/10 bg-white/5 px-5 py-4 transition-colors hover:bg-white/8"
            >
              <div className="flex flex-col gap-1">
                <span className="font-medium">{project.name}</span>
                {project.description ? (
                  <span className="text-sm text-muted-foreground">{project.description}</span>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
