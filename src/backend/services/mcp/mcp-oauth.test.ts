import { EventEmitter } from "node:events";
import { shell } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getPortalAccessToken } = vi.hoisted(() => ({
  getPortalAccessToken: vi.fn(),
}));

vi.mock("electron", () => ({ shell: { openExternal: vi.fn() } }));
vi.mock("../../config/env", () => ({
  config: {
    portalApiUrl: () => "https://api.test/api",
    isDev: () => true,
    azure: () => undefined,
  },
}));
vi.mock("../auth/identity-server-auth", () => ({
  IdentityServerAuthService: {
    getInstance: () => ({ getAccessToken: getPortalAccessToken }),
  },
}));
// Keep the real storage chain (electron safeStorage / app) out of these unit tests.
vi.mock("../storage/mcp-oauth-token-storage", () => ({
  McpOAuthTokenStorage: {
    TOKENS_UPDATED_EVENT: "tokens-updated",
    getInstance: vi.fn(),
  },
}));

import type { McpOAuthTokenStorage } from "../storage/mcp-oauth-token-storage";
import {
  authorizeWithBackend,
  extractUpstreamOAuthErrorCode,
  inferMcpOAuthProvider,
  isInvalidRefreshTokenError,
  McpTokenRefreshError,
  refreshTokenWithBackend,
  refreshTokenWithBackendWithRetry,
  resolveMcpOAuthTimeoutMs,
} from "./mcp-oauth";

const TOKENS = {
  access_token: "new-access",
  refresh_token: "new-refresh",
  token_type: "bearer",
  expires_in: 3600,
};

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as unknown as Response;
}

/**
 * Reproduces the REAL `/mcp/auth/refresh` failure body. The backend never forwards the
 * upstream OAuth error verbatim — it returns HTTP 400 with `{ error: ex.Message }` where the
 * message is `"Token exchange failed with status <UpstreamStatus>: <raw upstream body>"`
 * (SSWConsulting/SSW.YakShaver: McpOAuthService.RequestAccessTokenAsync + McpEndpoints.RefreshMcpToken).
 */
function backendRefreshError(upstreamStatus: string, upstreamBody: unknown): Response {
  const body = typeof upstreamBody === "string" ? upstreamBody : JSON.stringify(upstreamBody);
  return jsonResponse(400, {
    error: `Token exchange failed with status ${upstreamStatus}: ${body}`,
  });
}

function createTokenStorage() {
  const events = new EventEmitter();
  let storedTokens: typeof TOKENS | undefined;
  const saveTokensAsync = vi
    .fn()
    .mockImplementation(async (_serverId: string, tokens: typeof TOKENS) => {
      storedTokens = tokens;
      events.emit("tokens-updated", "server-1");
    });
  const completeOAuthAsync = vi
    .fn()
    .mockImplementation(async (serverId: string, tokens: typeof TOKENS) => {
      if (storedTokens) {
        return false;
      }
      await saveTokensAsync(serverId, tokens);
      return true;
    });

  return {
    storage: {
      getTokensAsync: vi.fn().mockImplementation(async () => storedTokens),
      saveTokensAsync,
      completeOAuthAsync,
      on: events.on.bind(events),
      off: events.off.bind(events),
    } as unknown as McpOAuthTokenStorage,
    completeOAuthAsync,
    getStoredTokens: () => storedTokens,
  };
}

