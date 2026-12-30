import { randomBytes, timingSafeEqual } from "node:crypto";
import { promises as fs } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { app } from "electron";
import type { FrontDoorTools } from "../../../shared/cli-bridge/front-door-server";
import {
  CLI_BRIDGE_DEFAULT_PORT,
  CLI_BRIDGE_DISABLE_ENV,
  CLI_BRIDGE_HOST,
  CLI_BRIDGE_TOKEN_DIR,
  CLI_BRIDGE_TOKEN_FILE,
  type CliBridgeTokenFile,
} from "../../../shared/cli-bridge/protocol";
import { AppError } from "../../../shared/utils/app-error";
import { MCPServerManager } from "../mcp/mcp-server-manager";
import { McpToolBridge } from "../mcp/mcp-tool-bridge";
import { applySettingsSideEffectsAsync } from "../settings/settings-side-effects";
import { LlmStorage } from "../storage/llm-storage";
import { UserSettingsStorage } from "../storage/user-settings-storage";
import { type BridgeServices, routeRequest } from "./bridge-router";

const MAX_BODY_BYTES = 256 * 1024; // 256 KB is plenty for config payloads.
const BEARER_PREFIX = "Bearer ";
const FRONT_DOOR_PATH = "/mcp";

/** How an MCP client reaches the front-door of one orchestrator run. */
export interface FrontDoorConnection {
  url: string;
  headers: Record<string, string>;
  /** Ends the run's access. Requests made afterwards are refused. */
  close(): void;
}

/**
 * Localhost-only HTTP bridge that lets the `yakshaver` CLI read and mutate the
 * desktop app's MCP/LLM/settings configuration.
 *
 * Security model:
 *  - Binds to 127.0.0.1 ONLY (never 0.0.0.0), so it is unreachable off-box.
 *  - A random 256-bit token is generated at startup and written, alongside the
 *    chosen port, to `userData/yakshaver-tokens/cli-bridge.json` (same-user
 *    readable). Every request must present `Authorization: Bearer <token>`.
 *  - `/mcp` accepts only the token of an open orchestrator run, see `openFrontDoor`.
 *  - Secrets (api keys, header/env values) are redacted in every response.
 *  - Opt-out via the YAKSHAVER_DISABLE_CLI_BRIDGE env var.
 */
export class CliBridgeServer {
  private static instance: CliBridgeServer | null = null;

  private server: Server | null = null;
  private token: string | null = null;
  private port: number | null = null;
  /** Tools of the runs that currently have a front-door open, keyed by the run's own token. */
  private readonly frontDoors = new Map<string, FrontDoorTools>();

  private constructor(private readonly services: BridgeServices) {}

  static getInstance(services?: BridgeServices): CliBridgeServer {
    if (!CliBridgeServer.instance) {
      CliBridgeServer.instance = new CliBridgeServer(services ?? createDefaultServices());
    }
    return CliBridgeServer.instance;
  }

  /** Resolve the token file path the same way the secure storage does. */
  private static getTokenFilePath(): string {
    return join(app.getPath("userData"), CLI_BRIDGE_TOKEN_DIR, CLI_BRIDGE_TOKEN_FILE);
  }

  /**
   * Start the bridge. Idempotent and best-effort: any failure is logged but
   * never crashes app startup. Returns true if the server is now listening.
   */
  async start(): Promise<boolean> {
    if (process.env[CLI_BRIDGE_DISABLE_ENV]) {
      console.log("[CliBridge] Disabled via env; not starting.");
      return false;
    }
    if (this.server) {
      return true;
    }

    this.token = randomBytes(32).toString("hex");

    try {
      this.port = await this.listen(CLI_BRIDGE_DEFAULT_PORT);
    } catch (err) {
      console.warn(
        `[CliBridge] Default port ${CLI_BRIDGE_DEFAULT_PORT} unavailable, trying ephemeral port:`,
        err,
      );
      try {
        this.port = await this.listen(0); // OS-assigned ephemeral port.
      } catch (err2) {
        console.error("[CliBridge] Failed to bind localhost bridge:", err2);
        this.server = null;
        return false;
      }
    }

    try {
      await this.writeTokenFile();
    } catch (err) {
      console.error("[CliBridge] Failed to write token file:", err);
      await this.stop();
      return false;
    }

    console.log(`[CliBridge] Listening on http://${CLI_BRIDGE_HOST}:${this.port}`);
    return true;
  }

