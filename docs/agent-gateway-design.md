# TestSpec Agent Runtime Service Architecture Design

This document defines the architectural transformation of `testspec` from a test specification/skill generation CLI tool into a TypeScript-based multi-agent runtime service powered by the Claude Code CLI. CLI interaction and the browser console are two adapters over the same in-process service model, not separate products or a REST-first split.

## 0. Design Decisions

| Area | Decision | Rationale |
|------|----------|-----------|
| Implementation language | TypeScript on the existing NodeNext build | Reuses the current CLI/package structure and keeps implementation consistent with the repository. |
| Local database | SQLite via Node's built-in `node:sqlite` module | Avoids native npm dependencies such as `better-sqlite3`/`sqlite3`, so global installation does not require C++ compilation. |
| File storage | SQLite for queryable metadata and messages; workspace files for larger run artifacts | Keeps session search fast while preserving raw logs, diffs, and artifacts in inspectable files. |
| Claude integration | `spawn` the installed `claude` executable; no shell wrapping | Avoids shell escaping bugs and lets the runner control cwd, signals, and stream parsing directly. |
| Multi-agent model | First version uses Claude Code's file-discovered agents/skills plus `--agent`; the runtime service owns config, prompting, persistence, and cancellation | Avoids argv limits and keeps runtime artifacts aligned with Claude's project file conventions. |
| Service model | A single TypeScript runtime service is the core. CLI commands call it directly; the browser UI uses a thin local web adapter hosted by that same service process | Avoids introducing a REST boundary between parts of the same local tool while still allowing a browser page to communicate with Node. |
| Client model | A shared JS/TS client core powers both CLI interaction and browser UI | Keeps streaming, config mutation, and event normalization in one place. |
| Product position | The runtime service is a Claude-only execution layer that consumes TestSpec skills/config; it does not replace the existing multi-tool skill/command generation workflows | Claude Code currently has the required combination of skills, agents, stream JSON, session resume, and CLI execution. |

### Node Runtime Requirement

The current package supports Node `>=20.19.0`. Adopting `node:sqlite` for the gateway requires raising the runtime requirement. The target for the gateway-enabled package is:

```json
{
  "engines": {
    "node": ">=24.0.0"
  }
}
```

Implementation must still perform a startup capability check for `node:sqlite`. Node 22/23 builds may require experimental flags, which global CLI users will not pass. `testspec service start` and `testspec run` must fail with a clear message if `node:sqlite` is unavailable without flags. On the locally verified Node v24.7.0 runtime, `node:sqlite` imports successfully but emits an `ExperimentalWarning`; this is acceptable for the experiment branch and should be documented in release notes before publishing.

### External Review Adoption Matrix

| Review suggestion | Decision | Implementation note |
|-------------------|----------|---------------------|
| Use `node:sqlite` instead of native npm SQLite packages | Adopt | Raise gateway runtime target to Node >=24.0.0 and add runtime capability check. |
| Store `gateway.db` in global data dir | Adopt | Use `getGlobalDataDir()/gateway/gateway.db` for the experiment branch; the directory name is storage compatibility, not an architectural boundary. |
| Enable SQLite WAL | Adopt | Set `journal_mode=WAL`, `synchronous=NORMAL`, `foreign_keys=ON`, `busy_timeout=5000`. |
| Start search with `LIKE`, consider FTS5 later | Adopt with phase split | Use `LIKE` in v1; keep store interface compatible with FTS5. |
| Always pass `--verbose` for `stream-json` | Adopt | Runner defaults `verbose=true` when output format is `stream-json`. |
| Kill the whole Claude process group on cancel | Adopt | Use detached process group with POSIX negative PID kill; use `taskkill /T /F` on Windows. |
| Parse stdout with a line buffer | Adopt | Parse complete newline-delimited records; persist raw text on parse failure. |
| Prevent same-session concurrent Claude runs | Adopt | First version rejects with `409 Conflict`; queueing is deferred. |
| Explicitly tell master agent about configured sub-agents | Adopt | Materializer appends generated sub-agent registry to master prompt. |
| Avoid `.claude/skills` pollution | Adopt with preference | Prefer temp/data-dir runtime materialization; only write `.claude/skills` if Claude requires it, and then add managed `.gitignore`. |
| Protect gateway token with `0600` permissions | Adopt | Tighten existing token file permissions on startup too. |
| Allow `testspec run` without a hosted UI process | Adopt | CLI calls the runtime service directly. A background host is only needed for browser UI and long-lived interactive monitoring. |

### Follow-up Review Adoption Matrix