describe("authorizeWithBackend — OAuth result recovery (#771)", () => {
  beforeEach(() => {
    getPortalAccessToken.mockReset().mockResolvedValue("portal-access-token");
    vi.mocked(shell.openExternal).mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("recovers tokens by polling when the deep-link callback is cancelled", async () => {
    const serverUrl = "https://api.githubcopilot.com/mcp/?original=true";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(202, {}))
      .mockResolvedValueOnce(jsonResponse(200, TOKENS));
    vi.stubGlobal("fetch", fetchMock);
    const { storage, completeOAuthAsync, getStoredTokens } = createTokenStorage();

    await expect(
      authorizeWithBackend(storage, serverUrl, "server-1", {
        provider: "github",
        pollIntervalMs: 1,
        timeoutMs: 100,
      }),
    ).resolves.toEqual(TOKENS);

    expect(shell.openExternal).toHaveBeenCalledWith(
      "https://github.com/login/oauth/authorize?state=oauth-state",
    );
    expect(getStoredTokens()).toEqual(TOKENS);
    expect(completeOAuthAsync).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("https://api.test/api/mcp/auth/start?"),
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        headers: expect.objectContaining({ Authorization: "Bearer portal-access-token" }),
      }),
    );
    const startUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    expect(startUrl.searchParams.get("serverUrl")).toBe(serverUrl);
    expect(startUrl.searchParams.get("provider")).toBe("github");
    // The redirect URI also carries a per-attempt id (#965) so a failure deep-linked by a stale tab
    // cannot cancel this attempt. Its value is a fresh uuid, so match the shape rather than pin it.
    const redirectUri = new URL(String(startUrl.searchParams.get("redirectUri")));
    expect(redirectUri.searchParams.get("serverId")).toBe("server-1");
    expect(redirectUri.searchParams.get("attemptId")).toEqual(expect.any(String));
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.test/api/mcp/auth/result?serverUrl=https%3A%2F%2Fapi.githubcopilot.com%2Fmcp%2F%3Foriginal%3Dtrue&retrievalToken=retrieval-token",
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        headers: expect.objectContaining({ Authorization: "Bearer portal-access-token" }),
      }),
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(3));
  });

  it("includes backend problem details when starting OAuth fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(400, {
          detail: 'Required parameter "string redirectUri" was not provided from query string.',
        }),
      ),
    );
    const { storage } = createTokenStorage();

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        provider: "github",
      }),
    ).rejects.toThrow('Required parameter "string redirectUri"');

    expect(shell.openExternal).not.toHaveBeenCalled();
  });

  it("wraps start request network failures with actionable backend guidance", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));
    const { storage } = createTokenStorage();

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        provider: "github",
      }),
    ).rejects.toThrow("Ensure the YakShaver backend is running");

    expect(shell.openExternal).not.toHaveBeenCalled();
  });

  it("surfaces a browser launch failure without leaving an unhandled rejection", async () => {
    const unhandledRejections: unknown[] = [];
    const collectUnhandledRejection = (reason: unknown) => unhandledRejections.push(reason);
    process.on("unhandledRejection", collectUnhandledRejection);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValue(jsonResponse(202, {}));
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();
    vi.mocked(shell.openExternal).mockRejectedValue(
      new Error("No application is registered to open this URL"),
    );

    try {
      await expect(
        authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
          provider: "github",
          pollIntervalMs: 1,
          timeoutMs: 100,
        }),
      ).rejects.toThrow("No application is registered to open this URL");

      // Node reports unhandled rejections a macrotask after the aborts in `finally` land.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(unhandledRejections).toEqual([]);
    } finally {
      process.off("unhandledRejection", collectUnhandledRejection);
    }
  });

  it("reports request timeouts without blaming the backend or SSL certificate", async () => {
    const timeoutError = new Error("The operation was aborted due to timeout");
    timeoutError.name = "TimeoutError";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(timeoutError));
    const { storage } = createTokenStorage();

    const error = await authorizeWithBackend(
      storage,
      "https://api.githubcopilot.com/mcp/",
      "server-1",
      {
        provider: "github",
      },
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    if (!(error instanceof Error)) {
      throw new Error("Expected OAuth start to reject with an Error");
    }
    expect(error.message).toContain("Timed out while trying to start MCP OAuth");
    expect(error.message).not.toContain("SSL certificate");
  });

  it("keeps the wording for a cancelled start request", async () => {
    const abortError = new Error("The operation was aborted due to timeout");
    abortError.name = "AbortError";
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(abortError));
    const { storage } = createTokenStorage();

    const error = await authorizeWithBackend(
      storage,
      "https://api.githubcopilot.com/mcp/",
      "server-1",
      {
        provider: "github",
      },
    ).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(Error);
    if (!(error instanceof Error)) {
      throw new Error("Expected OAuth start to reject with an Error");
    }
    expect(error.message).toContain("Cancelled while trying to start MCP OAuth.");
    expect(error.message).not.toContain("SSL certificate");
  });

  it("defaults legacy deep-link-only OAuth waits to 60 seconds", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        jsonResponse(200, {
          authorizationUrl: "https://auth.atlassian.test/authorize",
        }),
      ),
    );
    const { storage } = createTokenStorage();
    const authorization = authorizeWithBackend(
      storage,
      "https://mcp.atlassian.com/v1/mcp",
      "server-1",
    );
    const errorPromise = authorization.catch((error: unknown) => error);

    await vi.waitFor(() => expect(shell.openExternal).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(60_000);

    const error = await errorPromise;
    expect(error).toBeInstanceOf(Error);
    if (!(error instanceof Error)) {
      throw new Error("Expected legacy OAuth to reject with an Error");
    }
    expect(error.message).toContain("timed out");
  });

  it("consumes the backend result when the deep-link callback completes first", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(202, {}))
      .mockResolvedValueOnce(jsonResponse(200, TOKENS));
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();
    vi.mocked(shell.openExternal).mockImplementation(async () => {
      await Promise.resolve();
      await storage.saveTokensAsync("server-1", TOKENS);
    });

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        provider: "github",
        pollIntervalMs: 10,
        timeoutMs: 100,
      }),
    ).resolves.toEqual(TOKENS);

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining("/mcp/auth/result?"),
      expect.objectContaining({
        signal: expect.any(AbortSignal),
        headers: expect.objectContaining({ Authorization: "Bearer portal-access-token" }),
      }),
    );
    const requestsWhenCompleted = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(50);
    expect(fetchMock).toHaveBeenCalledTimes(requestsWhenCompleted);
  });

  it("keeps successful deep-link tokens when final result consumption fails", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(202, {}))
      .mockResolvedValueOnce(jsonResponse(500, { error: "temporarily unavailable" }));
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();
    vi.mocked(shell.openExternal).mockImplementation(async () => {
      await storage.saveTokensAsync("server-1", TOKENS);
    });

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        provider: "github",
        pollIntervalMs: 10,
        timeoutMs: 100,
      }),
    ).resolves.toEqual(TOKENS);

    await vi.waitFor(() =>
      expect(warnSpy).toHaveBeenCalledWith(
        "[McpOAuth] Failed to consume the backend OAuth result after Deep Link completion:",
        expect.stringContaining("temporarily unavailable"),
      ),
    );
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("recovers after transient result polling failures", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(jsonResponse(500, { error: "temporarily unavailable" }))
      .mockResolvedValueOnce(jsonResponse(200, TOKENS));
    vi.stubGlobal("fetch", fetchMock);
    const { storage, getStoredTokens } = createTokenStorage();

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        provider: "github",
        pollIntervalMs: 1,
        timeoutMs: 200,
      }),
    ).resolves.toEqual(TOKENS);

    expect(shell.openExternal).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(getStoredTokens()).toEqual(TOKENS);
  });

  it("retries local persistence without fetching an already-consumed result again", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, TOKENS));
    vi.stubGlobal("fetch", fetchMock);
    const { storage, completeOAuthAsync, getStoredTokens } = createTokenStorage();
    completeOAuthAsync.mockRejectedValueOnce(new Error("Safe storage is temporarily unavailable"));

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        provider: "github",
        pollIntervalMs: 1,
        timeoutMs: 100,
      }),
    ).resolves.toEqual(TOKENS);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(completeOAuthAsync).toHaveBeenCalledTimes(2);
    expect(getStoredTokens()).toEqual(TOKENS);
  });

  it("resets polling backoff after successfully consuming the backend result", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(jsonResponse(200, TOKENS));
    vi.stubGlobal("fetch", fetchMock);
    const { storage, completeOAuthAsync } = createTokenStorage();
    completeOAuthAsync.mockRejectedValueOnce(new Error("Safe storage is temporarily unavailable"));

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        provider: "github",
        pollIntervalMs: 2,
        timeoutMs: 100,
      }),
    ).resolves.toEqual(TOKENS);

    expect(warnSpy.mock.calls.map(([message]) => message)).toEqual([
      "[McpOAuth] OAuth result recovery failed transiently; retrying in 2ms:",
      "[McpOAuth] OAuth result recovery failed transiently; retrying in 2ms:",
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(completeOAuthAsync).toHaveBeenCalledTimes(2);
  });

  it("retries when the portal access token is temporarily unavailable", async () => {
    getPortalAccessToken
      .mockResolvedValueOnce("starting-user-token")
      .mockResolvedValueOnce(undefined)
      .mockResolvedValue("refreshed-user-token");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(200, TOKENS));
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        provider: "github",
        pollIntervalMs: 1,
        timeoutMs: 100,
      }),
    ).resolves.toEqual(TOKENS);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(getPortalAccessToken).toHaveBeenCalledTimes(3);
  });

  it("uses the current signed-in account when polling an existing OAuth state", async () => {
    getPortalAccessToken
      .mockResolvedValueOnce("starting-user-token")
      .mockResolvedValue("current-user-token");
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(403, {}));
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();

    // 403 is the backend saying the account it authenticated owns no result here, so the advice is to
    // get the account linked — not to sign in again, which cannot change the outcome.
    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        provider: "github",
        pollIntervalMs: 1,
        timeoutMs: 100,
      }),
    ).rejects.toThrow("not linked to a YakShaver tenant");

    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining("/mcp/auth/result?"),
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: "Bearer current-user-token" }),
      }),
    );
  });

  it("fails before opening a browser when the backend issues no retrieval token", async () => {
    const openExternal = vi.mocked((await import("electron")).shell.openExternal);
    openExternal.mockClear();
    const fetchMock = vi.fn().mockResolvedValueOnce(
      // A backend deployed before recoverable results, or one that treated this start as anonymous.
      jsonResponse(200, {
        authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        provider: "github",
        pollIntervalMs: 1,
        timeoutMs: 100,
      }),
    ).rejects.toThrow("does not support recoverable MCP OAuth");

    // Stranding the user on a consent screen whose result can never be collected is the failure this
    // guards against, so no browser may have been opened.
    expect(openExternal).not.toHaveBeenCalled();
  });

  it("tells the user to sign in again when the portal rejects the token", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(401, {}));
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();

    // Unlike 403, signing in again is the fix here — so the two must not share a message.
    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        provider: "github",
        pollIntervalMs: 1,
        timeoutMs: 100,
      }),
    ).rejects.toThrow("sign-in expired");
  });

  it("reports an expired or consumed state when the deep-link never arrives", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(404, {}));
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        pollIntervalMs: 1,
        timeoutMs: 100,
      }),
    ).rejects.toThrow("Reconnect the MCP server");

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not accept a late deep-link after the result endpoint returns terminal 404", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(404, {}));
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();
    vi.mocked(shell.openExternal).mockImplementation(async () => {
      setTimeout(() => void storage.saveTokensAsync("server-1", TOKENS), 10);
    });

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        pollIntervalMs: 1,
        timeoutMs: 100,
      }),
    ).rejects.toThrow("Reconnect the MCP server");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(await storage.getTokensAsync("server-1")).toBeUndefined();
  });

  it("asks the user to reconnect when OAuth does not finish before the result expires", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValue(jsonResponse(202, {}));
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        pollIntervalMs: 1,
        timeoutMs: 10,
      }),
    ).rejects.toThrow("Reconnect the MCP server");
  });

  it("uses the Azure DevOps provider for Azure-hosted MCP servers", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://app.vssps.visualstudio.com/oauth2/authorize",
          retrievalToken: "azure-retrieval-token",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(404, {}));
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();

    await expect(
      authorizeWithBackend(storage, "https://mcp.dev.azure.com/org", "server-1", {
        pollIntervalMs: 1,
        timeoutMs: 100,
      }),
    ).rejects.toThrow("Reconnect the MCP server");

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining("provider=azure-devops"),
      expect.anything(),
    );
  });

  // MCPServerClient.isAuthError() needs the status to offer Reauthorize instead of Disconnect.
  it("asks the user to sign in again when the result request returns 401", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValueOnce(jsonResponse(401, {}));
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        pollIntervalMs: 1,
        timeoutMs: 100,
      }),
    ).rejects.toMatchObject({
      status: 401,
      code: "mcp.signInExpired",
      message: expect.stringContaining("Sign in again"),
    });
  });

  it("does not miss a deep-link callback that completes as the browser opens", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          authorizationUrl: "https://github.com/login/oauth/authorize?state=oauth-state",
          retrievalToken: "retrieval-token",
        }),
      )
      .mockResolvedValue(jsonResponse(202, {}));
    vi.stubGlobal("fetch", fetchMock);
    const { storage } = createTokenStorage();
    vi.mocked(shell.openExternal).mockImplementation(async () => {
      await storage.saveTokensAsync("server-1", TOKENS);
    });

    await expect(
      authorizeWithBackend(storage, "https://api.githubcopilot.com/mcp/", "server-1", {
        provider: "github",
        pollIntervalMs: 10,
        timeoutMs: 100,
      }),
    ).resolves.toEqual(TOKENS);
  });
});