  private listen(port: number): Promise<number> {
    return new Promise((resolve, reject) => {
      const server = createServer((req, res) => {
        this.handleRequest(req, res).catch((err) => {
          console.error("[CliBridge] Unhandled request error:", err);
          this.sendJson(res, 500, { ok: false, error: "Internal error" });
        });
      });

      server.on("error", reject);
      // Bind to localhost ONLY. Never 0.0.0.0.
      server.listen(port, CLI_BRIDGE_HOST, () => {
        server.removeListener("error", reject);
        this.server = server;
        const address = server.address();
        const boundPort = typeof address === "object" && address ? address.port : port;
        resolve(boundPort);
      });
    });
  }

  private async writeTokenFile(): Promise<void> {
    const filePath = CliBridgeServer.getTokenFilePath();
    await fs.mkdir(dirname(filePath), { recursive: true });

    const payload: CliBridgeTokenFile = {
      port: this.port ?? CLI_BRIDGE_DEFAULT_PORT,
      token: this.token ?? "",
      startedAt: new Date().toISOString(),
      version: safeAppVersion(),
    };

    // Owner-only permissions where the platform honours them (no-op on Windows).
    await fs.writeFile(filePath, JSON.stringify(payload, null, 2), { mode: 0o600 });
  }

  /**
   * Serve `tools` as an MCP server on `/mcp` for one orchestrator run, until `close()` is called.
   *
   * The app serves MCP itself because a packaged build cannot spawn `yakshaver mcp-serve`: its
   * RunAsNode fuse is off, so the executable always starts as the app. Every run gets a token of
   * its own, which only opens its tools and none of the bridge's config routes.
   */
  openFrontDoor(tools: FrontDoorTools): FrontDoorConnection {
    if (!this.server || this.port === null) {
      throw new AppError("claude.bridgeNotRunning");
    }
    const token = randomBytes(32).toString("hex");
    this.frontDoors.set(token, tools);
    return {
      url: `http://${CLI_BRIDGE_HOST}:${this.port}${FRONT_DOOR_PATH}`,
      headers: { Authorization: `${BEARER_PREFIX}${token}` },
      close: () => {
        this.frontDoors.delete(token);
      },
    };
  }

  private async handleFrontDoorRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const tools = this.frontDoors.get(readBearerToken(req) ?? "");
    if (!tools) {
      this.sendJson(res, 401, { ok: false, error: "Unauthorized" });
      return;
    }
    // Stateless: each POST carries one exchange, so there is no stream to open or session to end.
    if (req.method !== "POST") {
      this.sendJson(res, 405, { ok: false, error: "Method not allowed" });
      return;
    }

