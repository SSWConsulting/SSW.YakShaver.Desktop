# SSW YakShaver Desktop - AI Agent

## Agent Information

- **Name**: SSW YakShaver Desktop
- **Type**: Desktop Application (Electron)
- **Description**: An AI agent that helps you trim the fluff and get straight to the point
- **Author**: SSW Consulting
- **License**: AGPL-3.0-only
- **Repository**: https://github.com/SSWConsulting/SSW.YakShaver.Desktop

## Capabilities

YakShaver is a desktop AI agent with the following capabilities:

### Core Features

- **AI-Powered Content Processing**: Leverages OpenAI and Azure AI models to analyze and summarize content
- **YouTube Integration**: Process and extract insights from YouTube videos
- **Audio Processing**: Support for audio loopback and transcription using FFmpeg
- **Multi-LLM Support**: Compatible with OpenAI, Azure OpenAI, and DeepSeek models
- **MCP Server Integration**: Model Context Protocol (MCP) server configuration for extended capabilities
- **Screen Recording**: Native Electron screen capture with control UI and camera overlay

### Technical Capabilities

- Cross-platform desktop application (Windows, macOS, Linux)
- Secure API key storage using OS-level encryption
- Real-time content analysis and summarization
- YouTube video transcription and processing
- Graph API integration for Microsoft services
- Audio recording and processing capabilities

## Technical Stack

| Layer              | Technology                      | Version                |
| ------------------ | ------------------------------- | ---------------------- |
| Runtime            | Electron                        | 42.x                   |
| Language           | TypeScript                      | 5.6 (strict mode)      |
| Frontend           | React                           | 19                     |
| Build (Frontend)   | Vite                            | 5                      |
| Styling            | Tailwind CSS                    | v4 (OKLCH color space) |
| UI Components      | Radix UI + shadcn/ui            | Latest                 |
| Forms              | React Hook Form + Zod           | v7 / v4                |
| Database           | SQLite + Drizzle ORM            | -                      |
| Linting/Formatting | Biome                           | Latest                 |
| Testing            | Vitest (co-located `*.test.ts`) | Latest                 |
| Notifications      | Sonner                          | 2.x                    |
| Localisation       | i18next + react-i18next         | 27.x / 18.x            |

### Key Dependencies

- **AI/LLM**: `@ai-sdk/openai`, `@ai-sdk/azure`, `@ai-sdk/deepseek`, `@ai-sdk/mcp`, `ai`, `openai`
- **MCP**: `@modelcontextprotocol/sdk`
- **Schema validation**: `zod` (root dependency — used for the CLI bridge wire-format/protocol schemas and elsewhere)
- **Database**: `drizzle-orm`, `better-sqlite3`
- **APIs**: `googleapis`, `@microsoft/microsoft-graph-client`, `google-auth-library`, `@azure/msal-node`
- **Video/Media**: `@ffmpeg-installer/ffmpeg`, `youtube-dl-exec`
- **Telemetry**: `applicationinsights`
- **CI/Release tooling**: `js-yaml` for update manifest merge validation
- **Windows/macOS YouTube downloads**: `scripts/install-yt-dlp.mjs` installs standalone
  `yt-dlp` binaries into `node_modules/youtube-dl-exec/bin/` during setup, and packaged builds
  include them. If the binary is missing at runtime, `yt-dlp-installer.ts` downloads a verified copy
  into userData. Nothing depends on the operating system's Python.
- **Optional Claude Code CLI runtime**: the `local-claude` orchestration backend spawns a
  headless `claude` (`@anthropic-ai/claude-code`) subprocess from PATH. It is NOT a bundled
  dependency — the user installs it separately, and the feature is only active when the user
  selects it in Settings. (Spawned through the shell on Windows so an npm `claude.cmd`/`.ps1`
  shim still launches.)

## Project Structure

### High-Level Architecture

```
Frontend (React/Vite)  <-->  IPC Bridge  <-->  Backend (Electron/Node.js)
     src/ui/                                       src/backend/
  Renderer Process          Messages            Main Process
```

The frontend communicates **exclusively through IPC** channels. All backend functionality is exposed through 40+ typed IPC channels organized by feature.

There is one additional, deliberately narrow backend access path: the **CLI bridge** (`src/backend/services/cli-bridge/`). It is a localhost-only HTTP server, started in `app.whenReady` and torn down on cleanup, that lets the standalone `yakshaver` CLI (`src/cli/`) read and mutate MCP/LLM/settings config by calling the SAME service singletons (`MCPServerManager`, `LlmStorage`, `UserSettingsStorage`) the IPC handlers use. Its security model: binds to `127.0.0.1` only (never `0.0.0.0`), requires a per-startup 256-bit `Authorization: Bearer` token, redacts all secrets in responses, and can be disabled via `YAKSHAVER_DISABLE_CLI_BRIDGE`. See "Security & Privacy" for the token-file exception to the encrypt-all-credentials rule. Built-in MCP servers are NOT mutable through the bridge (mirrors the desktop UI).

### Directory Tree