describe("inferMcpOAuthProvider", () => {
  it("recognizes only the supported GitHub and Azure DevOps host domains", () => {
    expect(inferMcpOAuthProvider("https://api.githubcopilot.com/mcp/")).toBe("github");
    expect(inferMcpOAuthProvider("https://mcp.dev.azure.com/org")).toBe("azure-devops");
    expect(inferMcpOAuthProvider("https://org.visualstudio.com/mcp")).toBe("azure-devops");
  });

  it("does not infer a provider from lookalike or unrelated hosts", () => {
    expect(inferMcpOAuthProvider("https://api.githubcopilot.com.evil.example/mcp")).toBeUndefined();
    expect(inferMcpOAuthProvider("https://mygithub-proxy.internal/mcp")).toBeUndefined();
    expect(inferMcpOAuthProvider("https://storage.azure.com/mcp")).toBeUndefined();
  });

  it("returns undefined for malformed server URLs", () => {
    expect(inferMcpOAuthProvider("not a URL")).toBeUndefined();
  });
});

describe("resolveMcpOAuthTimeoutMs", () => {
  it("uses provider-specific defaults", () => {
    expect(resolveMcpOAuthTimeoutMs("github")).toBe(5 * 60 * 1000);
    expect(resolveMcpOAuthTimeoutMs("azure-devops")).toBe(5 * 60 * 1000);
    expect(resolveMcpOAuthTimeoutMs(undefined)).toBe(60 * 1000);
  });

  it("honors an explicit timeout for legacy servers", () => {
    expect(resolveMcpOAuthTimeoutMs(undefined, 180_000)).toBe(180_000);
  });
});

