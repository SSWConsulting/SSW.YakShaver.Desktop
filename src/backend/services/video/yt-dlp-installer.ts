import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { app, net } from "electron";
import { retryOnce } from "../../utils/async-utils";

const RELEASE_URL = "https://github.com/yt-dlp/yt-dlp/releases/latest/download";
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;
const RETRY_DELAY_MS = 1000;
const EXECUTABLE_MODE = 0o755;

/** The release file for this computer. */
export function getYtDlpAsset(): string {
  if (process.platform === "win32") return "yt-dlp.exe";
  if (process.platform === "darwin") return "yt-dlp_macos";
  return process.arch === "arm64" ? "yt-dlp_linux_aarch64" : "yt-dlp_linux";
}

function getInstallPath(): string {
  return path.join(app.getPath("userData"), "bin", getYtDlpAsset());
}

let inFlight: Promise<string> | null = null;

/**
 * Returns the path of a yt-dlp for an app whose own copy is missing, for example because an antivirus
 * program removed it. Downloads it the first time, to userData, because the app folder may be
 * read-only.
 */
export function ensureYtDlp(): Promise<string> {
  inFlight ??= findOrDownloadAsync().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function findOrDownloadAsync(): Promise<string> {
  const installPath = getInstallPath();
  const isInstalled = await fs.access(installPath).then(
    () => true,
    () => false,
  );
  if (!isInstalled) await downloadAndStoreAsync(installPath);
  return installPath;
}

async function downloadAndStoreAsync(installPath: string): Promise<void> {
  const asset = getYtDlpAsset();
  console.log(`[YtDlpInstaller] yt-dlp is missing, downloading ${asset}...`);
  const [checksums, binary] = await Promise.all([
    downloadAsync("SHA2-256SUMS"),
    downloadAsync(asset),
  ]);

  const expected = checksums
    .toString("utf8")
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .find(([, fileName]) => fileName === asset)?.[0];
  if (!expected || createHash("sha256").update(binary).digest("hex") !== expected) {
    throw new Error(`The checksum of the downloaded ${asset} is wrong`);
  }

  // Written under another name first, so that an interrupted write never looks like an installed copy.
  const temporaryPath = `${installPath}.download`;
  await fs.mkdir(path.dirname(installPath), { recursive: true });
  await fs.writeFile(temporaryPath, binary, { mode: EXECUTABLE_MODE });
  await fs.rename(temporaryPath, installPath);
  console.log(`[YtDlpInstaller] Installed yt-dlp to ${installPath}`);
}

function downloadAsync(fileName: string): Promise<Buffer> {
  return retryOnce(async () => {
    // Electron's fetch uses the system proxy, and always verifies certificates. Node's does not when
    // NODE_TLS_REJECT_UNAUTHORIZED is 0, as in development, and this file is going to be executed.
    const response = await net.fetch(`${RELEASE_URL}/${fileName}`, {
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Downloading ${fileName} failed: HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  }, RETRY_DELAY_MS);
}
