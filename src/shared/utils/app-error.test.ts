import { describe, expect, it } from "vitest";
import { resources } from "../locales";
import { BACKEND_MESSAGE_PARAMS } from "../types/backend-message";
import {
  AppError,
  formatBackendMessage,
  fromErrorInfo,
  isIpcErrorEnvelope,
  toErrorInfo,
  toIpcErrorEnvelope,
} from "./app-error";

function flatten(value: object, prefix = ""): Record<string, string> {
  return Object.assign(
    {},
    ...Object.entries(value).map(([key, child]) =>
      typeof child === "string"
        ? { [`${prefix}${key}`]: child }
        : flatten(child as object, `${prefix}${key}.`),
    ),
  );
}

describe("backend message codes", () => {
  const english = flatten(resources.en.backend);

  it("has exactly one English message per code", () => {
    expect(Object.keys(english).sort()).toEqual(Object.keys(BACKEND_MESSAGE_PARAMS).sort());
  });

  it("declares the params each message uses", () => {
    for (const [code, params] of Object.entries(BACKEND_MESSAGE_PARAMS)) {
      const used = [...english[code].matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]);
      expect([...new Set(used)].sort(), code).toEqual([...params].sort());
    }
  });
});

describe("formatBackendMessage", () => {
  it("fills in the English template", () => {
    expect(formatBackendMessage("mcp.duplicateName", { name: "GitHub" })).toBe(
      "Server with name 'GitHub' already exists",
    );
  });

  it("inserts values as they are, even when they look like a pattern", () => {
    expect(formatBackendMessage("mcp.duplicateName", { name: "$& {{name}}" })).toBe(
      "Server with name '$& {{name}}' already exists",
    );
  });
});

describe("AppError", () => {
  it("reads as a plain Error where only its text gets through, such as an unwrapped IPC handler", () => {
    expect(String(new AppError("mcp.nameRequired"))).toBe("Error: Server name cannot be empty");
  });

  it("carries the code and params, with an English message for logs", () => {
    const error = new AppError("mcp.duplicateName", { name: "GitHub" });

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("Server with name 'GitHub' already exists");
    expect(toErrorInfo(error)).toEqual({
      error: "Server with name 'GitHub' already exists",
      errorCode: "mcp.duplicateName",
      errorParams: { name: "GitHub" },
    });
  });

  it("omits empty params", () => {
    expect(toErrorInfo(new AppError("llm.notConfigured"))).not.toHaveProperty("errorParams");
  });

  it("describes other errors without a code", () => {
    expect(toErrorInfo(new Error("boom"))).toEqual({ error: "boom" });
    expect(toErrorInfo("boom")).toEqual({ error: "boom" });
  });

  it("restores the error from its serialised form", () => {
    const info = toErrorInfo(new AppError("mcp.duplicateName", { name: "GitHub" }));
    const restored = fromErrorInfo(JSON.parse(JSON.stringify(info)));

    expect(restored).toBeInstanceOf(AppError);
    expect(toErrorInfo(restored)).toEqual(info);
    expect(fromErrorInfo({ error: "boom" })).not.toBeInstanceOf(AppError);
    expect(fromErrorInfo({ error: "boom", errorCode: "no.such.code" }).message).toBe("boom");
  });

  it.each([
    "constructor",
    "toString",
    "__proto__",
  ])("treats the inherited property name %s as an unknown code", (errorCode) => {
    expect(fromErrorInfo({ error: "boom", errorCode }).message).toBe("boom");
  });
});

describe("IPC error envelope", () => {
  it("wraps only errors that have a code", () => {
    const envelope = toIpcErrorEnvelope(new AppError("llm.notConfigured"));

    expect(isIpcErrorEnvelope(JSON.parse(JSON.stringify(envelope)))).toBe(true);
    expect(toIpcErrorEnvelope(new Error("boom"))).toBeNull();
    expect(isIpcErrorEnvelope({ success: false, error: "boom" })).toBe(false);
    expect(isIpcErrorEnvelope(null)).toBe(false);
  });
});
