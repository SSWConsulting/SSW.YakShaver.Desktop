import { beforeEach, describe, expect, it, vi } from "vitest";

// This is the headline reproduction for #836: when an MCP token refresh fails
// *transiently* (network blip / backend 5xx), the stored refresh token must be
// PRESERVED so the connection recovers automatically. Only a backend-rejected
// (invalid_grant) refresh token should be cleared and force a manual reconnect.

const mocks = vi.hoisted(() => ({
  mockStorage: {
    getTokensAsync: vi.fn(),
    isTokenExpired: vi.fn(),
    saveTokensAsync: vi.fn(),
    clearTokensAsync: vi.fn(),
  },
  refreshWithRetry: vi.fn(),
  authorize: vi.fn(),
  createMcpClient: vi.fn(),
}));

vi.mock("electron", () => ({ shell: { openExternal: vi.fn() } }));
vi.mock("../../config/env", () => ({
  config: {
    portalApiUrl: () => "https://api.test/api",
    isDev: () => true,
    azure: () => undefined,
  },
}));
vi.mock("@ai-sdk/mcp", () => ({
  experimental_createMCPClient: mocks.createMcpClient,
}));
vi.mock("@modelcontextprotocol/sdk/client/stdio.js", () => ({ StdioClientTransport: vi.fn() }));
vi.mock("../storage/mcp-oauth-token-storage", () => ({
  McpOAuthTokenStorage: {
    TOKENS_UPDATED_EVENT: "tokens-updated",
    getInstance: () => mocks.mockStorage,
  },
}));
// Keep the real error class + classifier; only stub the network-touching functions.
vi.mock("./mcp-oauth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./mcp-oauth")>();
  return {
    ...actual,
    refreshTokenWithBackendWithRetry: mocks.refreshWithRetry,
    authorizeWithBackend: mocks.authorize,
  };
});

import { McpTokenRefreshError } from "./mcp-oauth";
import { MCPServerClient } from "./mcp-server-client";
import type { MCPServerConfig } from "./types";

const SERVER_CONFIG: MCPServerConfig = {
  id: "github",
  name: "GitHub",
  transport: "streamableHttp",
  url: "https://mcp.github.example/",
  enabled: true,
};

const EXPIRED_TOKENS = {
  access_token: "old-access",
  refresh_token: "valid-refresh",
  expires_in: 3600,
  storedAt: 1,
};

beforeEach(() => {
  vi.clearAllMocks();
  delete process.env.MCP_AUTH_TIMEOUT_MS;
  mocks.mockStorage.getTokensAsync.mockResolvedValue(EXPIRED_TOKENS);
  mocks.mockStorage.isTokenExpired.mockReturnValue(true);
  mocks.createMcpClient.mockResolvedValue({});
});

describe("MCPServerClient.createClientAsync — token refresh failure handling (#836)", () => {
  it("PRESERVES the refresh token on a transient refresh failure (no unexpected sign-out)", async () => {
    mocks.refreshWithRetry.mockRejectedValue(
      new McpTokenRefreshError("backend 503", { status: 503, isInvalidGrant: false }),
    );

    await expect(MCPServerClient.createClientAsync(SERVER_CONFIG)).rejects.toBeInstanceOf(
      McpTokenRefreshError,
    );

    // The bug was that ANY refresh failure cleared the token. After the fix a transient
    // failure must leave the stored credential untouched so the next attempt recovers.
    expect(mocks.mockStorage.clearTokensAsync).not.toHaveBeenCalled();
    expect(mocks.authorize).not.toHaveBeenCalled();
    expect(mocks.createMcpClient).not.toHaveBeenCalled();
  });

  it("CLEARS the refresh token only when the backend rejects it as invalid_grant", async () => {
    mocks.refreshWithRetry.mockRejectedValue(
      new McpTokenRefreshError("invalid_grant", { status: 400, isInvalidGrant: true }),
    );
    // After a genuine rejection the flow falls through to interactive re-auth; stub it as a
    // no-op that yields no tokens so the client builds with unauthenticated headers.
    mocks.authorize.mockResolvedValue(undefined);
    mocks.mockStorage.clearTokensAsync.mockImplementationOnce(async () => {
      mocks.mockStorage.getTokensAsync.mockResolvedValue(undefined);
    });

    await MCPServerClient.createClientAsync(SERVER_CONFIG);

    expect(mocks.mockStorage.clearTokensAsync).toHaveBeenCalledWith("github");
  });

  it("refreshes and proceeds normally when the refresh succeeds", async () => {
    const fresh = {
      access_token: "fresh-access",
      refresh_token: "fresh-refresh",
      expires_in: 3600,
    };
    mocks.refreshWithRetry.mockResolvedValue(fresh);
    mocks.mockStorage.saveTokensAsync.mockImplementationOnce(async () => {
      mocks.mockStorage.getTokensAsync.mockResolvedValue({ ...fresh, storedAt: 2 });
    });

    await MCPServerClient.createClientAsync(SERVER_CONFIG);

    expect(mocks.mockStorage.saveTokensAsync).toHaveBeenCalledWith("github", fresh);
    expect(mocks.mockStorage.clearTokensAsync).not.toHaveBeenCalled();
    expect(mocks.createMcpClient).toHaveBeenCalled();
  });
});

