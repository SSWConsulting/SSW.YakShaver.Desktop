import type { Cloud360EventPayload } from "@shared/types/cloud360";
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { i18n } from "@/i18n";

const { onCloud360Event } = vi.hoisted(() => ({ onCloud360Event: vi.fn() }));
let emit: (p: Cloud360EventPayload) => void = () => {};
vi.mock("@/services/ipc-client", () => ({
  ipcClient: { pipelines: { onCloud360Event } },
}));

import { Cloud360LiveView } from "./Cloud360LiveView";

beforeEach(() => {
  onCloud360Event.mockReset();
  onCloud360Event.mockImplementation((cb: (p: Cloud360EventPayload) => void) => {
    emit = cb;
    return () => {};
  });
});

afterEach(async () => {
  await act(() => i18n.changeLanguage("en"));
});

describe("Cloud360LiveView", () => {
  it("translates the summaries already in the feed when the language changes", async () => {
    render(<Cloud360LiveView />);
    const lines = [
      { type: "text", file: { filePath: "/repo/README.md", totalLines: 12 } },
      { type: "user", tool_use_result: { type: "image" } },
    ];
    act(() =>
      emit({
        event: {
          type: "log",
          stream: "stdout",
          data: lines.map((line) => JSON.stringify(line)).join("\n"),
        },
      }),
    );
    expect(screen.getByText("Read README.md (12 lines)")).toBeInTheDocument();
    expect(screen.getByText("[Image frame viewed by agent]")).toBeInTheDocument();

    await act(() => i18n.changeLanguage("zh-CN"));

    expect(screen.getByText("已读取 README.md（12 行）")).toBeInTheDocument();
    expect(screen.getByText("[AI 已查看画面截图]")).toBeInTheDocument();
  });

  it("shows a status line", () => {
    render(<Cloud360LiveView />);
    act(() => emit({ event: { type: "status", message: "Creating sandbox..." } }));
    expect(screen.getByText("Creating sandbox...")).toBeInTheDocument();
  });

  it("renders a tool call parsed from a log event", () => {
    render(<Cloud360LiveView />);
    act(() =>
      emit({
        event: {
          type: "log",
          stream: "stdout",
          data: JSON.stringify({
            type: "assistant",
            message: { content: [{ type: "tool_use", name: "Bash", input: { command: "ls" } }] },
          }),
        },
      }),
    );
    expect(screen.getByText("Bash")).toBeInTheDocument();
    expect(screen.getByText("ls")).toBeInTheDocument();
  });

  it("renders the result card with an issue link", () => {
    render(<Cloud360LiveView />);
    act(() =>
      emit({
        event: {
          type: "result",
          summary: "Created issue",
          artifacts: ["https://github.com/a/b/issues/7"],
        },
      }),
    );
    const link = screen.getByRole("link", { name: /issues\/7/ });
    expect(link).toHaveAttribute("href", "https://github.com/a/b/issues/7");
  });

  it("renders an inline result item parsed from a log event", () => {
    render(<Cloud360LiveView />);
    act(() =>
      emit({
        event: {
          type: "log",
          stream: "stdout",
          data: JSON.stringify({ type: "result", result: "All done here" }),
        },
      }),
    );
    expect(screen.getByText("All done here")).toBeInTheDocument();
  });

  it("renders an error row", () => {
    render(<Cloud360LiveView />);
    act(() => emit({ event: { type: "error", message: "Sandbox failed" } }));
    expect(screen.getByText("Sandbox failed")).toBeInTheDocument();
  });
});
