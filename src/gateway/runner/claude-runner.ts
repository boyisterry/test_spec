import { spawn, type ChildProcess } from 'node:child_process';

import { appendRunEvent, appendRunStderr, type GatewayRunFilePaths } from '../runtime/run-files.js';
import { StreamReducer } from '../reducer/stream-reducer.js';
import type { GatewaySqliteStore } from '../store/sqlite-store.js';
import { terminateProcessTree } from './process-tree.js';

export interface ClaudeRunnerRequest {
  executable: string;
  sessionId: string;
  resumeSession?: boolean;
  runId: string;
  agent: string;
  cwd: string;
  prompt: string;
  addDirs: string[];
  runtimeDir?: string;
  systemPromptFile?: string;
  appendSystemPromptFile?: string;
  outputFormat?: 'text' | 'json' | 'stream-json';
  verbose?: boolean;
  includePartialMessages?: boolean;
  permissionMode?: string;
  model?: string;
  effort?: string;
  jsonSchema?: Record<string, unknown>;
  extraArgs?: string[];
  store: GatewaySqliteStore;
  runFiles: GatewayRunFilePaths;
  onStarted?: (processId: number | undefined, startedAt: number) => void;
  onEvent?: (event: ClaudeRunnerStreamEvent) => void;
}

export interface ClaudeRunnerResult {
  status: 'completed' | 'failed' | 'cancelled';
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  error?: string;
}

export interface ClaudeRunnerStreamEvent {
  rawEventId: number;
  eventType: string;
  eventData: unknown;
  createdAt: number;
}

interface ActiveRun {
  child: ChildProcess;
}

export class ClaudeAddDirCompatibilityError extends Error {
  constructor(agentDir: string, stderr: string) {
    const excerpt = stderr.trim().split(/\r?\n/).slice(0, 6).join('\n');
    super(
      `Claude Code could not discover the generated TestSpec agent definition in ${agentDir}. ` +
      'Rebuild the agent workspace or configure a compatible Claude executable.' +
      (excerpt ? `\nClaude stderr:\n${excerpt}` : '')
    );
    this.name = 'ClaudeAddDirCompatibilityError';
  }
}

function pushOption(args: string[], flag: string, value: string | undefined): void {
  if (value !== undefined && value.length > 0) {
    args.push(flag, value);
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values.filter((value) => value.length > 0))];
}

function appendBounded(buffer: string, chunk: string, maxLength = 16_384): string {
  const next = buffer + chunk;
  return next.length > maxLength ? next.slice(next.length - maxLength) : next;
}

function detectAddDirCompatibilityError(request: ClaudeRunnerRequest, stderr: string): ClaudeAddDirCompatibilityError | undefined {
  if (stderr.trim().length === 0) {
    return undefined;
  }

  const normalized = stderr.toLowerCase();
  const indicatesMissingRuntimeAgent =
    normalized.includes('agent') &&
    (normalized.includes('not found') ||
      normalized.includes('unknown') ||
      normalized.includes('could not find') ||
      normalized.includes('no such agent') ||
      normalized.includes('does not exist')) &&
    normalized.includes(request.agent.toLowerCase());
  const indicatesAddDirUnsupported =
    normalized.includes('add-dir') &&
    (normalized.includes('unknown option') ||
      normalized.includes('unrecognized option') ||
      normalized.includes('unexpected argument') ||
      normalized.includes('not supported') ||
      normalized.includes('invalid option'));
  const indicatesRuntimeDiscoveryFailure =
    normalized.includes('.claude') &&
    (normalized.includes('not found') ||
      normalized.includes('could not discover') ||
      normalized.includes('failed to discover'));

  return indicatesMissingRuntimeAgent || indicatesAddDirUnsupported || indicatesRuntimeDiscoveryFailure
    ? new ClaudeAddDirCompatibilityError(`${request.cwd}/.claude/agents`, stderr)
    : undefined;
}

function buildFailureMessage(
  request: ClaudeRunnerRequest,
  exitCode: number | null,
  signal: NodeJS.Signals | null,
  stderr: string
): string {
  const compatibilityError = detectAddDirCompatibilityError(request, stderr);
  if (compatibilityError) {
    return compatibilityError.message;
  }
  return `Claude exited with ${signal ? `signal ${signal}` : `code ${exitCode}`}`;
}

export function buildClaudeArgs(request: ClaudeRunnerRequest): string[] {
  const outputFormat = request.outputFormat ?? 'stream-json';
  const args = ['--print', '--output-format', outputFormat];

  if (request.verbose ?? outputFormat === 'stream-json') {
    args.push('--verbose');
  }
  if ((request.includePartialMessages ?? true) && outputFormat === 'stream-json') {
    args.push('--include-partial-messages');
  }

  if (request.resumeSession) {
    args.push('--resume', request.sessionId);
  } else {
    args.push('--session-id', request.sessionId);
  }
  args.push('--agent', request.agent);

  for (const dir of unique([request.runtimeDir, ...request.addDirs].filter(Boolean) as string[])) {
    args.push('--add-dir', dir);
  }

  pushOption(args, '--system-prompt-file', request.systemPromptFile);
  pushOption(args, '--append-system-prompt-file', request.appendSystemPromptFile);
  pushOption(args, '--permission-mode', request.permissionMode);
  pushOption(args, '--model', request.model);
  pushOption(args, '--effort', request.effort);
  if (request.jsonSchema) {
    args.push('--json-schema', JSON.stringify(request.jsonSchema));
  }

  args.push(...(request.extraArgs ?? []));
  args.push(request.prompt);
  return args;
}

