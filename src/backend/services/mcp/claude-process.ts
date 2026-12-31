import { type ChildProcess, spawn } from "node:child_process";
import { CLI_BRIDGE_HOST } from "../../../shared/cli-bridge/protocol";
import type { IProcessSpawner } from "../process/process-spawner";

/**
 * Default spawner for the `claude` CLI. On Windows, an npm-global install of `@anthropic-ai/claude-code`
 * places a `claude.cmd`/`claude.ps1` shim on PATH (no `.exe`), and Node's `child_process.spawn` cannot
 * launch a `.cmd`/`.ps1` shim without `shell: true` — it throws ENOENT, which would make a user who
 * genuinely has Claude Code installed see a false "not found". So spawn through the shell on win32.
 * (ffmpeg-service can use the plain spawner because it launches an absolute bundled binary, never a
 * bare PATH name.)
 */
export const defaultClaudeSpawner: IProcessSpawner = {
  spawn: (command, args) =>
    spawn(command, args, {
      shell: process.platform === "win32",
      env: withLocalhostUnproxied(process.env),
    }),
};

/**
 * Ends the process and everything it started. On Windows `child.kill()` would only end the shell that
 * `defaultClaudeSpawner` needs there, and leave Claude itself running.
 */
export function killProcessTree(child: ChildProcess): void {
  if (process.platform !== "win32" || child.pid === undefined) {
    child.kill();
    return;
  }
  // Once the process is gone, Windows can give its id to another program.
  if (child.exitCode !== null || child.signalCode !== null) return;
  spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true }).on(
    "error",
    () => child.kill(),
  );
}

/** Claude Code sends plain HTTP through the user's proxy too, which cannot reach this machine. */
export function withLocalhostUnproxied(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const existing = env.NO_PROXY ?? env.no_proxy;
  const noProxy = existing ? `${existing},${CLI_BRIDGE_HOST}` : CLI_BRIDGE_HOST;
  return { ...env, NO_PROXY: noProxy, no_proxy: noProxy };
}
