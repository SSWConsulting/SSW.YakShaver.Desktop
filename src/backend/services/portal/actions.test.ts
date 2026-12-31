import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";

const portal = vi.hoisted(() => ({ response: "", errors: [] as Error[], requests: 0 }));

vi.mock("node:https", () => ({
  default: {
    request: (_options: unknown, onResponse: (response: EventEmitter) => void) => {
      const request = Object.assign(new EventEmitter(), { write: vi.fn(), end: vi.fn() });
      request.end.mockImplementation(() => {
        portal.requests++;
        const error = portal.errors.shift();
        if (error) {
          request.emit("error", error);
          return;
        }
        const response = Object.assign(new EventEmitter(), { statusCode: 200 });
        onResponse(response);
        response.emit("data", portal.response);
        response.emit("end");
      });
      return request;
    },
  },
}));
vi.mock("../auth/identity-server-auth", () => ({
  IdentityServerAuthService: { getInstance: () => ({ getAccessToken: async () => "test" }) },
}));
vi.mock("../../utils/error-utils", () => ({ formatAndReportError: String }));

import { SendWorkItemDetailsToPortal, type WorkItemDto, WorkItemDtoSchema } from "./actions";

/** The portal makes sequential GUIDs, whose version and variant digits can be anything. */
const SEQUENTIAL_GUID = "7d9f7276-4a8b-ef11-8a6a-00224811a5d9";

const WORK_ITEM: WorkItemDto = {
  projectName: "Demo",
  projectId: SEQUENTIAL_GUID,
  title: "Title",
  description: "Description",
  workItemUrl: null,
  imageUrl: null,
  imageFigure: null,
  uploadedVideoProvider: null,
  uploadedVideoEmbedUrl: null,
  uploadedVideoUrl: null,
};

describe("work item ids from the portal", () => {
  beforeEach(() => {
    portal.response = "";
  });

  it("accepts a sequential GUID as the id of the new work item", async () => {
    portal.response = JSON.stringify({ workItemId: SEQUENTIAL_GUID });

    expect(await SendWorkItemDetailsToPortal(WORK_ITEM)).toEqual({
      success: true,
      workItemId: SEQUENTIAL_GUID,
    });
  });

  it("accepts a sequential GUID as the project id", () => {
    expect(WorkItemDtoSchema.safeParse(WORK_ITEM).success).toBe(true);
  });

  it("still rejects a response without a valid id", async () => {
    portal.response = JSON.stringify({ workItemId: "not-an-id" });

    expect(await SendWorkItemDetailsToPortal(WORK_ITEM)).toMatchObject({ success: false });
  });
});

describe("a portal that cannot be reached", () => {
  const connectError = () =>
    Object.assign(new Error("connect ETIMEDOUT"), { code: "ETIMEDOUT", syscall: "connect" });

  /** Skips the pause before the second try. */
  const send = async () => {
    const sending = SendWorkItemDetailsToPortal(WORK_ITEM);
    await vi.runAllTimersAsync();
    return sending;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    portal.response = JSON.stringify({ workItemId: SEQUENTIAL_GUID });
    portal.requests = 0;
    portal.errors = [];
    return () => vi.useRealTimers();
  });

  it("tries once more when the connection could not be opened", async () => {
    portal.errors = [connectError()];

    expect(await send()).toMatchObject({ success: true });
    expect(portal.requests).toBe(2);
  });

  it("tries once more when none of the portal's addresses could be reached", async () => {
    portal.errors = [new AggregateError([connectError(), connectError()])];

    expect(await send()).toMatchObject({ success: true });
    expect(portal.requests).toBe(2);
  });

  it("reports the error when the second try fails too", async () => {
    portal.errors = [connectError(), connectError()];

    expect(await send()).toMatchObject({ success: false });
    expect(portal.requests).toBe(2);
  });

  it("does not send a request again that the portal may have received", async () => {
    portal.errors = [Object.assign(new Error("read ECONNRESET"), { syscall: "read" })];

    expect(await send()).toMatchObject({ success: false });
    expect(portal.requests).toBe(1);
  });
});
