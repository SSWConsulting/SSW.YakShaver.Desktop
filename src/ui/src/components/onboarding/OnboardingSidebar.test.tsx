import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import type { OnboardingStep, StepStatus } from "@/types/onboarding";
import { STEPS } from "@/types/onboarding";
import { OnboardingSidebar } from "./OnboardingSidebar";

vi.mock("@shared/llm/llm-providers", () => ({ LLM_PROVIDER_CONFIGS: {} }));

const stepTitle = (index: number) => i18n.t(`onboarding:steps.${STEPS[index].textKey}.title`);

/**
 * #963: the left-hand step list had no distinct visual treatment for the current
 * step — "current" and "completed" statuses were styled identically, so users
 * could not tell which step they were on (the only signal was the small
 * "Step X of Y" text elsewhere on the page). These tests assert the current step
 * now gets a distinct highlight (aria-current, bold text, accent-coloured icon)
 * and that non-current steps remain visually deemphasized/unhighlighted.
 */
function renderSidebar(statusByStepId: Record<number, StepStatus>) {
  const getSidebarStepStatus = (step: OnboardingStep): StepStatus =>
    statusByStepId[step.id] ?? "pending";

  return render(
    <OnboardingSidebar
      connectorPositions={[]}
      stepListRef={{ current: null }}
      stepIconRefs={{ current: [] }}
      getSidebarStepStatus={getSidebarStepStatus}
    />,
  );
}

describe("OnboardingSidebar current step highlight (#963)", () => {
  it("marks only the current step with aria-current=step", () => {
    renderSidebar({ 1: "completed", 2: "current", 3: "pending" });

    const currentTitle = screen.getByText(stepTitle(1));
    const currentRow = currentTitle.closest('[aria-current="step"]');
    expect(currentRow).not.toBeNull();

    // Current title is bolder than a completed title, so the highlight is
    // visible without relying on icon color alone.
    const completedTitle = screen.getByText(stepTitle(0));
    expect(currentTitle).toHaveClass("font-semibold");
    expect(completedTitle).not.toHaveClass("font-semibold");
    expect(completedTitle.closest('[aria-current="step"]')).toBeNull();

    const pendingTitle = screen.getByText(stepTitle(2));
    expect(pendingTitle.closest('[aria-current="step"]')).toBeNull();
  });

  it("uses the brand color only for the current step icon", () => {
    renderSidebar({ 1: "completed", 2: "current", 3: "pending" });

    const currentRow = screen.getByText(stepTitle(1)).closest('[aria-current="step"]');
    expect(currentRow?.querySelector(".bg-ssw-red")).not.toBeNull();
    const completedRow = screen.getByText(stepTitle(0)).parentElement?.parentElement;
    expect(completedRow?.querySelector(".bg-ssw-red")).toBeNull();
    const pendingRow = screen.getByText(stepTitle(2)).parentElement?.parentElement;
    expect(pendingRow?.querySelector(".bg-ssw-red")).toBeNull();
  });

  it("keeps row spacing stable as the current highlight moves", () => {
    // The current-step highlight must be purely decorative (background/ring/text
    // color) — it must NOT add or remove any class that changes a row's vertical
    // footprint, or the rows (and their connector lines) would visibly shift as
    // the highlight moves. Assert the spacing-affecting classes are identical on
    // the current row and the non-current rows.
    const verticalSpacing = (el: Element | null | undefined) =>
      Array.from(el?.classList ?? [])
        .filter((c) => /^(p[tby]|m[tby])-/.test(c) || c === "flex" || c === "gap-8")
        .sort()
        .join(" ");

    renderSidebar({ 1: "current", 2: "pending", 3: "pending" });

    const currentRow = screen.getByText(stepTitle(0)).closest('[aria-current="step"]');
    const otherRow = screen.getByText(stepTitle(1)).parentElement?.parentElement;
    expect(currentRow).not.toBeNull();
    expect(verticalSpacing(currentRow)).toBe(verticalSpacing(otherRow));
  });

  it("highlights the final step as current once the wizard reaches it", () => {
    renderSidebar({ 1: "completed", 2: "completed", 3: "current" });

    const lastTitle = screen.getByText(stepTitle(2));
    const lastRow = lastTitle.closest('[aria-current="step"]');
    expect(lastRow).not.toBeNull();
    expect(lastRow?.querySelector(".bg-ssw-red")).not.toBeNull();
  });

  it("keeps completed and pending steps visually distinct from each other", () => {
    renderSidebar({ 1: "completed", 2: "current", 3: "pending" });

    // Pending remains deemphasized (existing greyed-out treatment).
    expect(screen.getByText(stepTitle(2))).toHaveClass("text-white/[0.65]");
    // Completed is not deemphasized, but does not use the current icon color.
    const completedTitle = screen.getByText(stepTitle(0));
    expect(completedTitle).toHaveClass("text-white/[0.98]");
    expect(completedTitle.parentElement?.parentElement?.querySelector(".bg-ssw-red")).toBeNull();
  });
});