```
SSW.YakShaver.Desktop/
├── src/
│   ├── backend/                       # Electron main process
│   │   ├── index.ts                   # Main entry point (app.whenReady)
│   │   ├── preload.ts                 # Security boundary (contextBridge)
│   │   ├── assets/                    # Backend-owned static assets (e.g. auth HTML templates)
│   │   ├── config/                    # Environment configuration
│   │   ├── constants/                 # Error messages, AI prompt templates
│   │   ├── db/                        # SQLite + Drizzle ORM layer
│   │   │   ├── schema.ts             # Database schema definitions
│   │   │   ├── migrate.ts            # Migration runner with backup/rollback
│   │   │   └── services/             # Database query services (functions)
│   │   ├── ipc/                       # IPC channel handlers (one class per domain)
│   │   │   └── channels.ts           # All IPC channel name constants
│   │   ├── services/                  # Business logic services
│   │   │   ├── auth/                  # YouTube & Microsoft OAuth
│   │   │   ├── backlog/               # Reads work items back from GitHub/ADO/Jira (title reconciliation)
│   │   │   ├── cli-bridge/            # Localhost HTTP bridge for the yakshaver CLI
│   │   │   ├── ffmpeg/                # Video codec conversion
│   │   │   ├── i18n/                  # Main-process language, menu/tray text
│   │   │   ├── mcp/                   # MCP orchestration (central AI hub)
│   │   │   ├── recording/             # Screen capture (singleton + EventEmitter)
│   │   │   ├── storage/               # Encrypted credential storage (BaseSecureStorage)
│   │   │   ├── telemetry/             # Application Insights telemetry service
│   │   │   ├── video/                 # Video metadata & YouTube service
│   │   │   └── workflow/              # Workflow state tracking
│   │   ├── events/                    # Service events -> IPC bridge
│   │   ├── types/                     # Backend type definitions
│   │   └── utils/                     # Error formatting, async helpers, path utils
│   │
│   ├── shared/                        # Shared types between frontend & backend
│   │   ├── types/                     # LLM, workflow, MCP, user-settings, telemetry types
│   │   ├── llm/                       # Provider factory configuration
│   │   ├── cli-bridge/                # CLI bridge protocol/schemas + secret redaction
│   │   ├── locales/                   # UI texts: en/ and zh-CN/ JSON, one file per namespace
│   │   └── utils/                     # AppError and its helpers
│   │
│   ├── cli/                           # `yakshaver` CLI (emits dist/cli/index.js, bin: yakshaver)
│   │
│   └── ui/                            # React frontend (Vite)
│       ├── vite.config.mts            # Vite build config (multi-entry)
│       ├── tsconfig.json              # Frontend TypeScript config
│       └── src/
│           ├── App.tsx                # Root component with providers
│           ├── App.css                # Tailwind theme + CSS variables
│           ├── components/            # Feature-based components
│           │   ├── ui/                # Radix UI primitives (shadcn/ui)
│           │   ├── auth/              # Authentication UI
│           │   ├── onboarding/        # Onboarding wizard (multi-step setup)
│           │   ├── recording/         # Screen recording feature
│           │   ├── workflow/          # AI workflow visualization
│           │   ├── settings/          # Settings panels (llm/, mcp/, custom-prompt/, etc.)
│           │   ├── common/            # Shared components
│           │   └── dialogs/           # Reusable dialog components
│           ├── contexts/              # React Context providers (auth, settings)
│           ├── hooks/                 # Custom React hooks
│           ├── services/
│           │   └── ipc-client.ts      # Type-safe IPC wrapper (40+ endpoints)
│           ├── lib/utils.ts           # cn() helper for Tailwind classes
│           ├── types/                 # Frontend type definitions & enums
│           └── utils/                 # formatErrorMessage, helpers
│
├── docs/adr/                          # Architecture Decision Records
├── .github/workflows/                 # CI/CD (biome-check, release, build)
├── package.json                       # Root config & scripts
├── pnpm-workspace.yaml                # Security overrides and patchedDependencies, each commented
├── patches/                           # pnpm patches of dependencies (see pnpm-workspace.yaml)
├── tsconfig.json                      # Backend TypeScript config
├── biome.json                         # Linting/formatting (2-space, 100 width)
├── drizzle.config.ts                  # DB migration config
├── vitest.config.ts                   # Test config
└── .env.example                       # Environment variable template
```

## Development Rules

### Rule 1: Only Edit Related Code

**Do not refactor, reformat, or move lines of code not related to the current issue.** This is the most important rule. Changes should be minimal and focused.

### Rule 2: Follow Good Practices Over Existing Patterns

Before writing new code, check how similar functionality is implemented in the codebase. If existing patterns follow good practices, match them. If existing patterns are suboptimal or violate good practices defined in this document, follow the good practices instead and add a `// TODO: Refactor to follow good practice - [describe what needs to change]` comment on the existing code so it can be improved later. Never silently propagate bad patterns.

### Rule 3: Use Context7 for Code Generation

When generating code, always use the Context7 MCP tools to resolve library IDs and get up-to-date documentation. Do not rely on memorized API signatures.

### Rule 4: Strict TypeScript

TypeScript strict mode is enabled everywhere. Never use `any`. Use `unknown` with type guards when the type is truly unknown.

### Rule 5: Biome Formatting

All code must pass Biome linting and formatting:

- **2-space indentation** (mandatory)
- **100-character line width** (mandatory)
- **Import organization** is automatic via Biome

```bash
pnpm run lint     # Auto-fix linting issues
pnpm run format   # Auto-format code
```

### Rule 6: Keep AGENTS.md Up to Date

When making changes that affect features, technical stack, architecture patterns, project structure, or development workflows, update this `AGENTS.md` file as part of the same PR. This includes adding/removing dependencies, introducing new patterns, changing directory structure, or modifying build/dev commands. This file is the source of truth for how the project works.

### Rule 7: Check Before Creating

Before adding new IPC channels, handlers, services, or utility functions, check if a similar one already exists. Specifically:

- **IPC channels**: Search `src/backend/ipc/channels.ts` for an existing domain (e.g., `youtube:`, `mcp:`, `llm:`) before creating a new one. Add to the existing domain if it fits.
- **Handler classes**: Check if a handler class for that domain already exists in `src/backend/ipc/`. Extend the existing class instead of creating a new file.
- **Services & utils**: Search for existing functions that do something similar. Modify or extend them rather than duplicating logic in a new function.
- **Components & hooks**: Check if an existing component or hook already covers the use case before creating a new one.

Prefer extending existing code over creating new files. Duplicated logic is harder to maintain than a slightly larger existing module.

### Rule 8: Focused and Maintainable Components

Keep components **focused**, not necessarily small. The trigger for splitting is **multiple distinct responsibilities**, not line count. A well-structured 400-line orchestrator is better than four poorly-named 100-line files.

As a rough signal: when a component file grows beyond ~300–400 lines, ask whether it is doing more than one thing. If yes, break it down:

1. **Extract sub-components** into the same feature directory (e.g., `OnboardingSidebar.tsx`, `LLMStep.tsx`, `StepFooter.tsx` inside `components/onboarding/`)
2. **Extract business logic into custom hooks** in `src/ui/src/hooks/` (e.g., `useOnboardingLLM.ts`, `useOnboardingWizard.ts`)
3. **Extract cross-layer feature types** (used by both hooks and components) to `src/ui/src/types/{feature}.ts` (e.g., `src/ui/src/types/onboarding.ts`)
4. **Keep the main component as a thin orchestrator** that composes sub-components and hooks