describe("MCPServerClient.createClientAsync — connecting", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.mockStorage.isTokenExpired.mockReturnValue(false);
    return () => vi.useRealTimers();
  });

  it("gives an OAuth connection a fetch that reads the token for each request", async () => {
    await MCPServerClient.createClientAsync(SERVER_CONFIG);

    const { transport } = mocks.createMcpClient.mock.calls[0][0];
    expect(transport.fetch).toBeTypeOf("function");
    expect(transport.headers).not.toHaveProperty("Authorization");
  });

  it("tries once more when the connection fails", async () => {
    mocks.createMcpClient.mockRejectedValueOnce(new TypeError("fetch failed"));

    const created = MCPServerClient.createClientAsync(SERVER_CONFIG);
    await vi.runAllTimersAsync();

    await expect(created).resolves.toBeInstanceOf(MCPServerClient);
    expect(mocks.createMcpClient).toHaveBeenCalledTimes(2);
  });

  it("does not try again when the server rejects the credentials", async () => {
    mocks.createMcpClient.mockRejectedValue(new Error("HTTP 401 Unauthorized"));

    await expect(MCPServerClient.createClientAsync(SERVER_CONFIG)).rejects.toThrow("401");
    expect(mocks.createMcpClient).toHaveBeenCalledTimes(1);
  });
});

describe("MCPServerClient.createClientAsync — recoverable OAuth (#771)", () => {
  it("uses the backend's five-minute OAuth result lifetime by default", async () => {
    const knownOAuthServer = {
      ...SERVER_CONFIG,
      url: "https://api.githubcopilot.com/mcp/",
    } satisfies MCPServerConfig;
    mocks.mockStorage.getTokensAsync
      .mockResolvedValueOnce(undefined)
      .mockResolvedValue({ ...EXPIRED_TOKENS, access_token: "fresh-access" });
    mocks.authorize.mockResolvedValue(undefined);

    await MCPServerClient.createClientAsync(knownOAuthServer);

    expect(mocks.authorize).toHaveBeenCalledWith(
      mocks.mockStorage,
      knownOAuthServer.url,
      knownOAuthServer.id,
      { provider: "github", timeoutMs: 5 * 60 * 1000 },
    );
  });

  it("surfaces an OAuth recovery error instead of trying an unauthenticated connection", async () => {
    const knownOAuthServer = {
      ...SERVER_CONFIG,
      url: "https://api.githubcopilot.com/mcp/",
    } satisfies MCPServerConfig;
    mocks.mockStorage.getTokensAsync.mockResolvedValue(undefined);
    mocks.authorize.mockRejectedValue(
      new Error("MCP OAuth session expired or was already used. Reconnect the MCP server."),
    );

    await expect(MCPServerClient.createClientAsync(knownOAuthServer)).rejects.toThrow(
      "Reconnect the MCP server",
    );

    expect(mocks.createMcpClient).not.toHaveBeenCalled();
  });

  it("falls back to an explicit Authorization header for a known OAuth server", async () => {
    const headerAuthenticatedServer = {
      ...SERVER_CONFIG,
      url: "https://api.githubcopilot.com/mcp/",
      headers: { authorization: "Bearer configured-token" },
    } satisfies MCPServerConfig;
    mocks.mockStorage.getTokensAsync.mockResolvedValue(undefined);
    mocks.authorize.mockRejectedValue(new Error("OAuth backend is unavailable"));

    await expect(
      MCPServerClient.createClientAsync(headerAuthenticatedServer),
    ).resolves.toBeDefined();

    expect(mocks.createMcpClient).toHaveBeenCalledWith({
      transport: {
        type: "http",
        url: headerAuthenticatedServer.url,
        headers: headerAuthenticatedServer.headers,
        fetch: expect.any(Function),
      },
    });
  });

  it("falls back to explicit headers when a custom HTTP server does not support OAuth", async () => {
    const headerAuthenticatedServer = {
      ...SERVER_CONFIG,
      id: "context7",
      name: "Context7",
      url: "https://mcp.context7.com/mcp",
      headers: { CONTEXT7_API_KEY: "configured-api-key" },
    } satisfies MCPServerConfig;
    mocks.mockStorage.getTokensAsync.mockResolvedValue(undefined);
    mocks.authorize.mockRejectedValue(new Error("OAuth discovery is not supported"));

    await expect(
      MCPServerClient.createClientAsync(headerAuthenticatedServer),
    ).resolves.toBeDefined();

    expect(mocks.createMcpClient).toHaveBeenCalledWith({
      transport: {
        type: "http",
        url: headerAuthenticatedServer.url,
        headers: headerAuthenticatedServer.headers,
        fetch: expect.any(Function),
      },
    });
  });

  it("falls back to an unauthenticated connection for a public HTTP server", async () => {
    const publicServer = {
      ...SERVER_CONFIG,
      id: "public-server",
      name: "Public Server",
      url: "https://public-mcp.example/mcp",
    } satisfies MCPServerConfig;
    mocks.mockStorage.getTokensAsync.mockResolvedValue(undefined);
    mocks.authorize.mockRejectedValue(new Error("OAuth discovery is not supported"));

    await expect(MCPServerClient.createClientAsync(publicServer)).resolves.toBeDefined();

    expect(mocks.createMcpClient).toHaveBeenCalledWith({
      transport: {
        type: "http",
        url: publicServer.url,
        headers: {},
        fetch: expect.any(Function),
      },
    });
  });

  it("falls back to the default timeout when MCP_AUTH_TIMEOUT_MS is invalid", async () => {
    const knownOAuthServer = {
      ...SERVER_CONFIG,
      url: "https://api.githubcopilot.com/mcp/",
    } satisfies MCPServerConfig;
    process.env.MCP_AUTH_TIMEOUT_MS = "not-a-number";
    mocks.mockStorage.getTokensAsync
      .mockResolvedValueOnce(undefined)
      .mockResolvedValue({ ...EXPIRED_TOKENS, access_token: "fresh-access" });
    mocks.authorize.mockResolvedValue(undefined);

    await MCPServerClient.createClientAsync(knownOAuthServer);

    expect(mocks.authorize).toHaveBeenCalledWith(
      mocks.mockStorage,
      knownOAuthServer.url,
      knownOAuthServer.id,
      { provider: "github", timeoutMs: 5 * 60 * 1000 },
    );
  });

  it("honors an explicit timeout for a legacy OAuth server", async () => {
    process.env.MCP_AUTH_TIMEOUT_MS = "180000";
    mocks.mockStorage.getTokensAsync
      .mockResolvedValueOnce(undefined)
      .mockResolvedValue({ ...EXPIRED_TOKENS, access_token: "fresh-access" });
    mocks.authorize.mockResolvedValue(undefined);

    await MCPServerClient.createClientAsync(SERVER_CONFIG);

    expect(mocks.authorize).toHaveBeenCalledWith(
      mocks.mockStorage,
      SERVER_CONFIG.url,
      SERVER_CONFIG.id,
      { timeoutMs: 180_000 },
    );
  });
});

