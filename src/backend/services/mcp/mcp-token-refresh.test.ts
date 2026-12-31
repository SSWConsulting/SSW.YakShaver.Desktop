import type { OAuthTokens } from "@ai-sdk/mcp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredOAuthTokens } from "../storage/mcp-oauth-token-storage";

const mocks = vi.hoisted(() => ({
  storage: {
    getTokensAsync: vi.fn(),
    isTokenExpired: vi.fn(),
    saveTokensAsync: vi.fn(),
    clearTokensAsync: vi.fn(),
  },
  refresh: vi.fn(),
}));

vi.mock("electron", () => ({ shell: { openExternal: vi.fn() } }));
vi.mock("../../config/env", () => ({ config: { portalApiUrl: () => "https://api.test/api" } }));
vi.mock("../../utils/error-utils", () => ({ formatAndReportError: vi.fn() }));
vi.mock("../storage/mcp-oauth-token-storage", () => ({
  McpOAuthTokenStorage: { getInstance: () => mocks.storage },
}));
vi.mock("./mcp-oauth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./mcp-oauth")>()),
  refreshTokenWithBackendWithRetry: mocks.refresh,
}));

import { McpTokenRefreshError } from "./mcp-oauth";
import { createOAuthFetch, getValidTokensAsync } from "./mcp-token-refresh";

const SERVER = { id: "github", name: "GitHub", url: "https://mcp.example/" };
const OLD: StoredOAuthTokens = { access_token: "old", refresh_token: "r1", token_type: "bearer" };
const FRESH: OAuthTokens = { access_token: "new", refresh_token: "r2", token_type: "bearer" };

let stored: StoredOAuthTokens | undefined;
let expired: boolean;

beforeEach(() => {
  vi.resetAllMocks();
  stored = OLD;
  expired = true;
  mocks.storage.getTokensAsync.mockImplementation(async () => stored);
  mocks.storage.isTokenExpired.mockImplementation(
    (tokens: StoredOAuthTokens) => expired && tokens.access_token === "old",
  );
  mocks.storage.saveTokensAsync.mockImplementation(async (_id: string, tokens: OAuthTokens) => {
    stored = tokens;
  });
  mocks.storage.clearTokensAsync.mockImplementation(async () => {
    stored = undefined;
  });
  mocks.refresh.mockResolvedValue(FRESH);
});

describe("getValidTokensAsync", () => {
  it("shares one refresh between concurrent callers, so a one-time refresh token is used once", async () => {
    const results = await Promise.all([getValidTokensAsync(SERVER), getValidTokensAsync(SERVER)]);

    expect(mocks.refresh).toHaveBeenCalledTimes(1);
    expect(results.map((tokens) => tokens?.access_token)).toEqual(["new", "new"]);
    expect(stored).toMatchObject(FRESH);
  });

  it("does not refresh with a token that another caller has already replaced", async () => {
    stored = FRESH;
    mocks.storage.getTokensAsync.mockResolvedValueOnce(OLD);

    await expect(getValidTokensAsync(SERVER)).resolves.toMatchObject(FRESH);
    expect(mocks.refresh).not.toHaveBeenCalled();
  });

  it("refreshes a token that the server rejected although it is not known to be expired", async () => {
    expired = false;

    await expect(getValidTokensAsync(SERVER, "old")).resolves.toMatchObject(FRESH);
  });

  it("keeps the refresh token when the provider does not send a new one", async () => {
    mocks.refresh.mockResolvedValue({ access_token: "new", token_type: "bearer" });

    await getValidTokensAsync(SERVER);

    expect(stored).toMatchObject({ access_token: "new", refresh_token: "r1" });
  });

  it("keeps the stored tokens when the refresh fails for a transient reason (#836)", async () => {
    mocks.refresh.mockRejectedValue(new McpTokenRefreshError("503", { isInvalidGrant: false }));

    await expect(getValidTokensAsync(SERVER)).rejects.toBeInstanceOf(McpTokenRefreshError);
    expect(stored).toBe(OLD);
  });

  it("clears the stored tokens when the refresh token is rejected", async () => {
    mocks.refresh.mockRejectedValue(new McpTokenRefreshError("dead", { isInvalidGrant: true }));

    await expect(getValidTokensAsync(SERVER)).resolves.toBeUndefined();
    expect(stored).toBeUndefined();
  });

  it.each([
    ["succeeds", () => Promise.resolve(FRESH)],
    ["is rejected", () => Promise.reject(new McpTokenRefreshError("x", { isInvalidGrant: true }))],
  ])("keeps a sign-in completed during a refresh that %s", async (_outcome, finish) => {
    const signedIn = { ...FRESH, access_token: "signed-in" };
    mocks.refresh.mockImplementation(() => {
      stored = signedIn;
      return finish();
    });

    await expect(getValidTokensAsync(SERVER)).resolves.toBe(signedIn);
    expect(stored).toBe(signedIn);
  });

  it("does not bring back tokens that were cleared during the refresh", async () => {
    mocks.refresh.mockImplementation(async () => {
      stored = undefined;
      return FRESH;
    });

    await expect(getValidTokensAsync(SERVER)).resolves.toBeUndefined();
    expect(stored).toBeUndefined();
  });
});