describe("extractUpstreamOAuthErrorCode — pulling the upstream code out of the backend wrapper", () => {
  it("extracts invalid_grant from the real wrapped JSON body", () => {
    expect(
      extractUpstreamOAuthErrorCode(
        'Token exchange failed with status BadRequest: {"error":"invalid_grant","error_description":"Token is not active"}',
      ),
    ).toBe("invalid_grant");
  });

  it("extracts the code regardless of field order (error after error_description)", () => {
    expect(
      extractUpstreamOAuthErrorCode(
        'Token exchange failed with status BadRequest: {"error_description":"nope","error":"invalid_client"}',
      ),
    ).toBe("invalid_client");
  });

  it("extracts from a form-encoded upstream body", () => {
    expect(
      extractUpstreamOAuthErrorCode(
        "Token exchange failed with status BadRequest: error=invalid_grant&error_description=expired",
      ),
    ).toBe("invalid_grant");
  });

  it("passes through a cleanly-forwarded bare code (forward-compatible)", () => {
    expect(extractUpstreamOAuthErrorCode("invalid_grant")).toBe("invalid_grant");
  });

  it("returns undefined for a non-OAuth backend error (e.g. missing server config)", () => {
    expect(
      extractUpstreamOAuthErrorCode("No MCP server config found for host github.com"),
    ).toBeUndefined();
    expect(extractUpstreamOAuthErrorCode(undefined)).toBeUndefined();
  });
});