| Review finding | Decision | Design change |
|----------------|----------|---------------|
| `--agents` inline JSON cannot express per-agent `cwd`/`addDirs` | Adopt | Agent config no longer promises enforceable per-agent cwd/addDirs. Runtime materializes agents/skills as files and only uses global run cwd/addDirs. |
| Long inline `--system-prompt`/`--append-system-prompt` can hit argv limits | Adopt | Materializer writes prompt files and runner uses `--system-prompt-file`/`--append-system-prompt-file`. |
| `master` block conflicts with `agents.testspec-master` | Adopt | Master is selected by `gateway.masterAgent`; its prompt lives in the matching `gateway.agents.<name>` entry. Generated registry is appended separately. |
| Node `>=22.5.0` is too loose for zero-flag `node:sqlite` | Adopt | Target Node `>=24.0.0` for gateway runtime and keep startup capability check. |
| POSIX `process.kill(-pid)` does not work on Windows | Adopt | Runner uses platform-specific cancellation: negative process group on POSIX, `taskkill /PID <pid> /T /F` on Windows. |
| Gateway scope unclear | Adopt | The hosted service process is project-scoped. A CLI call only reuses a host whose project root matches the current resolved project; otherwise it calls the runtime service in-process. |
| Missing stream-to-message reducer | Adopt | Add `StreamReducer`/`MessageAssembler` to architecture and persistence plan. |
| `testspec/gateway.yaml` overlaps existing `testspec/config.yaml` | Adopt | Gateway config is a top-level `gateway:` section in existing `testspec/config.yaml`. |
| `skills edit` target unclear | Adopt | Editing always targets overlay sources; built-ins are copied into overlay before editing. |
| In-process terminal output unclear | Adopt | Human output is pretty by default; `--json` emits machine-readable raw/normalized stream events. |
| Relationship to existing multi-tool generation unclear | Adopt | Document gateway as a Claude-only runtime extension, not a replacement for existing generation. |
| Non-interactive `--print` skips Claude trust | Adopt | Add TestSpec project trust confirmation/registry before running gateway/in-process work. |
| Gateway store can drift from Claude's own session store | Partially adopt | Gateway treats SQLite as a projection, marks externally resumed/unknown sessions as partial, and only reconciles when a stable Claude transcript source exists. |
| Daemon lifecycle under-specified | Adopt | Add stale PID, port conflict, detach/unref, and project identity checks. |
| Long prompt input awkward as positional only | Adopt | Add `--prompt`, stdin, and `-` support. |
| `--include-partial-messages` improves streaming UX | Adopt | Add optional config defaulting on for interactive UI/CLI streaming. |

## 1. Architectural Overview

```mermaid
flowchart TD
  CLI["testspec CLI Adapter"] --> Runtime["TestSpecRuntimeService (TS)"]
  WebUi["Browser UI"] --> WebAdapter["Local Web Adapter (same service process)"]
  WebAdapter --> Runtime
  Runtime --> Config["Config Loader (testspec/config.yaml / config.json)"]
  Runtime --> Store["Session Store (SQLite + Workspace Files)"]
  Runtime --> Orchestrator["Run Orchestrator"]
  Orchestrator --> Runner["ClaudeCliRunner (spawn)"]
  Runner --> Claude["Claude Code CLI"]
  Orchestrator --> Skills["Skill/Prompt Materializer"]
  Runner --> Reducer["StreamReducer / MessageAssembler"]
  Reducer --> Store
  Store --> DB["SQLite Database (gateway.db)"]
  Store --> Files["Workspace Run Files (.testspec/runs/)"]
  Client["Shared JS Client/Core State"] --> CLI
  Client --> WebUi
```

The system is split into three primary layers:
1. **Bottom Runtime Layer (ClaudeCliRunner)**: Handles reliable spawn invocation of the Claude Code CLI, captures JSON stream events, manages standard streams (stdout/stderr), log persistence, and execution cancellation.
2. **Projection Layer (StreamReducer / MessageAssembler)**: Converts raw Claude stream events into stable TestSpec records: messages, tool summaries, agent events, run status, and searchable history.
3. **Runtime Service Layer**: Exposes TypeScript methods for sending messages, querying sessions, managing config, editing prompts/skills, subscribing to events, and cancelling runs.
4. **Adapters**: CLI commands call the runtime service directly. The browser UI is served by a local web adapter in the same process and talks to the runtime service through a small RPC/event channel because browser JavaScript cannot call Node objects directly.

The runtime service is an extension of the existing TestSpec product, not a replacement for `init`, `update`, or the multi-tool command/skill generator. The existing generator still supports many AI tools. The runtime service is intentionally Claude-only in v1 because it depends on Claude Code features that do not have portable equivalents across all supported tools: agent selection, skills, session IDs/resume, non-interactive stream JSON, and local CLI execution.

---

## 2. CLI Commands Specification

The global `testspec` CLI command includes the following subcommands:

### Service Host Control
* `testspec service start [--port <port>] [--daemon]`: Start the project-scoped service host for browser UI and long-lived monitoring. If `--daemon` is specified, it runs in the background and writes its PID to service state.
* `testspec service stop`: Stop the running background service host using the PID.
* `testspec service status`: Check if the service host is running, displaying its PID, port, and configuration.
* `testspec service open`: Open the local browser UI and pass a short-lived UI bootstrap token.

The `testspec gateway ...` command group may remain as a compatibility alias during the experiment branch, but new docs and implementation should prefer `testspec service ...`.

