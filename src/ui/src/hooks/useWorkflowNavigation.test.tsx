import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { useWorkflowNavigation, type WorkflowNavState } from "./useWorkflowNavigation";

const ANYWHERE: WorkflowNavState = { backend: "cloud-360" };

function renderNavigation(state?: WorkflowNavState) {
  return renderHook(() => ({ navigate: useWorkflowNavigation(), location: useLocation() }), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <MemoryRouter initialEntries={[{ pathname: "/workflow", state }]}>{children}</MemoryRouter>
    ),
  });
}

describe("useWorkflowNavigation", () => {
  it("leaves the YakShaver Anywhere view when the next run uses another backend", () => {
    const { result } = renderNavigation(ANYWHERE);

    act(() => result.current.navigate());

    expect(result.current.location.state).toBeNull();
  });

  it("opens the YakShaver Anywhere view from the page of another run", () => {
    const { result } = renderNavigation();

    act(() => result.current.navigate({ state: ANYWHERE }));

    expect(result.current.location.state).toEqual(ANYWHERE);
  });

  it("stays on the page when the next run uses the same view", () => {
    const { result } = renderNavigation(ANYWHERE);
    const { key } = result.current.location;

    act(() => result.current.navigate({ state: ANYWHERE }));

    expect(result.current.location.key).toBe(key);
  });
});
