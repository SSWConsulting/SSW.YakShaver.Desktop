import { experimental_createMCPClient, type experimental_MCPClient } from "@ai-sdk/mcp";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { retryOnce } from "../../utils/async-utils";
import { fetchWithConnectRetry, isConnectError } from "../../utils/connect-retry";
import { formatAndReportError } from "../../utils/error-utils";
import { authorizeWithBackend, inferMcpOAuthProvider, resolveMcpOAuthTimeoutMs } from "./mcp-oauth";
import { createOAuthFetch, getValidTokensAsync } from "./mcp-token-refresh";
import { expandHomePath, sanitizeSegment } from "./mcp-utils";
import type { MCPServerConfig } from "./types";
import "dotenv/config";
import type { ToolSet } from "ai";
import { McpOAuthTokenStorage } from "../storage/mcp-oauth-token-storage";

const CONNECT_RETRY_DELAY_MS = 500;

export interface CreateClientOptions {
  inMemoryClientTransport?: InMemoryTransport;
}

function hasConfiguredAuthorizationHeader(headers: Record<string, string> | undefined): boolean {
  return Object.entries(headers ?? {}).some(
    ([name, value]) => name.toLowerCase() === "authorization" && value.trim().length > 0,
  );
}

export class MCPServerClient {
  public mcpClientName: string;
  public mcpClientId: string;
  public readonly builtin: boolean;

  private mcpClient: experimental_MCPClient;
  private cachedPrefixedToolNames: string[] | null = null;

  private constructor(id: string, name: string, client: experimental_MCPClient, builtin: boolean) {
    this.mcpClientId = id;
    this.mcpClientName = name;
    this.mcpClient = client;
    this.builtin = builtin;
  }

  public static async createClientAsync(
    mcpConfig: MCPServerConfig,
    options: CreateClientOptions = {},
  ): Promise<MCPServerClient> {
    // create streamableHttp transport MCP client
    if (mcpConfig.transport === "streamableHttp") {
      const serverUrl = expandHomePath(mcpConfig.url);

      // Don't use OAuth for built-in MCP server
      if (mcpConfig.builtin) {
        const client = await experimental_createMCPClient({
          transport: {
            type: "http",
            url: serverUrl,
            headers: mcpConfig.headers,
          },
        });
        return new MCPServerClient(mcpConfig.id, mcpConfig.name, client, true);
      }

      const serverId = mcpConfig.id;
      const tokenStorage = McpOAuthTokenStorage.getInstance();

      const oauthServer = { id: serverId, name: mcpConfig.name, url: serverUrl };

      let tokens = await getValidTokensAsync(oauthServer);
      console.log(
        `[MCPServerClient] Tokens for ${mcpConfig.name}:`,
        tokens ? "Present" : "Missing",
      );

      // If no valid tokens, trigger backend OAuth flow
      if (!tokens?.access_token) {
        try {
          const configuredAuthTimeoutMs = Number(process.env.MCP_AUTH_TIMEOUT_MS);
          const provider = inferMcpOAuthProvider(serverUrl);
          const authTimeoutMs = resolveMcpOAuthTimeoutMs(provider, configuredAuthTimeoutMs);
          console.log(
            `[MCPServerClient] Initiating backend OAuth for ${mcpConfig.name} at ${serverUrl} (Timeout: ${authTimeoutMs}ms)`,
          );

          // This call will delegate discovery and DCR to the backend
          await authorizeWithBackend(tokenStorage, serverUrl, serverId, {
            ...(provider ? { provider } : {}),
            timeoutMs: authTimeoutMs,
          });

          // After OAuth, get tokens
          tokens = await tokenStorage.getTokensAsync(serverId);
          if (!tokens) {
            console.warn(
              `[MCPServerClient]: OAuth flow for ${mcpConfig.name} (id: ${serverId}) completed but no tokens were retrieved from storage.`,
            );
          }
        } catch (authError) {
          console.error(
            `[MCPServerClient]: OAuth flow failed for ${mcpConfig.name}. Error:`,
            authError,
          );
          const provider = inferMcpOAuthProvider(serverUrl);
          if (provider && !hasConfiguredAuthorizationHeader(mcpConfig.headers)) {
            formatAndReportError(authError, "mcp_oauth_authorization", {
              serverId,
              provider,
            });
            throw authError;
          }
          console.warn(
            `[MCPServerClient]: OAuth is unavailable for ${mcpConfig.name}; trying its configured transport headers instead.`,
          );
        }
      }

      const useOAuth = Boolean(tokens?.access_token);
      console.log(
        `[MCPServerClient] Using ${useOAuth ? "Bearer token" : "default headers"} for ${mcpConfig.name}`,
      );

      // A second attempt, so that one network blip does not fail the connection.
      const client = await retryOnce(
        () =>
          experimental_createMCPClient({
            transport: {
              type: "http",
              url: serverUrl,
              headers: { ...mcpConfig.headers },
              fetch: useOAuth ? createOAuthFetch(oauthServer) : fetchWithConnectRetry,
            },
          }),
        CONNECT_RETRY_DELAY_MS,
        // The fetch has already tried twice to open the connection.
        (error) => !MCPServerClient.isAuthError(error) && !isConnectError(error),
      );
      return new MCPServerClient(mcpConfig.id, mcpConfig.name, client, false);
    }

    // create stdio transport MCP client
    if (mcpConfig.transport === "stdio") {
      if (!mcpConfig.command?.trim()) {
        throw new Error(
          "Unsupported transport configuration: 'command' is required for stdio transports",
        );
      }
      const command = sanitizeSegment(mcpConfig.command);
      const args = mcpConfig.args
        ?.map((arg) => sanitizeSegment(arg))
        .filter((arg) => arg.length > 0);
      const cwd = mcpConfig.cwd ? expandHomePath(mcpConfig.cwd) : undefined;
      const mcpClient = await experimental_createMCPClient({
        transport: new StdioClientTransport({
          command,
          args,
          env: mcpConfig.env,
          stderr: mcpConfig.stderr,
          cwd,
        }),
      });
      return new MCPServerClient(
        mcpConfig.id,
        mcpConfig.name,
        mcpClient,
        mcpConfig.builtin === true,
      );
    }

    // create inMemory transport MCP client
    if (mcpConfig.transport === "inMemory") {
      const clientTransport = options.inMemoryClientTransport;
      if (!clientTransport) {
        throw new Error(
          `Missing in-memory transport for MCP server '${mcpConfig.name}'. Ensure it is registered before use.`,
        );
      }
      const client = await experimental_createMCPClient({
        transport: clientTransport,
      });
      return new MCPServerClient(mcpConfig.id, mcpConfig.name, client, mcpConfig.builtin === true);
    }

    throw new Error(`Unsupported transport type: ${mcpConfig}`);
  }