Service hosts are project-scoped. `service start` resolves the current TestSpec project root and records that identity next to the PID/port. `testspec run` does not need a hosted process; it calls the runtime service directly in the CLI process by default. If an interactive CLI or browser view chooses to attach to a running host, it may only reuse a host whose recorded project root matches the current resolved project.

Daemon lifecycle requirements:

* Detect stale PID files and remove them when the process is gone.
* Detect port conflicts and report the owning PID when possible.
* In `--daemon` mode, spawn with detached stdio and call `unref()`.
* Store PID, port, project root, and started-at time in global service state.

### Agent Runs
* `testspec run [prompt] [--prompt <text>] [--session-id <uuid>] [--agent <agent>] [--json]`: Dispatch a prompt to the master agent. If a session ID is not provided, a new session is initialized. The CLI constructs the runtime service in-process, subscribes to its event stream, and renders output directly.
* `testspec run -`: Read the prompt from stdin.
* `cat request.md | testspec run -`: Read a multiline or long prompt from stdin.
* `testspec chat [--session-id <uuid>]`: Open an interactive CLI conversation. Each submitted message becomes a new run in the same session, unless the previous run is still active.

Terminal output defaults to human-readable pretty rendering: assistant text, compact tool-call summaries, sub-agent activity summaries, errors, and final status. `--json` switches to machine-readable normalized events; `--raw-json` can be added later for raw Claude stream records if needed.

### Browser UI
* `testspec ui` is an alias for `testspec service open`.
* The service host serves the browser client at `http://127.0.0.1:<port>/`.
* Browser UI is local-only in v1 and uses the same runtime service methods as the CLI through a WebSocket/RPC adapter.

### Session Querying
* `testspec sessions list`: List active and historical sessions with metadata (session ID, agent, creation time, status, last message snippet).
* `testspec sessions show <session-id>`: Print the high-level dialogue messages (user turns, assistant replies, tool executions summary) for a specific session.
* `testspec sessions search <query>`: Full-text search across session message logs using SQLite queries.

### Skills & Prompts Editing
* `testspec skills edit <skill-id>`: Open the specified skill in the system's default editor (using the `$EDITOR` environment variable).
* `testspec prompt edit <prompt-id>`: Open system prompt templates for modification.

### Agent Configuration
* `testspec agents list`: List configured runtime agents and mark the current master.
* `testspec agents show <agent>`: Show one configured runtime agent.
* `testspec agents add <agent> --description <text> [--prompt <text> | --prompt-file <path>] [--master]`: Add or replace an agent. Inline prompt text is written to `testspec/agents/<agent>.md`.
* `testspec agents set <agent> [--description <text>] [--prompt <text> | --prompt-file <path>] [--master]`: Update an existing agent or create it when missing.
* `testspec agents master <agent>`: Set the master agent.
* `testspec agents remove <agent> --yes`: Remove a non-master agent.

### Configuration
* `testspec config set <key> <value>`: Set global configuration values.
* `testspec config get [key]`: Retrieve effective configuration.

---

## 3. Configuration System

### 3.1 Project-Level Configuration (`testspec/config.yaml`)
TestSpec already uses `testspec/config.yaml` for project configuration (`schema`, `context`, and `rules`). Gateway settings are added as a top-level `gateway:` section in that existing file rather than creating a parallel `testspec/gateway.yaml`.

Each repository/project can define its agent topology, workspace rules, and custom prompts:

```yaml
schema: testspec
context: |
  Project-specific testing context.

gateway:
  server:
    host: 127.0.0.1
    port: 18789
    dataDir: ~/.local/share/testspec/gateway

  claude:
    executable: claude
    defaultArgs:
      outputFormat: stream-json
      verbose: true
      includePartialMessages: true
      permissionMode: acceptEdits
      model: sonnet
      effort: high
    extraArgs: []

  workspace:
    cwd: .
    sharedDir: .testspec/shared
    runDir: .testspec/runs
    addDirs:
      - .
      - ../common-docs

  masterAgent: testspec-master

  agents:
    testspec-master:
      description: Main orchestrator agent responsible for parsing, routing, and compiling tasks.
      prompt: testspec/agents/master.md

    spec-reviewer:
      description: Responsible for reviewing spec requirements.
      prompt: testspec/agents/spec-reviewer.md

    case-writer:
      description: Responsible for writing test cases.
      prompt: testspec/agents/case-writer.md
```

Agent-level `cwd` and `addDirs` are intentionally not part of v1 config because Claude's inline `--agents` contract only supports agent description/prompt, and file-discovered agents do not provide a stable per-agent cwd contract. Enforceable filesystem access is configured at the run/workspace level through `gateway.workspace.cwd` and `gateway.workspace.addDirs`. If an agent needs to operate in a specific subtree, that is expressed as prompt guidance, not as a guaranteed runtime sandbox.

### 3.2 Global Config (`~/.config/testspec/config.json`)
Continues to serve machine-specific defaults, telemetry settings, and runtime service defaults.

