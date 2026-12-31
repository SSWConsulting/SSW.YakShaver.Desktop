import type { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createFrontDoorServer } from "../shared/cli-bridge/front-door-server";
import {
  type BridgeToolSummary,
  CLI_BRIDGE_PORT_ENV,
  CLI_BRIDGE_SERVER_FILTER_ENV,
  CLI_BRIDGE_TOKEN_ENV,
  type ToolCallResult,
} from "../shared/cli-bridge/protocol";
import { BridgeClient, BridgeUnavailableError } from "./bridge-client";

/**
 * The `yakshaver` MCP front-door over stdio, for MCP clients the user configures.
 *
 * It owns NO tools itself: `tools/list` and `tools/call` are proxied to the running desktop app over
 * the localhost CLI bridge (`GET /tools`, `POST /tools/call`), which applies the app's approval
 * policy. The bridge token and port come from the same token file the rest of the CLI uses.
 *
 * The Claude Code orchestrator does not use this. It connects to the app over HTTP, see
 * `CliBridgeServer.openFrontDoor`.
 */

export interface McpServeOptions {
  dev?: boolean;
}

/** Build the MCP `Server`, whose list/call handlers proxy to the bridge. */
function createMcpServer(options: McpServeOptions): Server {
  const client = buildClient(options.dev);
  // Forwarded with every request, so the app restricts both the toolset and the tool execution.
  const serverFilter = readServerFilterFromEnv();

  return createFrontDoorServer({
    listTools: () => listToolsViaBridge(client, serverFilter),
    callTool: (name, args) => callToolViaBridge(client, name, args, serverFilter),
  });
}

/**
 * Proxy `tools/list` to `GET /tools`, the tool list of the running app.
 *
 * If the app/bridge becomes UNREACHABLE after the front-door is up (the user
 * quits/restarts the app, a socket drops mid-shave — surfaced as a
 * {@link BridgeUnavailableError}), discovery must not abort the whole session
 * with a JSON-RPC protocol error: it collapses to an empty toolset, mirroring
 * the bridge router's own never-throw-on-empty contract server-side
 * (`McpToolBridge.collectToolsOrEmpty`).
 *
 * A NON-availability failure (e.g. an authenticated-boundary 401 from a stale
 * token, or a malformed response) is a persistent misconfiguration, not a
 * transient dropout — silently returning `[]` would hide it forever, so we let
 * it propagate.
 */
export async function listToolsViaBridge(
  client: Pick<BridgeClient, "get">,
  serverFilter?: string[],
): Promise<BridgeToolSummary[]> {
  try {
    return await client.get<BridgeToolSummary[]>(`/tools${serverFilterQuery(serverFilter)}`);
  } catch (err) {
    if (err instanceof BridgeUnavailableError) {
      return [];
    }
    throw err;
  }
}

/**
 * Proxy `tools/call` to `POST /tools/call`. A transport failure (app quit/restart, socket drop,
 * non-JSON body) becomes a failed result, never a thrown JSON-RPC error, which would abort the run.
 * `toMcpToolResult` then shows every failure to the model, so it can self-correct.
 */
export async function callToolViaBridge(
  client: Pick<BridgeClient, "post">,
  name: string,
  args: Record<string, unknown> | undefined,
  serverFilter?: string[],
): Promise<ToolCallResult> {
  try {
    return await client.post<ToolCallResult>("/tools/call", {
      name,
      arguments: args ?? {},
      ...(serverFilter && serverFilter.length > 0 ? { serverFilter } : {}),
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Start the front-door over stdio. Resolves when the transport closes. */
export async function runMcpServe(options: McpServeOptions = {}): Promise<void> {
  let server: Server;
  try {
    server = createMcpServer(options);
  } catch (err) {
    // A misconfigured/absent bridge must produce a CLEAR error, not a silent hang.
    fail(err);
    return;
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
  // The process now lives until stdin closes; the SDK manages the lifecycle.
}

/** Construct a BridgeClient, honouring env overrides. */
function buildClient(dev?: boolean): BridgeClient {
  const port = process.env[CLI_BRIDGE_PORT_ENV];
  const token = process.env[CLI_BRIDGE_TOKEN_ENV];
  if (port && token) {
    const parsedPort = Number(port);
    if (Number.isFinite(parsedPort) && parsedPort > 0) {
      return new BridgeClient({
        dev,
        tokenLoader: async () => ({
          port: parsedPort,
          token,
          startedAt: new Date().toISOString(),
        }),
      });
    }
  }
  return new BridgeClient({ dev });
}

/** Read the comma-separated server filter from the environment as a trimmed list (or undefined). */
function readServerFilterFromEnv(): string[] | undefined {
  const raw = process.env[CLI_BRIDGE_SERVER_FILTER_ENV];
  if (!raw) return undefined;
  const ids = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  return ids.length > 0 ? ids : undefined;
}

/** Encode a server filter as a `?serverFilter=a,b` query suffix, or "" when there is none. */
function serverFilterQuery(serverFilter?: string[]): string {
  if (!serverFilter || serverFilter.length === 0) return "";
  return `?serverFilter=${encodeURIComponent(serverFilter.join(","))}`;
}

/** Print a clear, actionable error to stderr and set a non-zero exit code. */
function fail(err: unknown): void {
  const message =
    err instanceof BridgeUnavailableError
      ? err.message
      : `Failed to start the yakshaver MCP front-door: ${err instanceof Error ? err.message : String(err)}`;
  console.error(message);
  process.exitCode = 1;
}
