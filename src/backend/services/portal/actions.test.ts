import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";

const portal = vi.hoisted(() => ({ response: "" }));

vi.mock("node:https", () => ({
  default: {
    request: (_options: unknown, onResponse: (response: EventEmitter) => void) => ({
      on: vi.fn(),
      write: vi.fn(),
      end: () => {
        const response = Object.assign(new EventEmitter(), { statusCode: 200 });
        onResponse(response);
        response.emit("data", portal.response);
        response.emit("end");
      },
    }),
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
