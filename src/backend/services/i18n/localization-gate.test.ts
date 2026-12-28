import { describe, expect, it } from "vitest";
import { isLocalizationEnabled } from "./localization-gate";

describe("isLocalizationEnabled", () => {
  it("is on in development", () => {
    expect(isLocalizationEnabled(false, "0.6.0")).toBe(true);
  });

  it("is on in packaged PR builds", () => {
    expect(isLocalizationEnabled(true, "0.6.0-beta.1063.1700000000")).toBe(true);
  });

  it("is off in packaged stable builds", () => {
    expect(isLocalizationEnabled(true, "0.6.0")).toBe(false);
  });
});
