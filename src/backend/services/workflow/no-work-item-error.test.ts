import { describe, expect, it } from "vitest";
import type { MCPTerminationReason } from "../mcp/mcp-orchestrator";
import { createNoWorkItemError } from "./no-work-item-error";

describe("createNoWorkItemError — #833 failure copy per termination reason", () => {
  const cases: Array<[MCPTerminationReason, RegExp]> = [
    ["length", /ran out of room/i],
    ["max-iterations", /ran out of room/i],
    ["cancelled", /you stopped this run/i],
    ["content-filter", /content filter/i],
    ["timeout", /timed out/i],
    ["stop", /signed out or unavailable/i],
    ["unknown", /signed out or unavailable/i],
  ];

  it.each(cases)("%s -> matching message", (reason, pattern) => {
    const msg = createNoWorkItemError(reason).message;
    expect(msg).toMatch(pattern);
  });

  it.each([
    "timeout",
    "cancelled",
  ] as const)("%s -> asks to check the backlog, because an item may already exist", (reason) => {
    expect(createNoWorkItemError(reason).message).toMatch(/check your backlog/i);
  });

  it("verificationUnavailable overrides the generic copy with a 'may have created / verify' message", () => {
    // A tool succeeded but no judge model is configured: the item MAY exist. The message must NOT
    // claim the connection is signed out (that's false and provokes a duplicate re-run) and must
    // tell the user to check before retrying. Holds even for the 'stop' reason that otherwise maps
    // to the misleading generic copy.
    const msg = createNoWorkItemError("stop", { verificationUnavailable: true }).message;
    expect(msg).toMatch(/may have created/i);
    expect(msg).toMatch(/check your backlog/i);
    expect(msg).toMatch(/language model/i);
    expect(msg).not.toMatch(/signed out/i);
  });
});

describe("createNoWorkItemError codes", () => {
  it.each([
    ["timeout", {}, "workflow.taskTimedOut"],
    ["max-iterations", {}, "workflow.outOfRoom"],
    ["cancelled", {}, "workflow.stoppedByUser"],
    ["content-filter", {}, "workflow.contentFiltered"],
    ["stop", {}, "workflow.noWorkItem"],
    ["stop", { verificationUnavailable: true }, "workflow.unverified"],
  ] as const)("codes %s %o as %s", (reason, options, code) => {
    expect(createNoWorkItemError(reason, options).code).toBe(code);
  });
});
