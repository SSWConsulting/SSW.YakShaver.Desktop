import { createReadStream, existsSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { OAuth2Client } from "google-auth-library";
// Import only the two APIs used here: the "googleapis" root module loads the client of every Google
// API, which alone added about half a second to app startup.
import { oauth2 } from "googleapis/build/src/apis/oauth2";
import { youtube } from "googleapis/build/src/apis/youtube";
import { AppError, toErrorInfo } from "../../../shared/utils/app-error";
import { formatAndReportError } from "../../utils/error-utils";
import { YoutubeStorage } from "../storage/youtube-storage";
import { sanitizeYouTubeSnippet } from "../video/youtube-metadata-sanitizer";
import type {
  AuthResult,
  UserInfo,
  VideoUploadOrigin,
  VideoUploadResult,
  YouTubeSnippetUpdate,
} from "./types";
import { classifyYouTubeAuthError, toYouTubeAuthAppError } from "./youtube-auth-error";
import {
  authorizeYouTubeWithBackend,
  convertToTokenData,
  refreshYouTubeTokenWithBackend,
} from "./youtube-oauth";
import { toYouTubeUploadAppError } from "./youtube-upload-error";

export class YouTubeClient {
  private static instance: YouTubeClient;
  private storage = YoutubeStorage.getInstance();

  static getInstance() {
    YouTubeClient.instance ??= new YouTubeClient();
    return YouTubeClient.instance;
  }

  /**
   * Creates an OAuth2Client with the stored access token for making API calls.
   */
  private async getAuthenticatedClient(): Promise<OAuth2Client> {
    const tokens = await this.storage.getYouTubeTokens();
    if (!tokens) throw new Error("No authentication tokens found");

    const client = new OAuth2Client();
    client.setCredentials({
      access_token: tokens.accessToken,
      refresh_token: tokens.refreshToken,
    });
    return client;
  }

  /**
   * Initiates the OAuth flow using the .NET backend.
   * Opens the system browser for authentication and waits for tokens via protocol callback.
   */
  async authenticate(): Promise<AuthResult> {
    try {
      console.log("[YouTubeClient] Starting authentication via backend...");

      // Use backend OAuth flow - opens browser and waits for callback
      // Tokens are stored via protocol callback, we just need to wait for completion
      await authorizeYouTubeWithBackend(this.storage);

      console.log("[YouTubeClient] Authentication successful, fetching user info...");

      // Get user info after successful authentication
      const client = await this.getAuthenticatedClient();
      const { userInfo, hasChannel } = await this.getUserInfo(client);

      // #672: validate channel existence at CONNECT time, not just at upload.
      // A Google account with no YouTube channel can OAuth fine but can't host
      // videos, so treat it as a failed connection with actionable copy instead
      // of a misleading "connected" state the user only discovers is broken on
      // their first upload.
      if (!hasChannel) {
        // Don't leave half-connected tokens behind: clear them so the state stays
        // NOT_AUTHENTICATED and the user can cleanly reconnect once they've made a
        // channel (otherwise isAuthenticated() would report a connected account
        // that can never upload).
        await this.disconnect();
        return { success: false, ...toErrorInfo(new AppError("youtube.noChannelOnConnect")) };
      }

      return { success: true, userInfo };
    } catch (error) {
      const reason = classifyYouTubeAuthError(error);
      // Report to telemetry under the auth context (was mislabelled "youtube_upload"),
      // tagged with the structured reason so sign-out/timeout events are diagnosable (#596).
      formatAndReportError(error, "youtube_auth", { reason });
      console.error(`[YouTubeClient] Authentication failed (${reason}):`, error);
      return {
        success: false,
        // Honest, actionable copy mapped from the structured reason — not a raw
        // internal message and never a false "success".
        ...toErrorInfo(toYouTubeAuthAppError(reason)),
      };
    }
  }

  private async getUserInfo(
    client: OAuth2Client,
  ): Promise<{ userInfo: UserInfo; hasChannel: boolean }> {
    const [userRes, channelRes] = await Promise.all([
      oauth2({ version: "v2", auth: client }).userinfo.get(),
      youtube({ version: "v3", auth: client }).channels.list({ part: ["snippet"], mine: true }),
    ]);

    const user = userRes.data;
    const channel = channelRes.data.items?.[0];
    // Presence of a channel is distinct from it having a (non-empty) title — key
    // it off the items list so a titleless channel isn't misread as "no channel".
    const hasChannel = (channelRes.data.items?.length ?? 0) > 0;

    return {
      userInfo: {
        id: user.id || "",
        name: user.name || "",
        email: user.email || "",
        avatar: user.picture || undefined,
        channelName: channel?.snippet?.title || undefined,
      },
      hasChannel,
    };
  }

  /**
   * Refreshes the access token using the .NET backend.
   */
  async refreshTokens(): Promise<boolean> {
    try {
      const tokenData = await this.storage.getYouTubeTokens();
      if (!tokenData?.refreshToken) {
        console.log("[YouTubeClient] No refresh token available");
        return false;
      }

      console.log("[YouTubeClient] Refreshing tokens via backend...");

      const response = await refreshYouTubeTokenWithBackend(tokenData.refreshToken);
      const newTokenData = convertToTokenData(response, tokenData);

      await this.storage.storeYouTubeTokens(newTokenData);

      console.log("[YouTubeClient] Tokens refreshed successfully");
      return true;
    } catch (error) {
      console.error("[YouTubeClient] Failed to refresh tokens:", error);
      return false;
    }
  }

  async isAuthenticated(): Promise<boolean> {
    const tokens = await this.storage.getYouTubeTokens();
    if (!tokens) return false;

    // If token is not expired, we're authenticated
    if (tokens.expiresAt > Date.now()) return true;

    // Try to refresh the token
    return await this.refreshTokens();
  }

  async getCurrentUser(): Promise<UserInfo | null> {
    try {
      const client = await this.getAuthenticatedClient();
      const { userInfo } = await this.getUserInfo(client);
      return userInfo;
    } catch {
      return null;
    }
  }

  async disconnect(): Promise<void> {
    await this.storage.clearYouTubeTokens();
  }

  async uploadVideo(videoFilePath?: string): Promise<VideoUploadResult> {
    try {
      if (!(await this.isAuthenticated())) {
        return { success: false, ...toErrorInfo(new AppError("youtube.notSignedIn")) };
      }

      const client = await this.getAuthenticatedClient();

      // Use provided file path or fall back to default sample video
      const videoPath = videoFilePath || this.getDefaultVideoPath();
      if (!existsSync(videoPath)) {
        return { success: false, ...toErrorInfo(new AppError("video.fileNotFound")) };
      }

      const youtubeApi = youtube({ version: "v3", auth: client });
      const fileStream = createReadStream(videoPath);
      // biome-ignore lint/suspicious/noExplicitAny: Google API return type is complex
      let response: any;
      try {
        response = await youtubeApi.videos.insert({
          part: ["snippet", "status"],
          requestBody: {
            snippet: {
              title: "Uploaded Video",
              description: "Video uploaded via Desktop Electron App",
              tags: ["electron", "upload"],
              categoryId: "28",
            },
            status: { privacyStatus: "unlisted" },
          },
          media: { body: fileStream },
        });
      } finally {
        fileStream.destroy();
      }

      const { id: videoId, snippet } = response.data;

      if (!videoId) {
        return { success: false, error: "Failed to retrieve uploaded video ID" };
      }

      return {
        success: true,
        data: {
          videoId,
          title: snippet?.title || "Untitled",
          description: snippet?.description || "",
          url: `https://www.youtube.com/watch?v=${videoId}`,
        },
        origin: "upload",
      };
    } catch (error) {
      // Report for telemetry, but surface user-facing copy — notably the no-channel case (#672).
      formatAndReportError(error, "youtube_upload");
      return {
        success: false,
        ...toErrorInfo(toYouTubeUploadAppError(error)),
      };
    }
  }

  async updateVideoMetadata(
    videoId: string,
    snippet: YouTubeSnippetUpdate,
    origin: VideoUploadOrigin = "upload",
  ): Promise<VideoUploadResult> {
    try {
      if (!(await this.isAuthenticated())) {
        return { success: false, ...toErrorInfo(new AppError("youtube.notSignedIn")) };
      }

      if (!videoId?.trim()) {
        return { success: false, error: "Video ID is required" };
      }

      if (origin === "external") {
        return {
          success: false,
          error: "Cannot update metadata for externally sourced videos",
        };
      }

      // #861: sanitize at the API boundary too (defense-in-depth) so a snippet
      // built elsewhere can't reach the YouTube API with disallowed angle
      // brackets / over-length fields that trigger "invalid video description".
      const safeSnippet = sanitizeYouTubeSnippet(snippet);

      const client = await this.getAuthenticatedClient();
      const youtubeApi = youtube({ version: "v3", auth: client });
      const response = await youtubeApi.videos.update({
        part: ["snippet"],
        requestBody: {
          id: videoId,
          snippet: {
            ...safeSnippet,
            categoryId: safeSnippet.categoryId ?? "28",
          },
        },
      });

      const updatedSnippet = response.data.snippet ?? safeSnippet;

      return {
        success: true,
        data: {
          videoId,
          title: updatedSnippet.title || safeSnippet.title,
          description: updatedSnippet.description || safeSnippet.description,
          url: `https://www.youtube.com/watch?v=${videoId}`,
        },
        origin,
      };
    } catch (error) {
      return {
        success: false,
        error: formatAndReportError(error, "youtube_upload"),
      };
    }
  }

  private getDefaultVideoPath(): string {
    return join(app.getAppPath(), "videos", "sample.mp4");
  }
}
