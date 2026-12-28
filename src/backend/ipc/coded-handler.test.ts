import { describe, expect, it } from "vitest";
import { AppError, isIpcErrorEnvelope } from "../../shared/utils/app-error";
import { withErrorCode } from "./coded-handler";

describe("withErrorCode", () => {
  it("passes arguments and results through", async () => {
    const handler = withErrorCode(async (a: number, b: number) => a + b);
    await expect(handler(1, 2)).resolves.toBe(3);
  });

  it("returns a coded error as data, because Electron would drop its code", async () => {
    const handler = withErrorCode(() => {
      throw new AppError("mcp.duplicateName", { name: "GitHub" });
    });
    expect(isIpcErrorEnvelope(await handler())).toBe(true);
  });

  it("still throws an error without a code", async () => {
    const handler = withErrorCode(async () => {
      throw new Error("boom");
    });
    await expect(handler()).rejects.toThrow("boom");
  });
});