### 3.3 Configuration Overrides and Precedence
Effective settings are resolved in order of decreasing precedence:
1. CLI arguments (e.g., `--agent`)
2. Project configuration (`testspec/config.yaml`)
3. Global configuration (`~/.config/testspec/config.json`)
4. Package defaults

---

## 4. Local Storage and Data Persistence

To combine structured local queries with workspace log files, the store utilizes a central SQLite Database alongside workspace folders for larger raw files.

### 4.1 SQLite Database (`gateway.db`)
Saved at `~/.local/share/testspec/gateway/gateway.db`.
To prevent global npm compilation/installation issues, `testspec` uses the **native `node:sqlite` module**. The gateway runtime targets Node.js >= 24.0.0 so users do not need to pass experimental Node flags for global CLI execution.

The database is initialized when the runtime service starts in either CLI or hosted mode with `CREATE TABLE IF NOT EXISTS` migrations. Because this is a local single-user tool, the store should enable WAL mode:

```sql
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 5000;
```

WAL keeps read APIs responsive while raw stream events are being written. `busy_timeout` prevents short write/read overlap from surfacing as immediate failures.

#### Schema Definitions:
```sql
-- Session metadata
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  agent TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'completed', 'failed', 'cancelled')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  metadata TEXT
);

-- Processed chat history
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  run_id TEXT,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
  content TEXT NOT NULL,
  agent_name TEXT,
  parent_agent_name TEXT,
  instance_id TEXT,
  raw_event_id INTEGER,
  tool_calls TEXT, -- JSON array of tool calls
  created_at INTEGER NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE
);

-- Raw event records (from stdout lines)
CREATE TABLE IF NOT EXISTS raw_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id TEXT NOT NULL,
  run_id TEXT,
  event_type TEXT NOT NULL,
  event_data TEXT NOT NULL, -- JSON event payload or raw string
  created_at INTEGER NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE
);

-- One session may have several runs when using resume.
CREATE TABLE IF NOT EXISTS runs (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  agent TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  cwd TEXT NOT NULL,
  prompt TEXT NOT NULL,
  process_id INTEGER,
  created_at INTEGER NOT NULL,
  started_at INTEGER,
  finished_at INTEGER,
  error TEXT,
  metadata TEXT,
  FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE
);

-- Normalized view of master/sub-agent execution derived from raw stream events.
CREATE TABLE IF NOT EXISTS agent_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  agent_name TEXT NOT NULL,
  parent_agent_name TEXT,
  event_kind TEXT NOT NULL CHECK (event_kind IN (
    'started',
    'message',
    'tool_call',
    'tool_result',
    'status',
    'completed',
    'failed',
    'cancelled'
  )),
  title TEXT,
  content TEXT,
  status TEXT,
  raw_event_id INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (run_id) REFERENCES runs (id) ON DELETE CASCADE,
  FOREIGN KEY (session_id) REFERENCES sessions (id) ON DELETE CASCADE,
  FOREIGN KEY (raw_event_id) REFERENCES raw_events (id) ON DELETE SET NULL
);
```

#### Search

First implementation can use `LIKE` for simplicity:

```sql
SELECT DISTINCT sessions.*
FROM sessions
JOIN messages ON messages.session_id = sessions.id
WHERE messages.content LIKE '%' || ? || '%'
ORDER BY sessions.updated_at DESC;
```

If search becomes slow on large histories, add an optional FTS5 table maintained by triggers:

```sql
CREATE VIRTUAL TABLE IF NOT EXISTS message_fts
USING fts5(session_id UNINDEXED, role UNINDEXED, content);
```

The store interface should hide whether search uses `LIKE` or FTS5 so the implementation can switch later.

### 4.2 Workspace File Storage
Run logs, outputs, and larger stdout buffers are recorded under:
* Project workspace: `.testspec/runs/<run-id>/`
  * `metadata.json`: Effective run metadata and resolved Claude arguments with secrets redacted.
  * `events.ndjson`: Raw stream lines and parse results for replay/debugging.
  * `stderr.log`: Raw stderr output from the spawned Claude process.
  * `workspace_diff.patch`: Git patch or copy of changes made by the runner (optional).

The global SQLite database is the query index; the project run directory is the human-inspectable audit trail.

### 4.3 StreamReducer / MessageAssembler

Claude `stream-json` emits low-level records: partial assistant text, complete assistant messages, tool uses, tool results, hook events, status updates, and occasional raw text. TestSpec must not expose the raw stream as the primary conversation history.

The `StreamReducer` consumes parsed raw events and produces stable projections:

* `messages`: clean user/assistant/system turns for `sessions show` and search.
* `agent_events`: master/sub-agent timeline records for CLI and browser monitoring.
* `runs.status`: queued/running/completed/failed/cancelled state.
* `raw_events`: complete audit trail for debugging and replay.

The reducer writes incrementally. User messages are inserted before run start. Assistant text deltas are buffered and flushed when the assistant turn completes; partial snapshots may be exposed to live clients but should not create duplicate persisted messages. Tool calls and tool results are paired by Claude event identifiers when available; unmatched records remain in `raw_events` and can still appear as agent timeline entries.

