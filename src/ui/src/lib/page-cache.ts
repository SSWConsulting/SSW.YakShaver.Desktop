import type { Project } from "@shared/types/portal";
import type { Shave } from "../types";

interface PageCache {
  shaves: Shave[] | null;
  projects: Project[] | null;
}

/**
 * Last data shown by the pages that unmount on navigation. Returning to one shows this straight away
 * instead of a loading state, while the page fetches fresh data in the background.
 */
export const pageCache: PageCache = { shaves: null, projects: null };