describe("createOAuthFetch", () => {
  const send = vi.fn<typeof fetch>();
  const sentTokens = () =>
    send.mock.calls.map(([, init]) => new Headers(init?.headers).get("authorization"));

  beforeEach(() => {
    expired = false;
    vi.stubGlobal("fetch", send);
    return () => vi.unstubAllGlobals();
  });

  it("uses the stored token of the moment, not the one the client was created with", async () => {
    send.mockImplementation(async () => new Response("ok"));
    const oauthFetch = createOAuthFetch(SERVER);

    await oauthFetch(SERVER.url, { headers: { "x-custom": "1" } });
    stored = FRESH;
    await oauthFetch(SERVER.url);

    expect(sentTokens()).toEqual(["Bearer old", "Bearer new"]);
    expect(new Headers(send.mock.calls[0][1]?.headers).get("x-custom")).toBe("1");
  });

  it("refreshes after a 401 and sends the same request again", async () => {
    send.mockResolvedValueOnce(new Response("", { status: 401 }));
    send.mockResolvedValueOnce(new Response("ok"));

    const response = await createOAuthFetch(SERVER)(SERVER.url, { method: "POST", body: "{}" });

    expect(response.status).toBe(200);
    expect(sentTokens()).toEqual(["Bearer old", "Bearer new"]);
    expect(send.mock.calls[1][1]).toMatchObject({ method: "POST", body: "{}" });
  });

  it("returns the 401 when the refreshed token is rejected too", async () => {
    send.mockImplementation(async () => new Response("", { status: 401 }));

    const response = await createOAuthFetch(SERVER)(SERVER.url);

    expect(response.status).toBe(401);
    expect(send).toHaveBeenCalledTimes(2);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it("returns the 401 without a second request when there is no refresh token", async () => {
    stored = { access_token: "old", token_type: "bearer" };
    send.mockImplementation(async () => new Response("", { status: 401 }));

    const response = await createOAuthFetch(SERVER)(SERVER.url);

    expect(response.status).toBe(401);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("sends the request once more when the connection was never opened", async () => {
    vi.useFakeTimers();
    const timeout = Object.assign(new Error("Connect Timeout Error"), {
      code: "UND_ERR_CONNECT_TIMEOUT",
    });
    send.mockRejectedValueOnce(new TypeError("fetch failed", { cause: timeout }));
    send.mockResolvedValueOnce(new Response("ok"));

    const sending = createOAuthFetch(SERVER)(SERVER.url, { method: "POST", body: "{}" });
    await vi.runAllTimersAsync();
    vi.useRealTimers();

    expect((await sending).status).toBe(200);
    expect(send.mock.calls[1][1]).toMatchObject({ method: "POST", body: "{}" });
  });

  it("names the server when it cannot be reached a second time either", async () => {
    vi.useFakeTimers();
    const refused = Object.assign(new Error("connect ECONNREFUSED"), { syscall: "connect" });
    send.mockRejectedValue(new TypeError("fetch failed", { cause: refused }));

    const sending = expect(createOAuthFetch(SERVER)(SERVER.url)).rejects.toThrow(
      "Could not connect to mcp.example",
    );
    await vi.runAllTimersAsync();
    vi.useRealTimers();

    await sending;
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("does not repeat a request that the server may have processed", async () => {
    const reset = Object.assign(new Error("read ECONNRESET"), {
      code: "ECONNRESET",
      syscall: "read",
    });
    send.mockRejectedValue(new TypeError("fetch failed", { cause: reset }));

    await expect(createOAuthFetch(SERVER)(SERVER.url)).rejects.toThrow("fetch failed");
    expect(send).toHaveBeenCalledTimes(1);
  });
});
