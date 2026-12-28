import type { ReleaseListResult, ReleaseUpdateCheckResult } from "@shared/types/release-channel";
import { app, BrowserWindow, dialog, ipcMain } from "electron";
import { autoUpdater } from "electron-updater";
import {
  AppError,
  formatBackendMessage,
  messageCode,
  toErrorInfo,
} from "../../shared/utils/app-error";
import { config } from "../config/env";
import { setIsQuitting } from "../index";
import type {
  CachedRelease,
  ReleaseCache,
  ReleaseChannel,
} from "../services/storage/release-channel-storage";
import {
  RELEASE_CACHE_VERSION,
  ReleaseChannelStorage,
} from "../services/storage/release-channel-storage";
import { formatAndReportError } from "../utils/error-utils";
import { IPC_CHANNELS } from "./channels";
import {
  clampRateLimitBlockedUntil,
  type GitHubRelease,
  processReleases,
  toCachedReleases,
} from "./releases";

const GITHUB_API_BASE = "https://api.github.com";
const REPO_OWNER = "SSWConsulting";
const REPO_NAME = "SSW.YakShaver.Desktop";
const RELEASES_CACHE_TTL = 5 * 60 * 1000; // 5 minutes
const DEFAULT_RATE_LIMIT_BACKOFF = 60 * 1000;
export class ReleaseChannelIPCHandlers {
  private store = ReleaseChannelStorage.getInstance();
  private releasesCache: ReleaseCache | null = null;
  private releasesCacheLoaded = false;
  private updateCheckInterval: NodeJS.Timeout | null = null;
  private readonly UPDATE_CHECK_INTERVAL = 10 * 60 * 1000; // Check every 10 minutes
  private updateDialogDismissedInSession = false; // Track if user dismissed update dialog this session
  // Track whether the "Update Ready" dialog is currently open (#456) - guards against a second
  // autoUpdater "update-downloaded" event (e.g. a periodic re-check landing while the first
  // dialog is still awaiting a response) from stacking a duplicate dialog on top of it.
  private isUpdateDialogOpen = false;
  // Once the user picks "Restart Now" the app is on its way out (review on #456) - short-circuit
  // any further "update-downloaded" events immediately rather than relying solely on the
  // isUpdateDialogOpen guard, which resets in .finally() before the deferred quitAndInstall() call
  // actually fires and would otherwise leave a narrow window where a second event could stack a
  // dialog moments before quit.
  //
  // Never reset back to false (review on #456): quitAndInstall() is fired via a fire-and-forget
  // setImmediate() with no completion signal, so there is no reliable point at which we could learn
  // the quit was blocked/failed and it's safe to resume showing reminders. Once the user has
  // committed to restarting, permanently suppressing further reminders for the rest of this
  // (soon-to-exit) session is the safer failure mode versus risking a reminder popping up while the
  // app believes it is already on its way out.
  private isRestartingToInstall = false;

  constructor() {
    ipcMain.handle(IPC_CHANNELS.RELEASE_CHANNEL_GET, () => this.getChannel());
    ipcMain.handle(IPC_CHANNELS.RELEASE_CHANNEL_SET, (_, channel: ReleaseChannel) =>
      this.setChannel(channel),
    );
    ipcMain.handle(IPC_CHANNELS.RELEASE_CHANNEL_LIST_RELEASES, () => this.listReleases());
    ipcMain.handle(IPC_CHANNELS.RELEASE_CHANNEL_CHECK_UPDATES, () => this.checkForUpdates());
    ipcMain.handle(IPC_CHANNELS.RELEASE_CHANNEL_GET_CURRENT_VERSION, () => ({
      version: this.getCurrentVersion(),
      commitHash: config.commitHash(),
    }));

    // Setup autoUpdater event listeners
    this.setupAutoUpdaterListeners();
  }

  private setupAutoUpdaterListeners(): void {
    // Enable automatic download
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on("download-progress", (progressObj) => {
      // Send progress to all windows
      BrowserWindow.getAllWindows().forEach((win) => {
        if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
          win.webContents.send(IPC_CHANNELS.RELEASE_CHANNEL_DOWNLOAD_PROGRESS, {
            percent: Math.round(progressObj.percent),
            transferred: progressObj.transferred,
            total: progressObj.total,
          });
        }
      });
    });

