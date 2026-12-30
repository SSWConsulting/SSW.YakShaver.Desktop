import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  type CallToolResult,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import type { BridgeToolSummary, ToolCallResult } from "./protocol";

/**
 * The `yakshaver` MCP server: the app's aggregated, server-prefixed toolset behind one MCP server.
 * It is served over HTTP to the Claude Code orchestrator (`CliBridgeServer.openFrontDoor`) and over
 * stdio by `yakshaver mcp-serve`. To Claude the tools appear as `mcp__yakshaver__<Server__tool>`.
 */
export interface FrontDoorTools {
  listTools(): Promise<BridgeToolSummary[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<ToolCallResult>;
}

export function createFrontDoorServer(tools: FrontDoorTools): Server {
  const server = new Server(
    { name: "yakshaver", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: toMcpTools(await tools.listTools()),
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) =>
    toMcpToolResult(await tools.callTool(request.params.name, request.params.arguments ?? {})),
  );

  return server;
}

/** Map the bridge's tool summaries to MCP tool descriptors. */
export function toMcpTools(summaries: BridgeToolSummary[]) {
  return summaries.map((t) => ({
    name: t.name,
    description: t.description,
    inputSchema: normalizeInputSchema(t.inputSchema),
  }));
}

/** The part of an MCP tool result the front-door returns. */
export type McpToolResult = Pick<CallToolResult, "content" | "isError">;

/**
 * Turn a bridge result into an MCP one. Every failure becomes an `isError` result (never a thrown
 * JSON-RPC error, which would abort the run), so the model sees it and can correct itself.
 */
export function toMcpToolResult(result: ToolCallResult): McpToolResult {
  if (!result.ok) {
    const prefix = result.notApproved ? "Tool not approved: " : "Tool failed: ";
    return {
      isError: true,
      content: [{ type: "text", text: `${prefix}${result.error ?? "unknown error"}` }],
    };
  }

  // If the tool returned a native MCP CallToolResult, relay its content + isError
  // unchanged rather than stringifying it as a single text blob. This is what
  // preserves a tool-level failure (isError:true) instead of masking it as success.
  return asMcpResult(result.result) ?? { content: [toTextContent(result.result)] };
}

/**
 * Narrow an arbitrary `execute()` return value to an MCP `CallToolResult` shape
 * (`{ content: [...], isError? }`). Returns null when it isn't one, so the caller
 * falls back to stringifying. Only a `content` ARRAY qualifies — that is the MCP
 * contract — and `isError` is normalized to a boolean (defaulting to false).
 */
function asMcpResult(value: unknown): McpToolResult | null {
  if (!value || typeof value !== "object") return null;
  const obj = value as { content?: unknown; isError?: unknown };
  if (!Array.isArray(obj.content)) return null;
  return {
    content: obj.content as CallToolResult["content"],
    isError: obj.isError === true,
  };
}

/** MCP requires `inputSchema` to be an object schema; default to a permissive one. */
function normalizeInputSchema(schema: Record<string, unknown> | undefined): {
  type: "object";
  [key: string]: unknown;
} {
  if (schema && typeof schema === "object" && schema.type === "object") {
    return { ...schema, type: "object" };
  }
  return { type: "object", properties: {} };
}

/** Wrap a tool result as MCP text content (stringifying non-strings). */
function toTextContent(result: unknown): { type: "text"; text: string } {
  if (typeof result === "string") {
    return { type: "text", text: result };
  }
  return { type: "text", text: JSON.stringify(result ?? null) };
}