describe("MCPServerClient.isAuthError", () => {
  it("classifies a 401 error as auth failure", () => {
    expect(MCPServerClient.isAuthError(new Error("HTTP 401 Unauthorized"))).toBe(true);
    expect(MCPServerClient.isAuthError({ status: 401 })).toBe(true);
  });
  it("does not classify network/5xx errors as auth failure", () => {
    expect(MCPServerClient.isAuthError(new Error("fetch failed"))).toBe(false);
    expect(MCPServerClient.isAuthError({ status: 503 })).toBe(false);
    expect(MCPServerClient.isAuthError(undefined)).toBe(false);
  });
  it("unwraps a wrapped error to find the original 401 status on cause", () => {
    const wrapped = new Error("Failed to get tool count from MCP server: GitHub. Error: nope", {
      cause: { status: 401 },
    });
    expect(MCPServerClient.isAuthError(wrapped)).toBe(true);
  });
  it("does not classify a wrapped non-401 cause as auth failure", () => {
    const wrapped = new Error("Failed to get tool count", { cause: { status: 503 } });
    expect(MCPServerClient.isAuthError(wrapped)).toBe(false);
  });
});

// End-to-end proof for the screenshot scenario: a server that connected fine
// (valid, non-expired token) but returns HTTP 401 on the actual MCP call must
// be classified authFailed by the REAL chain — createClientAsync → probeHealthAsync
// → toolCountAsync (cause-wrapping) → isAuthError. Nothing here is mocked to
// short-circuit that classification; only the transport's tools() call is stubbed
// to throw the exact MCPClientError string from the screenshot.
describe("MCPServerClient.probeHealthAsync — POST-time 401 classification (#982)", () => {
  const SCREENSHOT_401 =
    "MCP HTTP Transport Error: POSTing to endpoint (HTTP 401): unauthorized: unauthorized: AuthenticateToken authentication failed";

  it("classifies a real post-connect 401 from tools() as authFailed", async () => {
    // Valid, non-expired token → createClientAsync builds the client and never
    // hits the refresh/OAuth branches (mirrors GitHub after a successful connect).
    const validTokens = {
      access_token: "live-access",
      refresh_token: "live-refresh",
      expires_in: 3600,
      storedAt: Date.now(),
    };
    mocks.mockStorage.getTokensAsync.mockResolvedValue(validTokens);
    mocks.mockStorage.isTokenExpired.mockReturnValue(false);
    // The transport builds fine, but the actual JSON-RPC call 401s.
    mocks.createMcpClient.mockResolvedValue({
      tools: vi.fn().mockRejectedValue(new Error(SCREENSHOT_401)),
    });

    const client = await MCPServerClient.createClientAsync(SERVER_CONFIG);
    const probe = await client.probeHealthAsync();

    expect(probe.healthy).toBe(false);
    expect(probe.authFailed).toBe(true);
  });
});