SQLite is a projection of what TestSpec observed. Claude Code also keeps its own session state. If a user resumes or mutates a Claude session outside TestSpec, the runtime service should mark the local session history as `partial` rather than pretending it is complete. A future reconciliation command may import Claude transcripts if Claude exposes a stable transcript API or documented local session format.

---

## 5. Claude CLI Integration Strategy

The `ClaudeCliRunner` is responsible for spawning Claude Code processes reliably.

### Spawn invocation parameters:
```bash
claude \
  --print \
  --output-format stream-json \
  --verbose \
  --include-partial-messages \
  --session-id <session-id> \
  --agent <master-agent> \
  --add-dir <runtime-dir> \
  --add-dir <workspace-dirs> \
  --system-prompt-file <runtime-dir>/prompts/system.md \
  --append-system-prompt-file <runtime-dir>/prompts/append.md
```

### Critical Spawn Handling Details:
1. **Verbose stream requirement**: `--output-format stream-json` must be paired with `--verbose` in the runner's default argument set. The config exposes `claude.defaultArgs.verbose`, but the runner should default it to true for stream-json even if omitted.
2. **Prompt files, not inline prompts**: The materializer writes rendered prompt files and the runner passes `--system-prompt-file` / `--append-system-prompt-file`. This avoids argv length limits and keeps run artifacts inspectable.
3. **Agent discovery from the launch cwd**: `--add-dir` grants file access but is not the discovery contract for project agents. Before launch, the materializer writes the complete team registry to `<selected-agent-workspace>/.claude/agents/`; Claude discovers it by walking from the process cwd. The per-run runtime copy remains an auditable snapshot. Missing generated agent definitions must produce a clear compatibility error.
4. **Partial messages**: `--include-partial-messages` is enabled by default for interactive CLI/browser streaming when `outputFormat` is `stream-json`. It may be disabled in config for lower event volume.
5. **Detached Spawning for Group Kill**: Spawning is done via `spawn(cmd, args, { cwd: gateway.workspace.cwd, detached: true })`. This runs the child process in its own process group on POSIX.
6. **Buffer Splitting**: Stream output on `stdout` must be accumulated in a line buffer. Output lines are delimited by `\n`. Each complete line is parsed as JSON, written to SQLite, mirrored to `events.ndjson`, passed through `StreamReducer`, and emitted to any connected clients.
7. **Robustness**: Any non-JSON output (e.g. CLI notifications, panic messages) is logged raw with `event_type = 'raw_text'`.
8. **No shell execution**: Use `spawn(executable, args, ...)`; do not build a command string.
9. **Platform-specific cancellation**: On POSIX, cancellation sends `SIGTERM` to `-child.pid` and then escalates to `SIGKILL` after a short timeout. On Windows, cancellation uses `taskkill /PID <pid> /T /F` to terminate the process tree. The runner must abstract this behind one cancellation API.

### Session Concurrency

The runtime service must enforce a per-session mutex. Claude Code persists local session state; two concurrent runs with the same `sessionId` can corrupt or lock that state. First version behavior:

* If a run for `sessionId` is already running, `runtime.sendMessage(...)` fails with a typed conflict error.
* `testspec run --session-id <id>` prints a readable conflict message and exits non-zero.
* The browser adapter maps the same conflict error to its RPC response. Queueing can be added later, but rejection is safer for the experiment branch.

---

## 6. Runtime Service Interface

The core contract is a TypeScript service interface. CLI commands instantiate and call this service directly. The browser UI uses a local adapter hosted by the same process because browser JavaScript cannot share memory with the Node runtime.

### Service Methods

```ts
interface TestSpecRuntimeService {
  sendMessage(input: SendMessageInput): Promise<RunHandle>;
  cancelRun(runId: string): Promise<void>;
  subscribe(filter: EventSubscriptionFilter, listener: RuntimeEventListener): Unsubscribe;

  listSessions(input?: ListSessionsInput): Promise<SessionSummary[]>;
  getSession(sessionId: string): Promise<SessionDetail>;
  getSessionMessages(sessionId: string): Promise<MessageRecord[]>;
  searchSessions(query: string): Promise<SessionSummary[]>;

  listRunEvents(runId: string): Promise<AgentEventRecord[]>;
  listSessionAgentEvents(sessionId: string): Promise<AgentEventRecord[]>;

  getEffectiveConfig(): Promise<ResolvedGatewayConfig>;
  updateConfig(patch: EditableGatewayConfigPatch): Promise<ResolvedGatewayConfig>;

  getSkill(skillId: string): Promise<SkillDocument>;
  updateSkill(skillId: string, document: SkillDocument): Promise<void>;
  getPrompt(promptId: string): Promise<PromptDocument>;
  updatePrompt(promptId: string, document: PromptDocument): Promise<void>;
}
```

`sendMessage` is the only entry point for user-to-master-agent interaction. A new prompt, an interactive chat message, and a browser chat send all call this method. The returned `RunHandle` includes `runId`, `sessionId`, initial status, and the selected master agent.