Split when a section is reusable, has its own independent state/side effects, or makes the file hard to follow. Do not split just to hit a line-count target.

Reference implementation: `src/ui/src/components/onboarding/` demonstrates this pattern with `OnboardingWizard.tsx` composing `OnboardingSidebar`, `VideoHostingStep`, `LLMStep`, `MCPStep`, and `StepFooter`, with logic extracted into `useOnboardingLLM` and `useOnboardingWizard` hooks.

### Rule 9: Type Placement

Place types in the correct location based on their scope:

| Scope | Location | Path Alias | Example |
| --- | --- | --- | --- |
| Shared between frontend & backend | `src/shared/types/` | `@shared/types/*` | LLM configs, workflow payloads, MCP types |
| Frontend-only or cross-layer within a feature (used by hooks + components) | `src/ui/src/types/` | `@/types` | `AuthStatus`, `HealthStatusInfo`, `WorkflowProgress`, `OnboardingLLMState`, `LLM_STEP_ID` |
| Component-internal (used only within a single component file) | `src/ui/src/components/{feature}/types.ts` | Relative import | Form-specific prop types used in one component |

Never put frontend-only types in `src/shared/types/`. Never put types shared with the backend in `src/ui/src/types/`. When a type or constant is consumed by both a hook (in `src/ui/src/hooks/`) and a component, place it in `src/ui/src/types/` — not in `components/{feature}/types.ts`.

### Rule 10: DRY and KISS

