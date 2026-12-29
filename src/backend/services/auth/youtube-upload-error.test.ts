import { describe, expect, it } from "vitest";
import { toYouTubeUploadAppError } from "./youtube-upload-error";

describe("toYouTubeUploadAppError — #672 no-channel detection", () => {
  it.each([
    new Error("Request failed: youtubeSignupRequired"),
    new Error("The user is not a YouTube user."),
    { errors: [{ reason: "youtubeSignupRequired" }] },
    "channelNotFound",
  ])("flags the missing-channel case with actionable copy", (err) => {
    const msg = toYouTubeUploadAppError(err).message;
    expect(msg).toMatch(/YouTube channel yet/i);
    expect(msg).toMatch(/youtube\.com/i);
  });

  it("passes through an unrelated error message unchanged", () => {
    expect(toYouTubeUploadAppError(new Error("network timeout")).message).toBe("network timeout");
  });

  it.each([
    new AggregateError([new Error("connect ETIMEDOUT")]),
    new Error("  "),
    "",
  ])("gives a generic reason when the error has no message", (err) => {
    const appError = toYouTubeUploadAppError(err);
    expect(appError.code).toBe("youtube.uploadFailed");
    expect(appError.message).toBe("Video upload failed");
  });
});
