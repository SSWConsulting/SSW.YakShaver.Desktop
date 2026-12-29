import { AppError, toIpcErrorEnvelope } from "@shared/utils/app-error";
import { describe, expect, it, vi } from "vitest";
import { restoreIpcErrors } from "./ipc-errors";

describe("restoreIpcErrors", () => {
  it("throws the coded error a handler returned", async () => {
    const api = restoreIpcErrors({
      mcp: {
        add: async () => toIpcErrorEnvelope(new AppError("mcp.duplicateName", { name: "GitHub" })),
      },
    });
    await expect(api.mcp.add()).rejects.toMatchObject({
      code: "mcp.duplicateName",
      message: "Server with name 'GitHub' already exists",
    });
  });

  it("leaves results, arguments and subscriptions alone", async () => {
    const unsubscribe = vi.fn();
    const source = {
      llm: { get: vi.fn(async (id: string) => ({ success: false, error: id })) },
      onEvent: vi.fn((_callback: () => void) => unsubscribe),
    };
    const api = restoreIpcErrors(source);

    await expect(api.llm.get("x")).resolves.toEqual({ success: false, error: "x" });
    expect(api.onEvent(() => {})).toBe(unsubscribe);
  });

  it("works on the frozen object that contextBridge exposes", async () => {
    const api = restoreIpcErrors(Object.freeze({ a: Object.freeze({ b: async () => 1 }) }));
    await expect(api.a.b()).resolves.toBe(1);
  });
});