### Local Web Adapter

The browser adapter may expose WebSocket JSON-RPC messages or a small HTTP endpoint set internally, but that transport is not the product boundary. It is a bridge from browser JavaScript to `TestSpecRuntimeService`.

Preferred v1 browser transport:

```text
GET /health                 # unauthenticated readiness probe
GET /                       # static browser UI
GET /assets/*               # static browser assets
WS  /rpc                    # authenticated command + event channel
```

The WebSocket channel supports:

```json
{ "id": "1", "method": "sendMessage", "params": { "prompt": "Task details", "sessionId": "optional" } }
{ "id": "2", "method": "cancelRun", "params": { "runId": "run_uuid" } }
{ "id": "3", "method": "searchSessions", "params": { "query": "登录失败" } }
{ "method": "subscribe", "params": { "runId": "run_uuid" } }
```

Responses use the usual JSON-RPC-style `{ "id", "result" }` or `{ "id", "error" }` shape. Runtime events are pushed as notifications:

```json
{
  "method": "event",
  "params": {
    "type": "agent.event",
    "runId": "run_uuid",
    "sessionId": "session_uuid",
    "agentName": "spec-reviewer",
    "parentAgentName": "testspec-master",
    "eventKind": "tool_call",
    "title": "Read requirements",
    "content": "Reading testspec/changes/foo/analysis.md",
    "createdAt": 1760000000000
  }
}
```

If the first browser implementation uses `fetch()` instead of WebSocket for individual commands, it should still be treated as an adapter detail over the same service methods. Design and tests should target service behavior first, not REST routes.

### Browser Authentication

Authentication is only required for the local web adapter. CLI calls happen in-process and do not need bearer tokens.

The UI token is generated on first hosted-service startup and stored at:

```text
~/.local/share/testspec/gateway/token
```

Immediately after writing, the service host must call `chmod(tokenPath, 0o600)` on POSIX platforms. If the file already exists with broader permissions, startup should tighten it and warn only if chmod fails.

### Project Trust

Claude Code's non-interactive `--print` mode skips the interactive workspace trust dialog. Because TestSpec reads repo-local `testspec/config.yaml`, `testspec/skills/`, and `testspec/agents/`, running in an untrusted repository can execute prompt instructions supplied by that repository using the user's Claude credentials.

Before the first `testspec run`, `testspec chat`, or `service start` for a project root, TestSpec must require an explicit trust decision and store it in global service state:

```text
~/.local/share/testspec/gateway/trusted-projects.json
```

The trust record should include project root, a stable project identifier when available, trust timestamp, and TestSpec version. Non-interactive commands must fail with a clear message unless the user passes an explicit trust flag such as `--trust-project` or preconfigures trust. This mirrors the risk boundary that Claude's own interactive mode would normally present.

### Client Event Contract

The runtime service emits normalized events so both the CLI and browser UI can render the same run consistently:

```json
{
  "type": "agent.event",
  "runId": "run_uuid",
  "sessionId": "session_uuid",
  "agentName": "spec-reviewer",
  "parentAgentName": "testspec-master",
  "eventKind": "tool_call",
  "title": "Read requirements",
  "content": "Reading testspec/changes/foo/analysis.md",
  "createdAt": 1760000000000
}
```

The runner still persists raw Claude stream JSON. The orchestrator additionally maps recognized stream records into normalized `agent.event`, `message.delta`, `run.status`, and `error` events for adapters. Unknown stream records remain available in raw event views.

---

## 7. Skill and Prompt Materialization

To allow seamless skill editing and overlay:
* **内置 Skills**: Packaged inside the global node modules (`dist/skills/`).
* **全局 Overlays**: Saved at `~/.config/testspec/skills/`.
* **项目 Overlays**: Saved in local folder `testspec/skills/`.

Before launching Claude, the `Materializer` resolves overlays and builds a runtime skill/prompt view on disk. It writes an auditable copy under the per-run runtime directory and writes the complete agent registry under each generated agent workspace so Claude can discover delegated agents from the launch cwd. Supported delegated-agent settings (`model`, `permissionMode`, `effort`, and preloaded `skills`) are emitted as frontmatter. Assigned skills are preloaded and the Skill tool is disabled for that agent to prevent unassigned project skills from being selected dynamically. Prompt content is written to files and passed with `--system-prompt-file` and `--append-system-prompt-file`.

### Avoiding Workspace Pollution

Per-run snapshots stay under the data directory. Discovery files are written only inside TestSpec-managed agent workspaces (`<work-project>/agents/<agent>/.claude`), not into the user's source repository `.claude` directory:

```text
~/.local/share/testspec/gateway/runtime/<run-id>/
  .claude/
    agents/
      testspec-master.md
      spec-reviewer.md
      case-writer.md
    skills/
      <skill-id>/
        SKILL.md
  prompts/
    system.md
    append.md
  agents.json          # debug manifest of resolved agents, not passed inline
```

If Claude Code requires project-local `.claude/skills` for a specific feature, `testspec init` must append a managed `.gitignore` block:

```gitignore
# TestSpec runtime-generated Claude skills
.claude/skills/
```

The materializer must distinguish user-authored skills from generated runtime skills and must not delete user-authored files. Temporary runtime directories are safe to clean up after a run completes.

### Skill Edit Overlay Semantics

`testspec skills edit <skill-id>` edits overlay sources, not per-run generated files.

Resolution order:

1. Project overlay: `testspec/skills/<skill-id>/SKILL.md`
2. Global overlay: `~/.config/testspec/skills/<skill-id>/SKILL.md`
3. Packaged built-in: package `skills/<skill-id>/SKILL.md`

If the target exists only as a packaged built-in, `skills edit` copies it into the selected overlay scope first, then opens the overlay copy. Later runs prefer that overlay over the packaged version. Runtime files under `~/.local/share/testspec/gateway/runtime/<run-id>/` are regenerated every run and are never edited directly.

### Master Agent Prompt Requirements

Selecting a master agent with `--agent <name>` is not enough. The master agent's effective prompt must explicitly list available sub-agents and describe when to delegate to each one. The materializer should append a generated registry section to the append-system-prompt file:

```markdown
## Available Sub-Agents

- `spec-reviewer`: use for requirement/spec critique and ambiguity detection.
- `case-writer`: use for generating or updating test cases.

You are the master coordinator. Decompose work, delegate specialized subtasks when useful, reconcile results, and produce the final user-facing answer.
```

This section is generated from `testspec/config.yaml` so config and prompt remain synchronized.

---

## 8. JS Client and UI Layer

The client layer is shared JavaScript/TypeScript UI code for terminal and browser interaction. It is not a separate backend. The shared part owns event types, state reduction, formatting, and validation helpers; adapters connect that shared model to either the in-process runtime service or the browser RPC bridge.

```text
src/client/
  core/
    runtime-client.ts       # In-process service adapter for CLI
    browser-rpc-client.ts   # WebSocket/RPC adapter for browser UI
    event-types.ts          # Shared client event contracts
    session-model.ts        # Client-side normalization helpers
    config-model.ts         # Editable config forms and validation helpers
  cli/
    chat.ts                 # Interactive terminal chat
    run-stream.ts           # One-shot `testspec run` streaming renderer
    sessions.ts             # list/show/search rendering helpers
  web/
    index.html
    app.ts                  # Browser app shell
    api.ts                  # Browser adapter around core client
    styles.css
```

### Shared Core Client

The core client owns adapter-neutral behavior:

* Runtime event types and reducers.
* Session, run, agent activity, skill, prompt, and config view models.
* Pretty-print formatting for CLI output.
* Browser reconnect/resume behavior over the RPC adapter.
* Event normalization into a small client state model.

The CLI adapter calls `TestSpecRuntimeService` directly. The browser adapter uses the hosted service process's WebSocket/RPC channel and applies the same event reducer.

### CLI Interactive Client

The CLI client has two modes:

1. **One-shot streaming**: `testspec run "prompt"` starts a run and prints master-agent output as it arrives. Sub-agent activity is summarized inline and can be expanded with `--verbose-agents`.
2. **Interactive chat**: `testspec chat` keeps a session open. The user can send repeated messages to the master agent, cancel active work, switch display mode, and inspect sub-agent history without leaving the terminal.

CLI controls:

```text
/agents           Show current run's master/sub-agent activity
/records          Show persisted records for this session
/config           Print effective config
/cancel           Cancel active run
/new              Start a new session
/exit             Exit chat
```

The CLI renderer must not duplicate business logic. It subscribes to runtime service events, applies the shared state reducer, and renders:

* Master agent messages.
* Active run status.
* Sub-agent timeline.
* Tool call summaries.
* Errors and cancel state.

### Browser UI Client

The browser UI is a local operational console served by the service host. It is designed for repeated monitoring and configuration rather than marketing.

Primary views:

| View | Purpose |
|------|---------|
| Chat | Send messages to the master agent, stream responses, cancel active runs, resume sessions. |
| Agents | Show configured agents, master/sub-agent topology, current active work, and per-agent event timeline. |
| Runs | Inspect run status, cwd, prompt, resolved Claude args, stderr summary, and raw/normalized events. |
| Sessions | Search conversation records, open message history, compare runs inside one session. |
| Config | Edit service host, Claude, workspace, master, and agent settings with validation before save. |
| Skills & Prompts | View/edit effective skill and prompt overlays, preview generated master prompt. |

Chat layout:

```text
┌────────────────────────────────────────────────────────────────────┐
│ Top bar: service status | project | model | active session          │
├──────────────────────┬─────────────────────────────────────────────┤
│ Sessions             │ Conversation                                │
│ - current            │ master/user messages                         │
│ - recent             │ streaming response                           │
│ - search             │ prompt input + send/cancel                   │
├──────────────────────┼─────────────────────────────────────────────┤
│ Agent timeline       │ Run details / records / raw events           │
│ master               │ selected event payload                       │
│ spec-reviewer        │ stderr / files / errors                      │
│ case-writer          │                                             │
└──────────────────────┴─────────────────────────────────────────────┘
```