describe("refreshTokenWithBackend — failure classification (#836)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("returns the new tokens on success", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(200, TOKENS)));

    await expect(refreshTokenWithBackend("https://srv", "rt")).resolves.toEqual(TOKENS);
  });

  it("flags the REAL backend-wrapped invalid_grant as a genuinely invalid refresh token", async () => {
    // The actual contract: backend returns 400 { error: "Token exchange failed with status
    // BadRequest: {\"error\":\"invalid_grant\",...}" } — NOT a clean { error: "invalid_grant" }.
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        backendRefreshError("BadRequest", {
          error: "invalid_grant",
          error_description: "Token is not active",
        }),
      ),
    );

    const error = await refreshTokenWithBackend("https://srv", "rt").catch((e) => e);

    expect(error).toBeInstanceOf(McpTokenRefreshError);
    expect(error.isInvalidGrant).toBe(true);
    expect(isInvalidRefreshTokenError(error)).toBe(true);
  });

  it("flags a cleanly-forwarded invalid_grant too (forward-compatible if the backend is fixed)", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse(400, { error: "invalid_grant" })),
    );

    const error = await refreshTokenWithBackend("https://srv", "rt").catch((e) => e);

    expect(error.isInvalidGrant).toBe(true);
    expect(isInvalidRefreshTokenError(error)).toBe(true);
  });

  // Regression guards: only an upstream `invalid_grant` may clear the token. The backend wraps
  // EVERYTHING as a 400, so status alone proves nothing — anything that isn't positively
  // invalid_grant must be transient so we never sign the user out over a non-token fault (#836).

  it("classifies a wrapped invalid_client (client/registration fault) as transient — token preserved", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(backendRefreshError("BadRequest", { error: "invalid_client" })),
    );

    const error = await refreshTokenWithBackend("https://srv", "rt").catch((e) => e);

    expect(error.isInvalidGrant).toBe(false);
    expect(isInvalidRefreshTokenError(error)).toBe(false);
  });

  it("classifies a missing-server-config backend error as transient (not a dead token)", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(400, { error: "No MCP server config found for host github.com" }),
        ),
    );

    const error = await refreshTokenWithBackend("https://srv", "rt").catch((e) => e);

    expect(error.isInvalidGrant).toBe(false);
    expect(isInvalidRefreshTokenError(error)).toBe(false);
  });

  it("classifies a wrapped upstream 5xx as transient (refresh token must be preserved)", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(backendRefreshError("InternalServerError", "upstream temporarily down")),
    );

    const error = await refreshTokenWithBackend("https://srv", "rt").catch((e) => e);

    expect(error).toBeInstanceOf(McpTokenRefreshError);
    expect(error.isInvalidGrant).toBe(false);
    expect(error.isTransient).toBe(true);
  });

  it("classifies a wrapped invalid_request as transient — not a dead grant", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(backendRefreshError("BadRequest", { error: "invalid_request" })),
    );

    const error = await refreshTokenWithBackend("https://srv", "rt").catch((e) => e);

    expect(error.isInvalidGrant).toBe(false);
  });

  it("classifies a 400 with no error code (gateway/WAF wrapping) as transient", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(400, {})));

    const error = await refreshTokenWithBackend("https://srv", "rt").catch((e) => e);

    expect(error.isInvalidGrant).toBe(false);
  });

  it("classifies a 400 with no parseable body as transient", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 400,
        json: async () => {
          throw new Error("no body");
        },
        text: async () => "",
      } as unknown as Response),
    );

    const error = await refreshTokenWithBackend("https://srv", "rt").catch((e) => e);

    expect(error.isInvalidGrant).toBe(false);
  });

  it("classifies a network/SSL failure as transient", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")));

    const error = await refreshTokenWithBackend("https://srv", "rt").catch((e) => e);

    expect(error).toBeInstanceOf(McpTokenRefreshError);
    expect(error.isInvalidGrant).toBe(false);
  });
});