    // Loaded on first use, because this module is imported at startup.
    const [{ StreamableHTTPServerTransport }, { createFrontDoorServer }] = await Promise.all([
      import("@modelcontextprotocol/sdk/server/streamableHttp.js"),
      import("../../../shared/cli-bridge/front-door-server"),
    ]);
    const server = createFrontDoorServer(tools);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res);
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", `http://${CLI_BRIDGE_HOST}`);
    if (url.pathname === FRONT_DOOR_PATH) {
      await this.handleFrontDoorRequest(req, res);
      return;
    }

    if (!this.isAuthorized(req)) {
      this.sendJson(res, 401, { ok: false, error: "Unauthorized" });
      return;
    }

    const path = url.pathname;
    const method = req.method ?? "GET";

    let body: unknown;
    try {
      body = await this.readJsonBody(req);
    } catch (err) {
      this.sendJson(res, 400, {
        ok: false,
        error: err instanceof Error ? err.message : "Invalid JSON body",
      });
      return;
    }

    const query = Object.fromEntries(url.searchParams.entries());
    const result = await routeRequest(this.services, { method, path, body, query });
    this.sendJson(res, result.status, result.body);
  }

  private isAuthorized(req: IncomingMessage): boolean {
    if (!this.token) return false;
    const provided = readBearerToken(req);
    return provided !== null && safeStringEquals(provided, this.token);
  }

  private readJsonBody(req: IncomingMessage): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      let settled = false;

      const settleReject = (err: Error) => {
        if (settled) return;
        settled = true;
        // Drain remaining data without buffering so the socket stays usable and
        // the handler can still write an error response (don't destroy it).
        req.removeAllListeners("data");
        req.on("data", () => {});
        reject(err);
      };

      req.on("data", (chunk: Buffer) => {
        total += chunk.length;
        if (total > MAX_BODY_BYTES) {
          settleReject(new Error("Request body too large"));
          return;
        }
        chunks.push(chunk);
      });
      req.on("end", () => {
        if (settled) return;
        settled = true;
        if (chunks.length === 0) {
          resolve(undefined);
          return;
        }
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        if (!raw) {
          resolve(undefined);
          return;
        }
        try {
          resolve(JSON.parse(raw));
        } catch {
          reject(new Error("Invalid JSON body"));
        }
      });
      req.on("error", (err) => settleReject(err instanceof Error ? err : new Error(String(err))));
    });
  }

  private sendJson(res: ServerResponse, status: number, body: unknown): void {
    const payload = JSON.stringify(body);
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(payload),
    });
    res.end(payload);
  }

  /** Stop the server and remove the token file. Safe to call multiple times. */
  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.token = null;
    this.frontDoors.clear();

    if (server) {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        // A tool call can stay open for as long as the user takes to approve it.
        server.closeAllConnections();
      });
    }

    try {
      await fs.unlink(CliBridgeServer.getTokenFilePath());
    } catch {
      // Already gone — ignore.
    }
  }

  /** Test/diagnostic helper. */
  getPort(): number | null {
    return this.port;
  }
}

function readBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization ?? "";
  return header.startsWith(BEARER_PREFIX) ? header.slice(BEARER_PREFIX.length) : null;
}

function safeStringEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function safeAppVersion(): string | undefined {
  try {
    return app.getVersion();
  } catch {
    return undefined;
  }
}

/** Wire the router to the real app singletons. */
export function createDefaultServices(): BridgeServices {
  return {
    mcp: {
      async listAvailableServers() {
        const manager = await MCPServerManager.getInstanceAsync();
        return manager.listAvailableServers();
      },
      async addServerAsync(config) {
        const manager = await MCPServerManager.getInstanceAsync();
        return manager.addServerAsync(config);
      },
      async updateServerAsync(serverId, config) {
        const manager = await MCPServerManager.getInstanceAsync();
        return manager.updateServerAsync(serverId, config);
      },
      async removeServerAsync(serverId) {
        const manager = await MCPServerManager.getInstanceAsync();
        return manager.removeServerAsync(serverId);
      },
      async getServerByIdAsync(serverId) {
        return MCPServerManager.getServerConfigByIdAsync(serverId);
      },
    },
    llm: {
      getLLMConfig: () => LlmStorage.getInstance().getLLMConfig(),
      storeLLMConfig: (config) => LlmStorage.getInstance().storeLLMConfig(config),
    },
    settings: {
      getSettingsAsync: () => UserSettingsStorage.getInstance().getSettingsAsync(),
      async updateSettingsAsync(patch) {
        await UserSettingsStorage.getInstance().updateSettingsAsync(patch);
        await applySettingsSideEffectsAsync(patch);
      },
    },
    tools: {
      async listTools(serverFilter) {
        return (await getToolBridge()).listTools(serverFilter);
      },
      async callTool(name, args, serverFilter) {
        return (await getToolBridge()).callTool(name, args, serverFilter);
      },
    },
  };
}

/** Build a {@link McpToolBridge} wired to the live singletons. */
async function getToolBridge(): Promise<McpToolBridge> {
  const manager = await MCPServerManager.getInstanceAsync();
  return new McpToolBridge(manager, {
    getSettingsAsync: () => UserSettingsStorage.getInstance().getSettingsAsync(),
  });
}