- **DRY (Don't Repeat Yourself)**: If the same logic appears in more than one place, extract it into a shared function, hook, or utility. Duplicated code leads to bugs when one copy is updated but the other is forgotten.
- **KISS (Keep It Simple, Stupid)**: Choose the simplest solution that works. Don't over-abstract, over-engineer, or add layers of indirection for hypothetical future needs. A few lines of straightforward code is better than a clever abstraction that's hard to follow.

## Good Practices

### General

- **Single Responsibility**: Each file, function, and class should do one thing well. If a function exceeds ~50 lines, consider extracting logic into helper functions.
- **Early Returns**: Use guard clauses to reduce nesting. Return early for error/edge cases instead of deep if-else chains.
- **Descriptive Names**: Variable and function names should describe their purpose. Avoid abbreviations (`btn` -> `button`, `msg` -> `message`) except for well-known acronyms (URL, API, IPC).
- **Constants Over Literals**: Extract string/number literals into named constants. Use `IPC_CHANNELS.YOUTUBE_START_AUTH` not `"youtube:start-auth"` directly. For multi-step flows, define every step as a named constant (e.g. `VIDEO_STEP_ID`, `LLM_STEP_ID`) in the shared types file — never compare against raw numbers like `currentStep === 2`.
- **Fail Explicitly**: Throw meaningful error messages with context. `throw new Error(\`Failed to load config for provider ${name}: ${formatErrorMessage(error)}\`)` is better than `throw error`.
- **Clean Imports**: Remove unused imports. Use `import type { X }` for type-only imports to avoid bundling unnecessary code.

### TypeScript

- **Prefer `interface` for object shapes**, `type` for unions/intersections. This follows TypeScript best practices and gives better error messages.
- **Use discriminated unions** for state that has different shapes depending on a status field:

  ```typescript
  // GOOD
  type Result =
    | { success: true; data: string }
    | { success: false; error: string };

  // BAD
  interface Result {
    success: boolean;
    data?: string;
    error?: string;
  }
  ```

- **Use `unknown` over `any`** and narrow with type guards. This forces explicit type checking at call sites.
- **Use `readonly` for arrays and objects** that should not be mutated after creation:
  ```typescript
  const PROVIDERS: readonly string[] = ["openai", "azure", "deepseek"];
  ```
- **Use named domain type aliases for shared mapped types** instead of inline utility types in contracts (e.g., `ProviderApiKeys` over `Partial<Record<ProviderName, string>>`).
- **Avoid type assertions (`as`)** - use type guards and narrowing. If you must assert, add a comment explaining why.
- **Use `satisfies`** for type checking without widening:
  ```typescript
  const config = { port: 3000, host: "localhost" } satisfies ServerConfig;
  ```

### React

- **Keep components focused, not necessarily small**. Line count alone is not a reason to split. Extract sub-components or move logic to custom hooks when a component takes on multiple distinct responsibilities or becomes hard to follow.
- **Extract business logic into custom hooks**. Components should focus on rendering; hooks should handle state, side effects, and IPC calls.
- **Use `useCallback` for callbacks passed to child components** to avoid unnecessary re-renders. Don't memoize inline handlers that aren't passed down.
- **Always provide cleanup in `useEffect`**. Every subscription, timer, or listener must be cleaned up:
  ```typescript
  useEffect(() => {
    const cleanup = ipcClient.workflow.onProgress(handleProgress);
    return cleanup;
  }, [handleProgress]);
  ```
- **Prevent state updates after unmount** in async operations:
  ```typescript
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const data = await ipcClient.service.getData();
      if (!cancelled) setState(data);
    };
    load();
    return () => {
      cancelled = true;
    };
  }, []);
  ```
- **Use `useId()` for form element IDs**, not `Math.random()` or hardcoded strings.
- **Co-locate related code**: Keep Zod schemas (`schema.ts`), local types (`types.ts`), and sub-components in the same feature directory.
- **Each step/section component owns its validation state**. Never centralize validation logic for multiple steps in a parent/orchestrator component. Instead, each step component accepts an `onValidationChange` callback and calls it (via `useEffect`) whenever its own validity changes. The parent simply holds a single `isNextEnabled` boolean state and reacts to it — it has no knowledge of what makes each step valid. This keeps steps self-contained and eliminates complex boolean expressions in the parent as the number of steps grows.

### Error Handling

- **Always wrap IPC calls in try-catch** with user feedback via toast:
  ```typescript
  try {
    await ipcClient.service.doAction();
    toast.success("Action completed");
  } catch (error) {
    toast.error(`Failed: ${formatErrorMessage(error)}`);
  }
  ```
- **Use `formatAndReportError()`** in backend catch blocks to track errors to Application Insights (see Telemetry section).
- **Use `formatErrorMessage()`** for simple error formatting without telemetry (e.g., frontend toasts).
- **Return structured results from IPC handlers**, not raw throws:

  ```typescript
  // GOOD - caller can check success
  return { success: true, data: result };
  return { success: false, error: formatAndReportError(error, "my_handler") };

  // BAD - forces try-catch on every call
  throw new Error("Something failed");
  ```

### Telemetry (Application Insights)

The app uses Azure Application Insights for telemetry. All telemetry is subject to user consent - data is only sent if the user has granted permission in Settings.

#### Tracking Errors

Use `formatAndReportError()` from `src/backend/utils/error-utils.ts` in backend catch blocks:

```typescript
import { formatAndReportError } from "../../utils/error-utils";

catch (error) {
  const message = formatAndReportError(error, "context_identifier", { userId: "123" });
  throw new Error(`Operation failed: ${message}`);
}
```

This both formats the error message and sends it to Application Insights.

#### Tracking Custom Events

```typescript
import { TelemetryService } from "../services/telemetry/telemetry-service";

TelemetryService.getInstance().trackEvent({
  name: "FeatureUsed",
  properties: { featureName: "videoExport" },
  measurements: { duration: 5000 },
});
```

#### Available Methods

| Method               | Purpose                                      | Required Setting        |
| -------------------- | -------------------------------------------- | ----------------------- |
| `trackEvent`         | Custom events (button clicks, feature usage) | `allowUsageMetrics`     |
| `trackWorkflowStage` | Workflow stages (started, completed, failed) | `allowWorkflowTracking` |
| `trackError`         | Exceptions/errors                            | `allowErrorReporting`   |
| `trackMetric`        | Numeric metrics                              | `allowUsageMetrics`     |

#### Configuration

Set via environment variable:

```
APPLICATIONINSIGHTS_CONNECTION_STRING=InstrumentationKey=...;IngestionEndpoint=...
```

### Backend

- **Use the singleton pattern consistently** for services that should have a single instance. Use `getInstanceAsync()` if initialization is async, `getInstance()` if sync.
- **Never mix async/await with database operations** - better-sqlite3 is synchronous. DB service functions should be plain synchronous functions.
- **Encrypt all sensitive data** via `BaseSecureStorage` subclasses. Never store API keys, tokens, or credentials in plain text.
- **Define IPC channels as constants** in `channels.ts` and reference them everywhere. Never use string literals for channel names.
- **Check window validity before Electron API calls**: Always verify `!window.isDestroyed() && !window.webContents.isDestroyed()` before calling methods on BrowserWindow instances.

### Styling

- **Use semantic color tokens**: `bg-background`, `text-foreground`, `border-border`, `bg-card`, `text-muted-foreground` etc. These adapt to light/dark mode automatically.
- **Use `cn()` from `@/lib/utils`** for conditional class composition. Never use ternary string concatenation for classes.
- **Test in both light and dark mode**. The app defaults to dark mode but all components must work in both.
- **Follow the spacing system**: Use Tailwind spacing utilities (`p-4`, `gap-2`, `space-y-4`) consistently. Don't mix custom pixel values with the Tailwind system.

### Testing

- **Co-locate test files** with their source: `shave-service.ts` and `shave-service.test.ts` should be in the same directory.
- **Test file naming**: Use `*.test.ts` or `*.spec.ts` suffix.
- **Test behavior, not implementation**: Assert on outputs and side effects, not internal state.
- **Use the DB test setup** (`src/backend/db/setup-tests.ts`) for database-dependent tests - it provides an in-memory SQLite instance.

## Architecture Patterns

### Backend Patterns

#### Singleton Pattern (Services)

Most backend services use the singleton pattern. Use `getInstanceAsync()` for async initialization (e.g., `MCPServerManager`, `MCPOrchestrator`), or `getInstance()` with nullish coalescing for sync (e.g., `RecordingService`, all `*Storage` classes). See any storage class for the sync pattern.

#### Keeping Startup and the Renderer Bundle Light

- Every static import reachable from `src/backend/index.ts` runs before the window can open. Import
  only the API you need from large packages (`googleapis/build/src/apis/youtube`, not `googleapis`)
  and load optional SDKs with `await import()` when first used (`TelemetryService`).
- The renderer bundles everything `src/ui` imports from `src/shared/`, so shared modules must not
  import provider SDKs or other Node-side libraries. AI provider factories live in
  `src/backend/services/mcp/llm-provider-factories.ts`; `src/shared/llm/llm-providers.ts` holds only
  labels and default models.

#### Backlog Orchestration Backends (Pluggable Seam)

The EXECUTING_TASK stage drives backlog creation through the `IBacklogOrchestrator` seam
(`src/backend/services/mcp/backlog-orchestrator.ts`). Two interchangeable backends implement it:

- **`openai`** (default): the in-process `MCPOrchestrator` OpenAI tool loop.
- **`local-claude`**: `LocalClaudeOrchestrator`, which spawns a headless `claude -p` subprocess,
  points it at the run's MCP front-door (see "The MCP Front-Door") through a temp `--mcp-config`
  (written `0600` because it carries the run's token), and reuses the shared `judgeBacklogOutcome`
  verifier. Claude's own shell and file tools are turned off, so it can only use the app's tools.
  Tools that are not whitelisted are approved in the same dialog as with `openai`. The
  verifier still runs on the configured OpenAI/Azure model, so `local-claude` is "no API key for
  orchestration" but still needs a language model configured to confirm success.

Both run inside `runManualLoopWithTimeout`. A backend must stop on `options.signal`, and must pass
`options.waitForUser` to `UserInteractionService`, so that waiting for the user does not count as
run time.
`UserInteractionService` queues the questions of all runs and shows one at a time. Pass it the run's
`signal`, so that a question closes when its run ends.
It asks for the project even with auto-approve on when the AI is not confident about its suggestion.

`ProcessVideoIPCHandlers.trackRun` keeps the shave status in step with a run and lets
`workflow:stop` end it, after the stage in progress. Start new stages through the local
`startStage()`, which checks for a stop. At app start, shaves that were still running are marked as
failed.

The backend is selected per run by `getBacklogOrchestrator()` from the `orchestrationBackend`
field on `LLMConfigV2` (`src/shared/types/llm.ts`, default `openai`), surfaced in Settings via
`OrchestratorBackendSetting`. Both backends return the same `MCPLoopResult`, whose
`backlogActionSucceeded` gates COMPLETE vs FAIL.

A failed video upload or metadata update does not end a run early. The recording and checkpoints are
then kept, and once the work item exists, retrying the upload runs only the video stages
(`UPLOAD_ONLY_STAGES`), so that no second work item is filed.

Before a recording or a YouTube link starts, `useShaveRequirements` checks what a shave needs (video
platform, models, Claude Code CLI, a reachable MCP server) and lists what is missing. Add new
requirements to `shave-requirements.ts`; report only what is certain. YakShaver Anywhere is not
checked, because it runs with its own setup.

#### Work Item Title Reconciliation (who owns the title)

Once a work item exists, the platform hosting it owns its title — not the workflow. After a
successful EXECUTING_TASK, `reconcileWorkItemTitleAsync`
(`src/backend/services/workflow/title-reconciliation.ts`) reads that title back, and the Shave
record, the portal `WorkItemDto`, and YakShaver-uploaded video metadata all follow it (falling back
to the orchestrator's reported title when the read fails, and never failing the run). The re-execute
path (`RERUN_TASK`) re-syncs only the Shave, since it does not re-post to the portal or re-run
metadata at all. External video-source titles remain source metadata.

`BacklogItemResolver` (`src/backend/services/backlog/backlog-item-resolver.ts`) holds ALL the
platform knowledge: recognised URL shapes, which read tool to call out of the aggregated MCP
toolset, how a title is spelled per platform, and failure classification. Its read is app-initiated
and read-only, so it does NOT go through `McpToolBridge`'s approval policy (which gates tools the
agent chose).

#### IPC Handler Pattern (Class-based)

All IPC handlers are one class per domain. Each class registers handlers in the constructor via `Object.entries().forEach()` with `ipcMain.handle()`. Handler methods are private and return structured `{ success, data?, error? }` results. See `src/backend/ipc/auth-handlers.ts` for a reference implementation.

#### IPC Channel Naming

Channels are defined as constants in `src/backend/ipc/channels.ts`:

- Format: `"domain:action"` (e.g., `"youtube:start-auth"`, `"llm:set-config"`, `"mcp:process-message"`)
- All channels use `ipcMain.handle()` for request-response (Promise-based)

#### Secure Storage Pattern (Inheritance)

All encrypted credential storage extends `BaseSecureStorage` (which uses Electron's `safeStorage` API). Each storage class is a singleton with `encryptAndStore()`/`decryptAndLoad()` methods. Classes: `LlmStorage`, `YoutubeStorage`, `McpStorage`, `McpOAuthTokenStorage`, `CustomPromptStorage`, `UserSettingsStorage`, `ReleaseChannelStorage`. `ReleaseChannelStorage` keeps the selected channel encrypted, but its public GitHub release cache is a schema-versioned minimal plain JSON file in userData containing only PR number, tag, publication time, and cache metadata.

#### Recoverable MCP OAuth

GitHub and Azure DevOps MCP OAuth keep the original server URL and backend-issued retrieval token in
memory, then poll `/mcp/auth/result` while retaining the custom-protocol Deep Link callback. The
retrieval token is distinct from the browser-visible OAuth `state` and only travels between Desktop
and Backend. Both completion paths use `McpOAuthTokenStorage.completeOAuthAsync()` so only the first
result is stored. Polling uses the configured OAuth timeout; backend results expire after five
minutes.

#### MCP Connections and Token Refresh

`MCPServerManager` keeps one client per server; health checks and runs share it through
`getOrCreateClientAsync()`. A connection outlives its access token: `createOAuthFetch()`
(`src/backend/services/mcp/mcp-token-refresh.ts`) reads the token for each request, and after a 401 it
refreshes the token and sends the request again. A request whose connection could not be opened is
also sent once more (`src/backend/utils/connect-retry.ts`); other failures are not, because the server
may have processed the request. Refresh only through `getValidTokensAsync()`, which
runs one refresh per server at a time, because a refresh token may work only once.

The sidebar does not poll while a server is connected. `status-dashboard.ts` checks again when a stage
fails or the network changes, and then repeats the check for a while until the connection is back.

#### Database Service Pattern (Functions, Not Classes)

Database services use plain exported functions (not classes) because better-sqlite3 is synchronous. No `async/await` in DB services. Use Drizzle ORM methods: `.get()` for single row, `.all()` for multiple rows, `.run()` for mutations. See `src/backend/db/services/shave-service.ts` for the pattern.

#### Event Emitter Pattern

`RecordingService` extends `EventEmitter` for internal state propagation. Events are bridged to Electron IPC via `event-forwarder.ts`, which subscribes to service events and forwards them to renderer via `webContents.send()`.

#### Error Handling Pattern

Always use `formatAndReportError()` from `src/backend/utils/error-utils.ts` for backend errors. IPC handlers return structured `{ success, error }` results.

#### Error and Message Codes

A backend text the user can meet and act on has a code, so the UI can translate it. The codes and
their params are in `src/shared/types/backend-message.ts`; the texts are in `backend.json` under the
same keys, and the English one is what logs, telemetry and the CLI see.

- **Errors**: throw `new AppError("mcp.duplicateName", { name })` (`src/shared/utils/app-error.ts`).
  In a structured result or stage payload, spread `...toErrorInfo(error)`, which adds `errorCode`
  and `errorParams` next to the English `error`.
- **Handlers that throw**: wrap them in `withErrorCode()` (`src/backend/ipc/coded-handler.ts`).
  Electron only passes on an error's message; `ipcClient` restores the `AppError`.
- **Other texts** (health, warnings, workflow steps): spread `...codedMessage(code, params)`,
  which gives the English `message` and its code.
- **In the UI**: use `translateError`, `translateMessage`, `describeError` and `resultError` from
  `@/utils/backend-message`. Compare `error.code`, never the text.
- Internal errors need no code. The UI shows their English text.

### Frontend Patterns

#### Component Organization (Feature-Based)

Components are organized by **feature domain**, not by component type. Each feature directory co-locates its container, sub-components, `schema.ts` (Zod), and `types.ts`. Example: `components/settings/custom-prompt/` contains `CustomPromptManager.tsx`, `PromptForm.tsx`, `PromptCard.tsx`, `schema.ts`, `types.ts`.

#### Component Structure Order

Follow this order within components:

1. Imports (React -> External libs -> UI components -> Services -> Hooks -> Utils -> Types)
2. Props interface (PascalCase with `Props` suffix)
3. Component definition (named export, function declaration)
4. Inside component: context hooks -> custom hooks -> local state -> derived state -> effects (with cleanup) -> callbacks (`useCallback` when passed to children) -> render

#### Named Exports Only

Always use `export function MyComponent()`. Never use default exports.

#### IPC Communication Rules

1. **Always use `ipcClient`** from `@/services/ipc-client` - never call `window.electronAPI` directly (except in `control-bar.tsx`)
2. **Always `await` IPC calls** - they return Promises
3. **Always wrap in try-catch** with `toast.error(\`Failed: ${formatErrorMessage(error)}\`)` feedback
4. **Always cleanup subscriptions** - return the unsubscribe function from `useEffect`

#### State Management

| Tier           | Tool          | When to Use                                                    |
| -------------- | ------------- | -------------------------------------------------------------- |
| Local          | `useState`    | Component-specific state (loading, form values, UI toggles)    |
| Shared         | React Context | State shared across 3+ components (auth, settings)             |
| Business Logic | Custom Hooks  | Complex operations with IPC calls (recording, prompts, shaves) |

Only 2 contexts exist: `YouTubeAuthContext` and `AdvancedSettingsContext`. Create new contexts sparingly. Custom hooks live in `src/ui/src/hooks/` and return an object with state and methods.

#### Long Lists and Returning to a Page

- Lists that grow with use render through `useIncrementalList` + `ListSentinel`, not all at once.
- Pages unmount on navigation. `lib/page-cache.ts` keeps their last data so that coming back shows it
  at once while fresh data loads. Clear account-specific entries on sign-in and sign-out.

#### Localisation (i18next)

The UI is in English and Simplified Chinese (`zh-CN`). Prompts, AI output, logs and telemetry stay in
English.

- **Texts** live in `src/shared/locales/{en,zh-CN}/<namespace>.json`: `common`, `home` (shaves,
  projects, sidebar), `recording`, `onboarding` (wizard and sign-in), `settings`, `workflow`,
  `native` (menu, tray, startup dialogs) and `backend`. Add a key to both languages;
  `locales.test.ts` compares keys and placeholders.
- **While rendering** use `const { t } = useTranslation("workflow")`. In callbacks, effects, toasts
  and plain modules use `i18n.t("workflow:key")` from `@/i18n`. Work messages out at render instead
  of storing them in state, so they follow a language change.
- **Translate whole sentences** with interpolation, and use `Trans` for embedded markup. `title`,
  `placeholder`, `alt` and `aria-label` count as text. No logic may depend on translated text.
- **Fonts**: every window that loads `App.css` uses `--font-sans`. `:root:lang(zh)` there adds Chinese
  punctuation and turns off `italic` and `tracking-*`, so components need no language checks. Use
  `text-xs` (12px) or larger; Chinese is hard to read below that.
- **New text is checked**: `src/ui/src/i18n/hardcoded-text.test.ts` fails on hardcoded text
  anywhere in `src/ui/src`. Move the text to the locale files instead.
- **Language choice**: the `language` user setting is `system` (default), `en` or `zh-CN`.
  Settings and the onboarding wizard both change it through `useLanguagePreference`.
  `LanguageManager` resolves it and tells every window. `src/shared` must not import i18next.

#### Form Handling (React Hook Form + Zod)

1. Define Zod schema in a separate `schema.ts` file, infer type with `z.infer<typeof schema>`
2. Use `zodResolver` with `useForm` from React Hook Form
3. Use shadcn/ui `Form`, `FormField`, `FormItem`, `FormLabel`, `FormControl`, `FormMessage` components
4. Validate with `await form.trigger()` before `form.getValues()`

See `src/ui/src/components/settings/custom-prompt/PromptForm.tsx` and its `schema.ts` for the reference implementation.

#### Styling with Tailwind CSS v4

- **Use semantic color names**: `bg-background`, `text-foreground`, `border-border`, `bg-card`, `text-muted-foreground`, `bg-destructive`
- **Use `cn()` helper** from `@/lib/utils` for conditional classes
- **Support dark mode**: all components must work in both light and dark mode (default is dark)
- **Never write custom CSS** outside `App.css`; never use inline `style` attributes (except Electron-specific like `WebkitAppRegion`)
- **SSW brand color**: `bg-ssw-red` / `text-ssw-red` (`#cc4141`)
- **Common patterns**: glass morphism (`bg-black/85 backdrop-blur-xl border-white/20`), cards (`bg-black/20 backdrop-blur-md border-white/10`), opacity modifiers (`bg-white/10`, `text-white/70`)

#### UI Component Library

20 shadcn/ui components in `src/ui/src/components/ui/`: `accordion`, `alert-dialog`, `avatar`, `badge`, `button`, `card`, `checkbox`, `code-block`, `dialog`, `drawer`, `dropdown-menu`, `empty`, `form`, `input`, `label`, `progress`, `scroll-area`, `select`, `separator`, `spinner`, `switch`, `textarea`

Button variants: `default`, `destructive`, `outline`, `secondary`, `ghost`, `link`

## Naming Conventions

| Element                  | Convention                                                 | Example                                      |
| ------------------------ | ---------------------------------------------------------- | -------------------------------------------- |
| Files (backend)          | kebab-case                                                 | `workflow-state-manager.ts`                  |
| Files (React components) | PascalCase                                                 | `WorkflowProgressPanel.tsx`                  |
| Files (hooks)            | camelCase with `use` prefix                                | `useScreenRecording.ts`                      |
| React components         | PascalCase, named export                                   | `export function ScreenRecorder()`           |
| Props interfaces         | PascalCase with `Props` suffix                             | `ScreenRecorderProps`                        |
| Functions/Variables      | camelCase                                                  | `getUserInfo`, `authStatus`                  |
| Constants                | SCREAMING_SNAKE_CASE                                       | `MCP_CALLBACK_PORT`, `IPC_CHANNELS`          |
| Interfaces/Types         | PascalCase                                                 | `UserInfo`, `AuthResult`                     |
| Enums                    | PascalCase name, PascalCase or SCREAMING_SNAKE_CASE values | `AuthStatus.AUTHENTICATED`                   |
| IPC channels             | `domain:action` kebab-case                                 | `"youtube:start-auth"`                       |
| Handler classes          | `{Domain}IPCHandlers`                                      | `AuthIPCHandlers`                            |
| Service classes          | `{Name}Service`                                            | `RecordingService`                           |
| Storage classes          | `{Name}Storage`                                            | `LlmStorage`                                 |
| Manager classes          | `{Name}Manager`                                            | `MCPServerManager`                           |
| Handler methods          | `handle{Action}`                                           | `handleStartRecording`                       |
| Async query methods      | `{verb}{Noun}Async`                                        | `getMcpClientAsync`                          |
| Path aliases             | `@shared/*` (backend+frontend), `@/*` (frontend only)      | `import type { X } from "@shared/types/llm"` |

## Common Workflows

### Adding a New IPC Channel

1. Define channel name in `src/backend/ipc/channels.ts`
2. Add handler in the appropriate `*-handlers.ts` file (or create new handler class)
3. Expose in `src/backend/preload.ts` via `contextBridge`
4. Add to `ipcClient` in `src/ui/src/services/ipc-client.ts`
5. Use in React components via `ipcClient`

### Adding a New React Component

1. Create in the appropriate feature directory under `src/ui/src/components/{feature}/`
2. Define props interface with `Props` suffix
3. Use named export (not default)
4. Follow the standard component structure (imports -> interface -> function)
5. Style with Tailwind CSS using `cn()` for conditionals
6. Handle IPC calls with try-catch and toast notifications

### Adding a New Custom Hook

1. Create in `src/ui/src/hooks/use{FeatureName}.ts`
2. Extract complex state and IPC operations
3. Return object with state and methods
4. Use `useCallback` for methods to prevent unnecessary re-renders

### Adding a Database Table

1. Define schema in `src/backend/db/schema.ts` using Drizzle ORM
2. Generate migration: `pnpm run db:generate --name=descriptive_name`
3. Create query service in `src/backend/db/services/`
4. Migrations auto-run on app startup via `migrate.ts`

### Adding an MCP Server

- **External**: Configure via Settings UI (persisted to `mcp-servers.json`)
- **Internal**: Add to `src/backend/services/mcp/internal/` and register in MCP orchestrator

Both external and internal/in-memory servers are aggregated by `MCPServerManager`
(`collectToolsWithServerPrefixAsync()` → a single server-prefixed `ToolSet`) and are
reachable by every orchestration backend through the **MCP front-door** (see below) —
there is no longer any server kind that the Claude Code orchestrator cannot reach.

### The MCP Front-Door (single `yakshaver` proxy)

The app exposes its **entire aggregated toolset** — external AND internal/in-memory
servers, server-prefixed — to the Claude Code orchestrator through one proxy MCP
server instead of re-declaring each upstream server to Claude:

- **For the orchestrator, over HTTP**: `CliBridgeServer.openFrontDoor(tools)` serves the `yakshaver`
  MCP server on the bridge's `/mcp` path for one run. The run has its own token, which opens nothing
  else and stops working when the run ends. To Claude the tools appear as
  `mcp__yakshaver__<Server__tool>`. Do not spawn the app's executable as Node for this: packaged
  builds turn off the RunAsNode fuse (`afterPack.js`), so it would start a second app instead.
- **For other MCP clients, over stdio**: `yakshaver mcp-serve` (`src/cli/mcp-serve.ts`) proxies
  every `tools/list` / `tools/call` to the running desktop app over the localhost CLI bridge.
- **Bridge endpoints** (`src/backend/services/cli-bridge/bridge-router.ts`):
  - `GET /tools` → the full server-prefixed tool list (names + descriptions + JSON
    Schema). Returns `[]` (never an error) when no enabled servers are healthy.
  - `POST /tools/call` → executes one tool by name through the app's tool-approval
    policy SERVER-SIDE, so a headless run never hangs on an interactive prompt
    (`yolo`/`wait` run everything; `ask` runs only whitelisted tools, otherwise returns
    a structured "not approved" envelope, never a transport error).
- **Wiring**: `McpToolBridge` (`src/backend/services/mcp/mcp-tool-bridge.ts`) flattens
  the AI-SDK `ToolSet` into wire summaries and enforces the approval policy, asking the
  user when it is given an `approvalGate`; `src/shared/cli-bridge/front-door-server.ts` maps
  a `{ok:false}` envelope to an MCP `isError` result.

### Updating Release Workflows

- macOS arm64 and x64 builds generate separate ZIPs but must publish a single update manifest
  (`latest-mac.yml` for stable releases or `beta.{PR}-mac.yml` for PR releases). Use
  `scripts/merge-mac-update-manifests.js` to merge and validate the two generated mac manifests.
- Windows update manifests are separate (`latest.yml` or `beta.{PR}.yml`) and must not be merged with
  macOS manifests.
- **Automated releases are created as drafts and stay drafts until verified.** `auto-release`
  creates the release with `--draft`, and the `publish-release` job in `release-electron-app.yml`
  is the only thing that publishes it. It first asserts five fixed-name assets exist:
  `YakShaver-latest-Setup.exe`, `YakShaver-latest-arm64.dmg`, `YakShaver-latest-x64.dmg`,
  `latest.yml` and `latest-mac.yml`. Do not publish a release anywhere else, and do not shorten
  that list without checking what https://www.yakshaver.ai/install links to. GitHub resolves
  `/releases/latest/` to the newest non-draft release, so publishing early makes every download
  link on the site 404 until the build finishes.
- **Any failure leaves the release a draft.** That is the intended outcome rather than something
  to work around: the previous release stays `latest`, the site keeps serving the last good
  build, and the artifacts are still attached for inspection.
- **Release jobs check out the triggering commit, never a branch.** `auto-release` checks out
  `${{ github.sha }}`, `gh release create` targets it, and `trigger-build` passes it as `target`.
  A branch ref moves, so a build taking ten minutes can package whatever merged meanwhile, and
  the `SHORT_SHA` in the version string can then name a different commit than the one built.
  Build #307 failed exactly this way.
- **The macOS arm64 job is pinned to `macos-15`, not `macos-latest`.** Code signing fails on the
  `macos-26-arm64` image with `SecKeychainUnlock: The user name or passphrase you entered is not
  correct` while electron-builder sets up its temporary keychain. Build #307 passed on image
  `20260728.0273` and #308 failed twice on `20260831.0337`, with no config change between them.
  Keep the pin until that is fixed upstream, and keep `pr-release.yml` in step with it.
- **electron-builder never publishes the release.** Its GitHub publisher returns an existing
  draft unmodified (`getOrCreateRelease` in `electron-publish/out/gitHubPublisher.js`), so
  `releaseType` only affects releases it creates itself. Uploading into a draft is safe.

## Configuration

### Environment Setup

1. Copy `.env.example` to `.env`
2. Add YouTube OAuth credentials from SSW Password Keeper
3. LLM API keys are configured via the app UI (not environment variables)

### Key Environment Variables

```
PORTAL_API_URL=http://localhost:7009/api
PORTAL_TENANTS_URL=http://localhost:7009/tenants
MCP_CALLBACK_PORT=8090
MCP_AUTH_TIMEOUT_MS=60000
AZURE_ENTRA_APP_CLIENT_ID=...
AZURE_TENANT_ID=...
AZURE_AUTH_SCOPE=User.Read
AZURE_AUTH_CUSTOM_PROTOCOL=yakshaver-desktop-dev
IDENTITY_SERVER_URL=...
IDENTITY_SERVER_CLIENT_ID=...
IDENTITY_SERVER_SCOPE=openid profile email ssw-yakshaver-api offline_access
IDENTITY_SERVER_CUSTOM_PROTOCOL=yakshaver-desktop-dev
APPLICATIONINSIGHTS_CONNECTION_STRING=InstrumentationKey=...;IngestionEndpoint=...
```

### Storage Locations

- **Windows**: `%APPDATA%\SSW.YakShaver\`
- **macOS**: `~/Library/Application Support/SSW.YakShaver/`
- **Linux**: `~/.config/SSW.YakShaver/`

Encrypted tokens: `yakshaver-tokens/*.enc`
CLI bridge handshake (PLAINTEXT, deliberate exception): `yakshaver-tokens/cli-bridge.json` — see "Security & Privacy"
Database: `database.sqlite` (dev: `./data/database.sqlite`)
Auth browser templates: `src/backend/assets/auth/*.html` (packaged via `extraResources`)

### Development Commands

```bash
pnpm run setup          # Install dependencies (backend + frontend)
pnpm run dev            # Start dev mode (Vite on port 3000 + Electron)
pnpm run build          # Compile TypeScript backend
pnpm run make           # Create distributable packages
pnpm run test           # Run Vitest test suite
pnpm run lint           # Biome linter (auto-fix)
pnpm run format         # Biome formatter (auto-fix)
pnpm run db:generate    # Generate Drizzle ORM migrations
```

## Guardrails & Constraints

### Forbidden Patterns

#### TypeScript

- **Never use `any` type** - use `unknown` with type guards, or explicit types
- **Avoid type assertions (`as`)** - use type guards and narrowing instead
- **No unused variables** - remove or prefix with underscore if intentionally unused
- **No implicit returns** in non-trivial functions

#### React

- **No default exports** - always use named exports
- **No direct `window.electronAPI` calls** - use `ipcClient` wrapper
- **No IPC subscriptions without cleanup** - always return unsubscribe from `useEffect`
- **No prop drilling** - use Context for state shared across 3+ components
- **No direct DOM manipulation** - use React refs and declarative patterns

#### Styling

- **No custom CSS in components** - use Tailwind utility classes only
- **No inline `style` attributes** - except for Electron-specific properties
- **No hardcoded colors** - use semantic color variables (`bg-background`, not `bg-white`)
- **No components without dark mode support**

#### General

- **No `console.log` in production code** - use proper logging utilities
- **No commented-out code** - use version control
- **No magic numbers** - define named constants
- **No synchronous file operations** in backend (except DB which uses better-sqlite3)

### Security & Privacy

- **Never commit API keys** - use `.env` file (gitignored)
- **Never hardcode secrets** - even placeholder values like `"sk-..."`
- **Use Electron's `safeStorage` API** - for all token/credential encryption
- **Encrypt all stored credentials** - via `BaseSecureStorage` subclasses
  - **Documented exception — CLI bridge handshake file** (`yakshaver-tokens/cli-bridge.json`): written as PLAINTEXT JSON, not `*.enc`, even though it sits in the encrypted-credentials directory. The standalone `yakshaver` CLI is a non-Electron process and cannot decrypt `safeStorage`, so the bridge port + bearer token must be plaintext-readable by the same OS user. This is mitigated by: the bridge binding to `127.0.0.1` only, a fresh random 256-bit token per app start (deleted on shutdown), owner-only file permissions (`mode 0o600`, a no-op on Windows), and secret redaction on every bridge response. This is the only credential intentionally not encrypted at rest.
- **Use HTTPS for all non-local/external API calls** (HTTP is only acceptable for `localhost` in local development)
- **Validate and sanitize user input** before processing
- **No telemetry without consent**
- **No logging of sensitive data** (API keys, user tokens, personal data)

### Scope Creep Prevention

- **Only edit files directly related to the current issue**
- **Do not reformat unrelated code** - don't move lines or change formatting of untouched code
- **Follow established patterns** - don't introduce new patterns unless explicitly approved
- **No unnecessary new dependencies** - justify any new package
- **Test only what you change** - focus tests on modified functionality
- **Update only relevant documentation**

## Important Documentation

- [Architecture Decision Records](/docs/adr/README.md) - Historical context for key technical decisions
- [Release Notes](RELEASE.md) - Version history and release workflow
- [Release Settings](/docs/release-settings.md) - Release channel configuration
