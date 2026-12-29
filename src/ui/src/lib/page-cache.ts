import type { Project } from "@shared/types/portal";
import type { Shave } from "../types";

interface PageCache {
  shaves: Shave[] | null;
  projects: Project[] | null;
  /** Changes with the signed-in account, so a response requested for the previous one is ignored. */
  projectsGeneration: number;
}

/**
 * Last data shown by the pages that unmount on navigation. Returning to one shows this straight away
 * instead of a loading state, while the page fetches fresh data in the background.
 */
export const pageCache: PageCache = { shaves: null, projects: null, projectsGeneration: 0 };

/** Call on sign-in and sign-out: projects belong to the account that was signed in. */
export function resetCachedProjects(): void {
  pageCache.projects = null;
  pageCache.projectsGeneration += 1;
}