Configuration UI should edit structured fields rather than raw YAML by default. A raw YAML editor can exist as an advanced view, but the first screen should use forms for:

* Claude executable, model, effort, permission mode, extra args.
* Master agent selection and prompt paths.
* Agent definitions: name, description, prompt path/body.
* Workspace directories and run-level addDirs.
* Service host/port and data dir.

### Browser Auth Flow

`testspec service open` creates a short-lived UI bootstrap token and opens:

```text
http://127.0.0.1:<port>/?bootstrap=<one-time-token>
```

The browser exchanges the one-time token for a normal UI token scoped to local browser usage:

```text
WS /rpc method: ui.bootstrap
```

The returned token is stored in `sessionStorage`, not persistent local storage. The page then authenticates the WebSocket/RPC channel with that token.

### Static Asset Packaging

The UI should be plain TypeScript/JavaScript with minimal runtime dependencies. For the experiment branch, prefer browser-native ESM and a small build step over a full app framework:

```text
src/client/web/*.ts -> dist/client/web/*.js
src/client/web/index.html -> dist/client/web/index.html
src/client/web/styles.css -> dist/client/web/styles.css
```

If a bundler becomes necessary, use it only for the browser assets and keep the CLI/runtime dependency set small. The package `files` list must include the built web assets.

### Client-Side State Model

The browser and CLI should share these types:

```ts
type RunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

interface ClientRun {
  id: string;
  sessionId: string;
  agent: string;
  status: RunStatus;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
}

interface ClientAgentEvent {
  id?: number;
  runId: string;
  sessionId: string;
  agentName: string;
  parentAgentName?: string;
  eventKind:
    | 'started'
    | 'message'
    | 'tool_call'
    | 'tool_result'
    | 'status'
    | 'completed'
    | 'failed'
    | 'cancelled';
  title?: string;
  content?: string;
  createdAt: number;
}
```

The core client should support a reducer-style API so both renderers can consume identical updates:

```ts
client.onEvent((event) => state.apply(event));
```

---

## 9. Implementation Plan

### Phase 1: Config and Store
1. Extend existing `testspec/config.yaml` schema with a top-level `gateway:` section.
2. Raise `engines.node` to `>=24.0.0` for zero-flag `node:sqlite`.
3. Add startup capability check for `node:sqlite`.
4. Implement SQLite store with WAL, schema initialization, `runs`, `sessions`, `messages`, and `raw_events`.
5. Add `agent_events` normalization storage for master/sub-agent activity.
6. Implement `StreamReducer` / `MessageAssembler` for incremental `messages` and `agent_events` projections.
7. Implement workspace run directory management under `.testspec/runs/<run-id>/`.
8. Add project trust registry and first-run trust checks.

### Phase 2: Claude Runner
1. Implement `ClaudeCliRunner` with `spawn`, no shell, line-buffered stream parsing, stderr capture, and event persistence.
2. Include `--verbose` and configurable `--include-partial-messages` when using `stream-json`.
3. Use prompt file flags: `--system-prompt-file` and `--append-system-prompt-file`.
4. Materialize per-run `.claude/agents` and `.claude/skills` under the runtime directory.
5. Implement platform-specific cancellation: POSIX process group kill, Windows `taskkill /T /F`.
6. Add per-session conflict lock in the orchestrator.

### Phase 3: CLI and Service Host
1. Add `testspec run` as an in-process runtime service caller.
2. Add `testspec run --prompt`, `testspec run -`, stdin support, default pretty output, and `--json`.
3. Add `testspec service start/status/stop` and keep `testspec gateway ...` as an experiment-branch compatibility alias if needed.
4. Add stale PID handling, port conflict handling, daemon detach/unref, and project identity checks.
5. Add local browser WebSocket/RPC adapter and runtime event bridge.
6. Add token generation, `0o600` permissions, local UI auth, and UI bootstrap token exchange.
7. Add `testspec chat`, `testspec ui`, and `testspec service open`.

### Phase 4: Agent/Skill/Prompt UX
1. Add file-based agent materialization from `gateway.agents`.
2. Generate master prompt sub-agent registry section.
3. Add overlay-based `testspec skills edit`, `testspec prompt edit`, and effective prompt inspection.
4. Add cleanup strategy for runtime materialized files.
5. Add CLI and browser UI controls for configuring agents and selecting the master agent.

### Phase 5: JS Client and Browser UI
1. Add shared `src/client/core` event/state SDK.
2. Implement CLI streaming and interactive chat renderers on top of the in-process runtime service adapter.
3. Implement browser UI with Chat, Agents, Runs, Sessions, Config, and Skills/Prompts views.
4. Serve static web assets from the service host.
5. Add one-time browser bootstrap token flow.

### Phase 6: Session Query
1. Add `testspec sessions list/show/search`.
2. Start with SQL `LIKE` search.
3. Add optional FTS5 if history size justifies it.