export class ClaudeCliRunner {
  private readonly activeRuns = new Map<string, ActiveRun>();
  private readonly pendingRunIds = new Set<string>();
  private readonly cancelledRunIds = new Set<string>();

  async run(request: ClaudeRunnerRequest): Promise<ClaudeRunnerResult> {
    const args = buildClaudeArgs(request);
    const reducer = new StreamReducer({
      store: request.store,
      sessionId: request.sessionId,
      runId: request.runId,
      masterAgent: request.agent,
      initialUserContent: request.prompt,
    });

    return new Promise<ClaudeRunnerResult>((resolve, reject) => {
      const child = spawn(request.executable, args, {
        cwd: request.cwd,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      let stdoutBuffer = '';
      let stderrBuffer = '';
      let settled = false;
      let outputQueue = Promise.resolve();

      const enqueueLine = (line: string): void => {
        outputQueue = outputQueue.then(() => this.handleStdoutLine(request, reducer, line));
      };

      const flushStdoutBuffer = (): void => {
        if (stdoutBuffer.trim().length > 0) {
          enqueueLine(stdoutBuffer.trimEnd());
          stdoutBuffer = '';
        }
      };

      const cleanup = (): void => {
        settled = true;
        this.pendingRunIds.delete(request.runId);
        this.cancelledRunIds.delete(request.runId);
        this.activeRuns.delete(request.runId);
        reducer.flushAssistant();
      };

      const settle = (result: ClaudeRunnerResult): void => {
        if (settled) {
          return;
        }
        cleanup();
        resolve(result);
      };

      this.pendingRunIds.add(request.runId);
      child.on('error', (error) => {
        if (settled) {
          return;
        }
        settled = true;
        flushStdoutBuffer();
        void outputQueue.then(() => {
          reducer.finalizeActiveAgents('failed');
          request.store.markRunFinished(request.runId, 'failed', error.message);
          cleanup();
          reject(error);
        }).catch((queueError) => {
          cleanup();
          reject(queueError);
        });
      });

      child.stdout?.setEncoding('utf-8');
      child.stdout?.on('data', (chunk: string) => {
        stdoutBuffer += chunk;
        let newlineIndex = stdoutBuffer.indexOf('\n');
        while (newlineIndex !== -1) {
          const line = stdoutBuffer.slice(0, newlineIndex).trimEnd();
          stdoutBuffer = stdoutBuffer.slice(newlineIndex + 1);
          enqueueLine(line);
          newlineIndex = stdoutBuffer.indexOf('\n');
        }
      });

      child.stderr?.setEncoding('utf-8');
      child.stderr?.on('data', (chunk: string) => {
        stderrBuffer = appendBounded(stderrBuffer, chunk);
        void appendRunStderr(request.runFiles, chunk);
      });

      child.on('spawn', () => {
        this.activeRuns.set(request.runId, { child });
        const startedAt = Date.now();
        request.store.markRunStarted(request.runId, child.pid, startedAt);
        request.onStarted?.(child.pid, startedAt);
        if (child.pid && this.cancelledRunIds.has(request.runId)) {
          void terminateProcessTree(child.pid);
        }
      });

      child.on('close', (exitCode, signal) => {
        if (settled) {
          return;
        }
        flushStdoutBuffer();

        void outputQueue.then(() => {
          const wasCancelled = this.cancelledRunIds.has(request.runId);
          const status = wasCancelled ? 'cancelled' : exitCode === 0 ? 'completed' : 'failed';
          const error = status === 'failed' ? buildFailureMessage(request, exitCode, signal, stderrBuffer) : undefined;
          reducer.finalizeActiveAgents(status === 'completed' ? 'failed' : status);
          request.store.markRunFinished(
            request.runId,
            status,
            error
          );
          settle({ status, exitCode, signal, error });
        }).catch((error) => {
          if (!settled) {
            cleanup();
            reject(error);
          }
        });
      });
    });
  }

  async cancel(runId: string): Promise<boolean> {
    const active = this.activeRuns.get(runId);
    const isKnownRun = this.pendingRunIds.has(runId) || Boolean(active);
    if (!isKnownRun) {
      return false;
    }
    this.cancelledRunIds.add(runId);
    if (!active?.child.pid) {
      return true;
    }
    await terminateProcessTree(active.child.pid);
    return true;
  }

  private async handleStdoutLine(
    request: ClaudeRunnerRequest,
    reducer: StreamReducer,
    line: string
  ): Promise<void> {
    if (line.length === 0) {
      return;
    }

    let eventData: unknown = line;
    let eventType = 'raw_text';
    try {
      eventData = JSON.parse(line);
      if (typeof eventData === 'object' && eventData !== null && 'type' in eventData) {
        eventType = String((eventData as { type: unknown }).type);
      } else {
        eventType = 'json';
      }
    } catch {
      eventType = 'raw_text';
    }

    const createdAt = Date.now();
    const rawEventId = request.store.insertRawEvent({
      sessionId: request.sessionId,
      runId: request.runId,
      eventType,
      eventData,
      createdAt,
    });
    request.onEvent?.({
      rawEventId,
      eventType,
      eventData,
      createdAt,
    });
    await appendRunEvent(request.runFiles, {
      rawEventId,
      eventType,
      eventData,
      createdAt,
    });
    reducer.handleEvent(eventData, rawEventId, createdAt);
  }
}
