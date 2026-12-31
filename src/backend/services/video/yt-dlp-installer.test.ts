import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), userData: "" }));
vi.mock("electron", () => ({
  app: { getPath: () => mocks.userData },
  net: { fetch: mocks.fetch },
}));

import { findInstalledYtDlp, getYtDlpAsset, installYtDlp } from "./yt-dlp-installer";

const BINARY = Buffer.from("yt-dlp binary");
const ASSET = getYtDlpAsset();
const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");

/** Answers like the yt-dlp release page, with `checksum` for this platform's file. */
function serveRelease(checksum: string) {
  mocks.fetch.mockImplementation(async (url: string) =>
    url.endsWith("SHA2-256SUMS")
      ? new Response(`${"0".repeat(64)}  other-file\n${checksum}  ${ASSET}\n`)
      : new Response(BINARY),
  );
}

describe("installYtDlp", () => {
  beforeEach(async () => {
    mocks.fetch.mockReset();
    mocks.userData = await fs.mkdtemp(path.join(os.tmpdir(), "yt-dlp-installer-"));
  });
  afterEach(() => fs.rm(mocks.userData, { recursive: true, force: true }));

  it("stores the verified binary, so that it is found next time", async () => {
    serveRelease(sha256(BINARY));
    expect(await findInstalledYtDlp()).toBeUndefined();

    const installedPath = await installYtDlp();

    expect(await fs.readFile(installedPath)).toEqual(BINARY);
    expect(await findInstalledYtDlp()).toBe(installedPath);
  });

  it("does not keep a file whose checksum is wrong", async () => {
    serveRelease("f".repeat(64));

    await expect(installYtDlp()).rejects.toThrow("checksum");
    expect(await findInstalledYtDlp()).toBeUndefined();
  });

  it("downloads once for concurrent callers", async () => {
    serveRelease(sha256(BINARY));

    await Promise.all([installYtDlp(), installYtDlp()]);

    expect(mocks.fetch).toHaveBeenCalledTimes(2); // The checksums and the binary.
  });

  it("reports a failed download, and can be tried again", async () => {
    mocks.fetch.mockImplementation(async () => new Response("", { status: 404 }));
    await expect(installYtDlp()).rejects.toThrow("404");

    serveRelease(sha256(BINARY));
    await expect(installYtDlp()).resolves.toContain(mocks.userData);
  });
});