    autoUpdater.on("update-downloaded", () => {
      // Skip showing dialog if user already dismissed it this session (#456) - once "Remind Me
      // After Restart" is clicked, no further reminder should appear for the rest of the current session.
      if (this.updateDialogDismissedInSession) {
        return;
      }

      // Skip if the app is already on its way out from a prior "Restart Now" (review on #456) -
      // checked before isUpdateDialogOpen since that guard resets in .finally() slightly before
      // the deferred quitAndInstall() call actually fires.
      if (this.isRestartingToInstall) {
        return;
      }

      // Skip if a reminder dialog is already open (#456) - a subsequent "update-downloaded" event
      // (e.g. the periodic background check firing again) must not stack another dialog on top of
      // one the user hasn't responded to yet.
      if (this.isUpdateDialogOpen) {
        return;
      }
      this.isUpdateDialogOpen = true;

      dialog
        .showMessageBox({
          type: "info",
          title: "Update Ready",
          message:
            "A new version has been downloaded. Restart now to install, or you'll be reminded the next time you start YakShaver.",
          buttons: ["Restart Now", "Remind Me After Restart"],
          defaultId: 0,
          cancelId: 1,
        })
        .then((result) => {
          if (result.response === 0) {
            // The app is quitting to install - short-circuit any further events immediately,
            // ahead of the isUpdateDialogOpen reset in .finally() below.
            this.isRestartingToInstall = true;
            // Set isQuitting to true so that the before-quit handler allows the app to quit
            setIsQuitting(true);
            // Force immediate quit and install
            setImmediate(() => {
              // isSilent: false, isForceRunAfter: true, check docs: https://www.jsdocs.io/package/electron-updater#AppUpdater.quitAndInstall
              autoUpdater.quitAndInstall(false, true);
            });
          } else {
            // User chose "Remind Me After Restart" - remember this for the current session so no
            // further reminder is shown, whether from another "update-downloaded" event or the
            // periodic check. The reminder returns on the next app start (#456, #999).
            this.updateDialogDismissedInSession = true;
          }
        })
        .catch((err) => {
          console.error("Error showing update dialog:", err);
        })
        .finally(() => {
          // Keep the guard for the full lifetime of the native dialog. This dialog has no reliable
          // cross-platform cancellation configured, so releasing the guard on a timeout would
          // allow another dialog to stack on top while the original is still visible.
          this.isUpdateDialogOpen = false;
        });
    });
  }

  private async getChannel(): Promise<ReleaseChannel> {
    return await this.store.getChannel();
  }

  private async setChannel(channel: ReleaseChannel): Promise<void> {
    await this.store.setChannel(channel);
    await this.configureAutoUpdater(channel);
    this.startPeriodicUpdateChecks();
  }

  private async loadPersistedReleasesCache(): Promise<void> {
    if (this.releasesCacheLoaded) {
      return;
    }

    try {
      this.releasesCache = await this.store.getReleaseCache();
    } catch (error) {
      const errorMessage = formatAndReportError(error, "load_release_cache");
      console.warn(`Failed to load GitHub release cache: ${errorMessage}`);
      this.releasesCache = null;
    } finally {
      this.releasesCacheLoaded = true;
    }
  }

  private async persistReleasesCache(): Promise<void> {
    if (!this.releasesCache) {
      return;
    }

    try {
      await this.store.setReleaseCache(this.releasesCache);
    } catch (error) {
      const errorMessage = formatAndReportError(error, "persist_release_cache");
      console.warn(`Failed to persist GitHub release cache: ${errorMessage}`);
    }
  }

  private getRateLimitBlockedUntil(response: Response): number {
    const now = Date.now();
    const retryAfterSeconds = Number.parseInt(response.headers.get("retry-after") ?? "", 10);
    if (Number.isFinite(retryAfterSeconds)) {
      return clampRateLimitBlockedUntil(now + retryAfterSeconds * 1000, now);
    }

    const resetEpochSeconds = Number.parseInt(response.headers.get("x-ratelimit-reset") ?? "", 10);
    if (Number.isFinite(resetEpochSeconds)) {
      return clampRateLimitBlockedUntil(resetEpochSeconds * 1000, now);
    }

    return now + DEFAULT_RATE_LIMIT_BACKOFF;
  }

  private getRateLimitFallback(): ReleaseListResult {
    if (this.releasesCache?.releases.length) {
      return {
        status: "warning",
        releases: processReleases(this.releasesCache.releases),
        warning: formatBackendMessage("releases.rateLimitedCached"),
        ...messageCode("releases.rateLimitedCached"),
      };
    }

    return {
      status: "error",
      ...toErrorInfo(new AppError("releases.rateLimited")),
    };
  }

  private async listReleases(): Promise<ReleaseListResult> {
    try {
      await this.loadPersistedReleasesCache();

      if (this.releasesCache?.blockedUntil && Date.now() < this.releasesCache.blockedUntil) {
        return this.getRateLimitFallback();
      }

      if (this.releasesCache && Date.now() - this.releasesCache.fetchedAt < RELEASES_CACHE_TTL) {
        return { status: "success", releases: processReleases(this.releasesCache.releases) };
      }

      const headers: Record<string, string> = {
        Accept: "application/vnd.github+json",
        "User-Agent": `${app.getName()}/${app.getVersion()}`,
      };

      if (this.releasesCache?.etag) {
        headers["If-None-Match"] = this.releasesCache.etag;
      }

      const response = await fetch(
        `${GITHUB_API_BASE}/repos/${REPO_OWNER}/${REPO_NAME}/releases?per_page=100`,
        {
          headers,
        },
      );

      if (response.status === 304 && this.releasesCache) {
        this.releasesCache.fetchedAt = Date.now();
        this.releasesCache.blockedUntil = undefined;
        await this.persistReleasesCache();
        return { status: "success", releases: processReleases(this.releasesCache.releases) };
      }

      if (!response.ok) {
        const errorBody = await response.text();
        const isRateLimited =
          response.status === 429 ||
          (response.status === 403 &&
            (response.headers.get("x-ratelimit-remaining") === "0" ||
              /rate limit/i.test(errorBody)));

        if (isRateLimited) {
          this.releasesCache = {
            version: RELEASE_CACHE_VERSION,
            releases: this.releasesCache?.releases ?? [],
            fetchedAt: this.releasesCache?.fetchedAt ?? 0,
            etag: this.releasesCache?.etag,
            blockedUntil: this.getRateLimitBlockedUntil(response),
          };
          await this.persistReleasesCache();
          return this.getRateLimitFallback();
        }

        return {
          status: "error",
          ...toErrorInfo(
            new AppError("releases.fetchFailedWithReason", { detail: response.statusText }),
          ),
        };
      }

      const releases: GitHubRelease[] = await response.json();
      const cachedReleases = toCachedReleases(releases);
      this.releasesCache = {
        version: RELEASE_CACHE_VERSION,
        releases: cachedReleases,
        fetchedAt: Date.now(),
        etag: response.headers.get("etag") ?? undefined,
      };
      await this.persistReleasesCache();

      return { status: "success", releases: processReleases(cachedReleases) };
    } catch (error) {
      const errMsg = formatAndReportError(error, "fetch_releases");
      return {
        status: "error",
        error: errMsg,
      };
    }
  }

  /**
   * Get all releases for a specific PR number, sorted by published date (newest first)
   */
  private getPRReleases(prNumber: string): CachedRelease[] {
    if (!this.releasesCache) {
      return [];
    }

    return this.releasesCache.releases
      .filter((release) => release.prNumber === prNumber)
      .sort((a, b) => new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime());
  }

  /**
   * Extract PR number from channel format (e.g., "beta.15" -> "15")
   * @returns PR number or null if format is invalid
   */
  private extractPRNumberFromChannel(channel: string): string | null {
    const prMatch = channel.match(/beta\.(\d+)/);
    return prMatch ? prMatch[1] : null;
  }

  private async checkForUpdates(): Promise<ReleaseUpdateCheckResult> {
    // Skip update checks in development/unpackaged mode
    if (!app.isPackaged) {
      return {
        status: "error",
        available: false,
        ...toErrorInfo(new AppError("releases.packagedOnly")),
        currentVersion: this.getCurrentVersion(),
      };
    }

    const currentVersion = this.getCurrentVersion();

    try {
      const channel = await this.getChannel();

      // For PR channels
      if (channel.type === "pr" && channel.channel) {
        const listedReleases = await this.listReleases();
        if (listedReleases.status === "error") {
          return { ...listedReleases, available: false, currentVersion };
        }
        if (listedReleases.status === "warning") {
          return {
            status: "warning",
            available: false,
            warning: listedReleases.warning,
            messageCode: listedReleases.messageCode,
            currentVersion,
          };
        }

        if (!this.releasesCache) {
          return {
            status: "error",
            available: false,
            ...toErrorInfo(new AppError("releases.fetchFailed")),
            currentVersion,
          };
        }

        const prNumber = this.extractPRNumberFromChannel(channel.channel);
        if (!prNumber) {
          return {
            status: "error",
            available: false,
            error: `Invalid channel format: ${channel.channel}`,
            currentVersion,
          };
        }
        const prReleases = this.getPRReleases(prNumber);
        if (prReleases.length === 0) {
          return {
            status: "error",
            available: false,
            ...toErrorInfo(new AppError("releases.noneForPr", { number: prNumber })),
            currentVersion,
          };
        }

        const latestRelease = prReleases[0];
        const targetVersion = latestRelease.tag;
        const isCurrentlyOnThisVersion = currentVersion === targetVersion;

        // If not on this version, trigger download
        if (!isCurrentlyOnThisVersion) {
          // Explicitly set the channel before configuring feed URL
          autoUpdater.channel = channel.channel;
          autoUpdater.setFeedURL({
            provider: "generic",
            url: `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/download/${targetVersion}`,
            channel: channel.channel,
          });
          autoUpdater.allowPrerelease = true;
          autoUpdater.allowDowngrade = true;

          try {
            const result = await autoUpdater.checkForUpdates();
            if (result?.updateInfo) {
              return {
                status: "update-available",
                available: true,
                version: targetVersion,
                currentVersion,
              };
            } else {
              return {
                status: "error",
                available: false,
                ...toErrorInfo(new AppError("releases.manifestMissing")),
                currentVersion,
              };
            }
          } catch (error) {
            const errMsg = formatAndReportError(error, "check_prerelease");
            return {
              status: "error",
              available: false,
              error: errMsg,
              currentVersion,
            };
          }
        }

        return {
          status: "up-to-date",
          available: false,
          currentVersion,
        };
      }

      // For latest stable channel, use GitHub provider
      await this.configureAutoUpdater(channel);
      autoUpdater.allowDowngrade = false;
      const result = await autoUpdater.checkForUpdates();
      if (result?.updateInfo) {
        const updateVersion = result.updateInfo.version;
        if (updateVersion !== currentVersion) {
          return {
            status: "update-available",
            available: true,
            version: updateVersion,
            currentVersion,
          };
        }
      }
      return { status: "up-to-date", available: false, currentVersion };
    } catch (error) {
      const errMsg = formatAndReportError(error, "check_update");
      return {
        status: "error",
        available: false,
        error: errMsg,
        currentVersion,
      };
    }
  }

  private getCurrentVersion(): string {
    return app.getVersion();
  }

  /**
   * Start periodic update checks in the background
   */
  private startPeriodicUpdateChecks(): void {
    // Clear any existing interval
    if (this.updateCheckInterval) {
      clearInterval(this.updateCheckInterval);
    }

    // Skip in development/unpackaged mode
    if (!app.isPackaged) {
      return;
    }

    // Route periodic checks through the same channel-aware path as manual update checks.
    this.updateCheckInterval = setInterval(() => {
      this.checkForUpdates().catch((err) => {
        console.error("Periodic update check failed:", err);
      });
    }, this.UPDATE_CHECK_INTERVAL);
  }

  /**
   * Stop periodic update checks
   */
  public stopPeriodicUpdateChecks(): void {
    if (this.updateCheckInterval) {
      clearInterval(this.updateCheckInterval);
      this.updateCheckInterval = null;
    }
  }

  public async configureAutoUpdater(
    channel: ReleaseChannel,
    triggerImmediateCheck = false,
  ): Promise<void> {
    // Skip configuration in development/unpackaged mode
    if (!app.isPackaged) {
      return;
    }

    // Configure autoUpdater based on channel
    if (channel.type === "latest") {
      autoUpdater.channel = "latest";
      autoUpdater.allowPrerelease = false;
      autoUpdater.allowDowngrade = false;

      // Set update server (GitHub releases)
      autoUpdater.setFeedURL({
        provider: "github",
        owner: REPO_OWNER,
        repo: REPO_NAME,
        private: false,
      });

      if (triggerImmediateCheck) {
        setTimeout(() => {
          autoUpdater.checkForUpdates().catch((err) => {
            console.error("Startup update check failed:", err);
          });
        }, 2000);
      }
    } else if (channel.type === "pr" && channel.channel) {
      // For PR channels, we need to find the latest release tag first
      const prNumber = this.extractPRNumberFromChannel(channel.channel);
      if (prNumber) {
        const listedReleases = await this.listReleases();

        if (listedReleases.status === "error") {
          console.warn(`Failed to configure PR release channel: ${listedReleases.error}`);
        } else if (this.releasesCache) {
          const prReleases = this.getPRReleases(prNumber);

          if (prReleases.length > 0) {
            const latestRelease = prReleases[0];
            // Explicitly set the channel before configuring feed URL
            autoUpdater.channel = channel.channel;
            autoUpdater.setFeedURL({
              provider: "generic",
              url: `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/download/${latestRelease.tag}`,
              channel: channel.channel,
            });
            autoUpdater.allowPrerelease = true;
            autoUpdater.allowDowngrade = true;

            const currentVersion = app.getVersion();
            const isOnLatest = currentVersion === latestRelease.tag;

            if (triggerImmediateCheck && !isOnLatest) {
              setTimeout(() => {
                autoUpdater.checkForUpdates().catch((err) => {
                  console.error("Startup update check failed:", err);
                });
              }, 2000);
            }
          } else {
            console.warn(`No releases found for PR #${prNumber}`);
          }
        }
      }
    }

    this.startPeriodicUpdateChecks();
  }
}
