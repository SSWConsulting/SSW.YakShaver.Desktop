import { fetchWithConnectRetry } from "../../utils/connect-retry";
import { formatAndReportError } from "../../utils/error-utils";
import { McpOAuthTokenStorage, type StoredOAuthTokens } from "../storage/mcp-oauth-token-storage";
import {
  isInvalidRefreshTokenError,
  McpTokenRefreshError,
  refreshTokenWithBackendWithRetry,
} from "./mcp-oauth";

const UNAUTHORIZED_STATUS = 401;

export interface OAuthServer {
  id: string;
  name: string;
  url: string;
}

/**
 * Refreshes in progress, by server id. A provider may accept a refresh token only once, so a second
 * refresh with the same token would be rejected and would sign the user out.
 */
const inFlightRefreshes = new Map<string, Promise<StoredOAuthTokens | undefined>>();

/**
 * Returns the server's stored tokens, refreshed first when they have expired or when the server has
 * rejected `rejectedAccessToken`. Returns undefined when the user has to sign in.
 *
 * Throws, and keeps the stored tokens, when the refresh fails for a transient reason (#836).
 */
export async function getValidTokensAsync(
  server: OAuthServer,
  rejectedAccessToken?: string,
): Promise<StoredOAuthTokens | undefined> {
  const storage = McpOAuthTokenStorage.getInstance();
  const tokens = await storage.getTokensAsync(server.id);
  if (!tokens?.refresh_token) return tokens;
  if (!storage.isTokenExpired(tokens) && tokens.access_token !== rejectedAccessToken) return tokens;

  let refresh = inFlightRefreshes.get(server.id);
  if (!refresh) {
    refresh = refreshTokensAsync(server, tokens, tokens.refresh_token).finally(() =>
      inFlightRefreshes.delete(server.id),
    );
    inFlightRefreshes.set(server.id, refresh);
  }
  return await refresh;
}

async function refreshTokensAsync(
  server: OAuthServer,
  staleTokens: StoredOAuthTokens,
  refreshToken: string,
): Promise<StoredOAuthTokens | undefined> {
  const storage = McpOAuthTokenStorage.getInstance();
  // Another refresh, a sign-in or a sign-out may have changed the stored tokens in the meantime.
  // Their result wins over this one.
  const isReplaced = (current: StoredOAuthTokens | undefined) =>
    current?.access_token !== staleTokens.access_token;

  const beforeRefresh = await storage.getTokensAsync(server.id);
  if (isReplaced(beforeRefresh)) return beforeRefresh;

  try {
    console.log(`[McpTokenRefresh] Refreshing the token for ${server.name}...`);
    const newTokens = await refreshTokenWithBackendWithRetry(server.url, refreshToken);

    const afterRefresh = await storage.getTokensAsync(server.id);
    if (isReplaced(afterRefresh)) return afterRefresh;

    // A provider that keeps the refresh token valid may leave it out of its answer.
    await storage.saveTokensAsync(server.id, {
      ...newTokens,
      refresh_token: newTokens.refresh_token ?? refreshToken,
    });
    return await storage.getTokensAsync(server.id);
  } catch (error) {
    const isRejected = isInvalidRefreshTokenError(error);
    if (isRejected) {
      const afterRefresh = await storage.getTokensAsync(server.id);
      if (isReplaced(afterRefresh)) return afterRefresh;
    }

    // Reported centrally, so that an unexpected sign-out can be diagnosed (#836). Never log tokens.
    console.warn(
      `[McpTokenRefresh] ${isRejected ? "Refresh token rejected, clearing the stored tokens" : "Transient refresh failure, keeping the stored tokens"} for ${server.name} (server ${server.id}).`,
      error,
    );
    const status = error instanceof McpTokenRefreshError ? error.status : undefined;
    formatAndReportError(error, "mcp_token_refresh", {
      serverId: server.id,
      reason: isRejected ? "invalid_grant_cleared" : "transient_preserved",
      ...(status !== undefined ? { status } : {}),
    });

    if (!isRejected) throw error;
    await storage.clearTokensAsync(server.id);
    return undefined;
  }
}

/**
 * A fetch for an OAuth server's MCP transport. It reads the token for each request, so a connection
 * outlives its access token. After a 401 it refreshes the token and sends the request once more,
 * which is safe because the server did not process the rejected request.
 */
export function createOAuthFetch(server: OAuthServer): typeof fetch {
  return async (input, init) => {
    const send = (accessToken: string | undefined) => {
      const headers = new Headers(init?.headers);
      if (accessToken) headers.set("Authorization", `Bearer ${accessToken}`);
      return fetchWithConnectRetry(input, { ...init, headers });
    };

    const accessToken = (await getValidTokensAsync(server))?.access_token;
    const response = await send(accessToken);
    if (response.status !== UNAUTHORIZED_STATUS || !accessToken) return response;

    const newAccessToken = (await getValidTokensAsync(server, accessToken))?.access_token;
    if (!newAccessToken || newAccessToken === accessToken) return response;

    await response.body?.cancel();
    return await send(newAccessToken);
  };
}
