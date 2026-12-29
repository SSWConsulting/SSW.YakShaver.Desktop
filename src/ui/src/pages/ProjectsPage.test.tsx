import type { Project } from "@shared/types/portal";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pageCache, resetCachedProjects } from "../lib/page-cache";
import { ProjectsPage } from "./ProjectsPage";

const { getMyProjects } = vi.hoisted(() => ({ getMyProjects: vi.fn() }));

vi.mock("../services/ipc-client", () => ({ ipcClient: { portal: { getMyProjects } } }));

const project = (name: string) => ({ id: name, name }) as Project;

describe("ProjectsPage", () => {
  beforeEach(() => {
    pageCache.projects = null;
    getMyProjects.mockReset();
  });

  it("shows the last projects at once when opened again, then the fresh ones", async () => {
    pageCache.projects = [project("Cached")];
    getMyProjects.mockResolvedValueOnce({ success: true, data: { items: [project("Fresh")] } });

    render(<ProjectsPage />);

    expect(screen.getByText("Cached")).toBeInTheDocument();
    await screen.findByText("Fresh");
    expect(screen.queryByText("Cached")).not.toBeInTheDocument();
    expect(pageCache.projects).toEqual([project("Fresh")]);
  });

  it("ignores projects requested for the previous account and asks again", async () => {
    let resolvePrevious!: (value: unknown) => void;
    getMyProjects.mockReturnValueOnce(
      new Promise((resolve) => {
        resolvePrevious = resolve;
      }),
    );
    getMyProjects.mockResolvedValueOnce({
      success: true,
      data: { items: [project("New account")] },
    });
    render(<ProjectsPage />);

    resetCachedProjects();
    resolvePrevious({ success: true, data: { items: [project("Previous account")] } });

    await screen.findByText("New account");
    expect(screen.queryByText("Previous account")).not.toBeInTheDocument();
    expect(pageCache.projects).toEqual([project("New account")]);
  });

  it("drops cached projects when the user is signed out", async () => {
    pageCache.projects = [project("Cached")];
    getMyProjects.mockResolvedValueOnce({ success: false, code: "NOT_SIGNED_IN" });

    render(<ProjectsPage />);

    await screen.findByText("Sign in to see your projects.");
    expect(screen.queryByText("Cached")).not.toBeInTheDocument();
    expect(pageCache.projects).toBeNull();
  });
});
