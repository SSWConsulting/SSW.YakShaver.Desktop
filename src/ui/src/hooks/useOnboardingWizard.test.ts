import { act, renderHook, waitFor } from "@testing-library/react";
import { useTranslation } from "react-i18next";
import { afterEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";
import { useOnboardingWizard } from "./useOnboardingWizard";

vi.mock("@shared/llm/llm-providers", () => ({ LLM_PROVIDER_CONFIGS: {} }));

function elementAt(getTop: () => number, height: number): HTMLDivElement {
  const element = document.createElement("div");
  element.getBoundingClientRect = () => new DOMRect(0, getTop(), 40, height);
  return element;
}

describe("useOnboardingWizard connectors", () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    await act(() => i18n.changeLanguage("en"));
  });

  it("measures the lines between steps after the new language has rendered", async () => {
    // The earliest a frame can run: before React has rendered anything still pending.
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      callback(0);
      return 0;
    });
    let renderedLanguage = "";
    const { result } = renderHook(() => {
      renderedLanguage = useTranslation().i18n.language;
      return useOnboardingWizard({});
    });
    result.current.stepListRef.current = elementAt(() => 0, 300);
    result.current.stepIconRefs.current = [
      elementAt(() => 0, 40),
      elementAt(() => (renderedLanguage === "en" ? 120 : 100), 40),
    ];
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(result.current.connectorPositions[0]?.height).toBe(80);

    await act(() => i18n.changeLanguage("zh-CN"));

    await waitFor(() => expect(result.current.connectorPositions[0]?.height).toBe(60));
  });
});