  public async listToolsAsync(): Promise<ToolSet> {
    const ToolList: ToolSet = (await this.mcpClient.tools()) as ToolSet;
    return ToolList;
  }

  public async listToolsWithServerPrefixAsync(): Promise<ToolSet> {
    const rawTools = await this.listToolsAsync();
    const prefixedTools: ToolSet = {};

    // rename the key with server name prefix
    for (const [toolName, data] of Object.entries(rawTools)) {
      const sanitizedServerName = this.mcpClientName.replace(/\s+/g, "_");
      const prefixedName = `${sanitizedServerName}__${toolName}`;
      prefixedTools[prefixedName] = data;
    }
    return prefixedTools;
  }

  /**
   * Returns cached prefixed tool names. Fetches once, then reuses.
   * Used by getWhitelistWithServerPrefixAsync to avoid repeated RPC calls for built-in clients.
   */
  public async getPrefixedToolNamesAsync(): Promise<string[]> {
    if (!this.cachedPrefixedToolNames) {
      const tools = await this.listToolsWithServerPrefixAsync();
      this.cachedPrefixedToolNames = Object.keys(tools);
    }
    return this.cachedPrefixedToolNames;
  }

  public async toolCountAsync(): Promise<number> {
    try {
      const tools = await this.listToolsAsync();
      if (Array.isArray(tools)) {
        return tools.length;
      } else {
        return Object.keys(tools).length;
      }
    } catch (error) {
      const errorMsg = formatAndReportError(error, "mcp_tool_count");
      // Preserve the original error as `cause` so callers (e.g. isAuthError) can
      // still inspect its structured `status` (401), not just the wrapped text (#982).
      throw new Error(
        `Failed to get tool count from MCP server: ${this.mcpClientName}. Error: ${errorMsg}`,
        { cause: error },
      );
    }
  }

  public async healthCheckAsync(): Promise<{ healthy: boolean; toolCount: number }> {
    try {
      const toolCount = await this.toolCountAsync();
      return { healthy: true, toolCount: toolCount };
    } catch {
      return { healthy: false, toolCount: 0 };
    }
  }

  /**
   * Positively identifies an OAuth/authorization failure (HTTP 401 / Unauthorized).
   * Deliberately narrow: only a 401 counts. Network / SSL / 5xx / unknown shapes
   * return false so the caller treats them as plain "unhealthy", not "auth-failed"
   * (re-authorizing cannot fix those). Mirrors the conservative stance in #836.
   */
  public static isAuthError(err: unknown): boolean {
    if (!err) return false;
    const status =
      typeof err === "object" && err !== null && "status" in err
        ? (err as { status?: unknown }).status
        : undefined;
    if (status === 401) return true;
    const message = err instanceof Error ? err.message : typeof err === "string" ? err : "";
    if (/\b401\b/.test(message) || /unauthorized/i.test(message)) return true;
    // Errors wrapped with `{ cause }` (e.g. toolCountAsync) keep the original
    // 401's structured `status` on the cause — unwrap one level to find it (#982).
    const cause =
      err instanceof Error && err.cause !== undefined && err.cause !== err ? err.cause : undefined;
    return cause !== undefined ? MCPServerClient.isAuthError(cause) : false;
  }

  /**
   * Like healthCheckAsync but classifies the failure. `authFailed` is true only
   * when the underlying tool-list call failed with a positively-identified 401.
   */
  public async probeHealthAsync(): Promise<{
    healthy: boolean;
    toolCount: number;
    authFailed: boolean;
    error?: string;
  }> {
    try {
      const toolCount = await this.toolCountAsync();
      return { healthy: true, toolCount, authFailed: false };
    } catch (err) {
      return {
        healthy: false,
        toolCount: 0,
        authFailed: MCPServerClient.isAuthError(err),
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async disconnectAsync(): Promise<void> {
    await this.mcpClient.close();
  }
}