describe("refreshTokenWithBackendWithRetry — bounded retry on transient failures (#836)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("retries a transient failure and then succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(503, { error: "unavailable" }))
      .mockResolvedValueOnce(jsonResponse(200, TOKENS));
    vi.stubGlobal("fetch", fetchMock);
    const sleep = vi.fn().mockResolvedValue(undefined);

    await expect(refreshTokenWithBackendWithRetry("https://srv", "rt", { sleep })).resolves.toEqual(
      TOKENS,
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it("gives up after the retry budget on persistent transient failures, surfacing a transient error", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(503, { error: "unavailable" }));
    vi.stubGlobal("fetch", fetchMock);
    const sleep = vi.fn().mockResolvedValue(undefined);

    const error = await refreshTokenWithBackendWithRetry("https://srv", "rt", {
      retries: 3,
      sleep,
    }).catch((e) => e);

    expect(error).toBeInstanceOf(McpTokenRefreshError);
    expect(error.isInvalidGrant).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it("does NOT retry a genuine invalid_grant — fails fast so the caller can clear the dead token", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(backendRefreshError("BadRequest", { error: "invalid_grant" }));
    vi.stubGlobal("fetch", fetchMock);
    const sleep = vi.fn().mockResolvedValue(undefined);

    const error = await refreshTokenWithBackendWithRetry("https://srv", "rt", { sleep }).catch(
      (e) => e,
    );

    expect(isInvalidRefreshTokenError(error)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});

describe("authorizeWithBackend — concurrent de-duplication (#982)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("opens only ONE browser tab when the same server is authorized concurrently", async () => {
    const openExternal = vi.mocked(shell.openExternal).mockResolvedValue(undefined);
    openExternal.mockClear();
    // getAuthUrlFromBackend does a fetch → return an auth URL.
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse(200, { authorizationUrl: "https://auth.test/go" })),
    );
    // waitForTokens resolves immediately when the store already yields a token.
    const tokenStorage = {
      getTokensAsync: vi.fn().mockResolvedValue(TOKENS),
    } as unknown as import("../storage/mcp-oauth-token-storage").McpOAuthTokenStorage;

    // Fire two authorizations for the SAME serverId at once.
    const [a, b] = await Promise.all([
      authorizeWithBackend(tokenStorage, "https://srv", "srv-1"),
      authorizeWithBackend(tokenStorage, "https://srv", "srv-1"),
    ]);

    expect(a).toEqual(TOKENS);
    expect(b).toEqual(TOKENS);
    // The dedup means only one browser tab / one backend auth-URL fetch happened.
    expect(openExternal).toHaveBeenCalledTimes(1);
  });

  it("allows a fresh authorization after the previous one settles", async () => {
    const openExternal = vi.mocked(shell.openExternal).mockResolvedValue(undefined);
    openExternal.mockClear();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonResponse(200, { authorizationUrl: "https://auth.test/go" })),
    );
    const tokenStorage = {
      getTokensAsync: vi.fn().mockResolvedValue(TOKENS),
    } as unknown as import("../storage/mcp-oauth-token-storage").McpOAuthTokenStorage;

    await authorizeWithBackend(tokenStorage, "https://srv", "srv-1");
    await authorizeWithBackend(tokenStorage, "https://srv", "srv-1");

    // Sequential (not concurrent) calls each open their own tab — the entry is
    // cleared once settled, so a later re-auth is not swallowed.
    expect(openExternal).toHaveBeenCalledTimes(2);
  });
});
