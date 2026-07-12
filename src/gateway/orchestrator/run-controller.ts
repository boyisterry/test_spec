import { randomUUID } from 'node:crypto';
import * as path from 'node:path';

import { assertGatewaySharedDirConfigured, loadGatewayConfig, type ResolvedGatewayConfig } from '../config/index.js';
import { materializeGatewayRuntime } from '../materializer/index.js';
import { FileChangeTracker } from '../runtime/index.js';
import { createRunFilePaths, writeRunMetadata } from '../runtime/index.js';
import { ClaudeCliRunner, type ClaudeRunnerStreamEvent } from '../runner/index.js';
import { assertNodeSqliteAvailable } from '../store/sqlite-capability.js';
import type { GatewaySqliteStore } from '../store/sqlite-store.js';
import type { GatewayFileChangeRecord } from '../store/types.js';
import { ProjectTrustRegistry } from '../trust/index.js';
import { acquireGatewaySessionLock, type GatewaySessionLock } from './session-lock.js';

export class ProjectTrustRequiredError extends Error {
  constructor(projectRoot: string) {
    super(`Project is not trusted for TestSpec runtime execution: ${projectRoot}`);
    this.name = 'ProjectTrustRequiredError';
  }
}

export interface GatewayRunControllerRequest {
  projectRoot: string;
  prompt: string;
  runId?: string;
  sessionId?: string;
  agent?: string;
  trustProject?: boolean;
  isCancelled?: (runId: string) => boolean;
  onStarted?: (started: { runId: string; sessionId: string; agent: string; processId?: number; startedAt: number }) => void;
  onEvent?: (event: ClaudeRunnerStreamEvent) => void;
  onFileChanges?: (changes: GatewayFileChangeRecord[]) => void;
}

export interface GatewayRunControllerResult {
  sessionId: string;
  runId: string;
  agent: string;
  status: 'completed' | 'failed' | 'cancelled';
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  error?: string;
  config: ResolvedGatewayConfig;
}

export class GatewayRunController {
  private readonly runner: ClaudeCliRunner;

  constructor(runner = new ClaudeCliRunner()) {
    this.runner = runner;
  }

  async run(request: GatewayRunControllerRequest): Promise<GatewayRunControllerResult> {
    await assertNodeSqliteAvailable();

    const projectRoot = path.resolve(request.projectRoot);
    const config = loadGatewayConfig(projectRoot);
    assertGatewaySharedDirConfigured(config);
    const trustRegistry = new ProjectTrustRegistry(config.server.dataDir);

    if (request.trustProject) {
      trustRegistry.trust(projectRoot);
    }
    if (!trustRegistry.isTrusted(projectRoot)) {
      throw new ProjectTrustRequiredError(projectRoot);
    }

    const sessionId = request.sessionId ?? randomUUID();
    const runId = request.runId ?? randomUUID();
    const agent = request.agent ?? config.masterAgent;
    const agentConfig = config.agents[agent];
    if (!agentConfig) {
      const availableAgents = Object.keys(config.agents).sort().join(', ') || '(none)';
      throw new Error(`Gateway agent "${agent}" is not configured. Available agents: ${availableAgents}`);
    }
    const agentArgs = agentConfig.args ?? {};
    const now = Date.now();
    let sessionLock: GatewaySessionLock | undefined;
    let store: GatewaySqliteStore | undefined;
    let fileTracker: FileChangeTracker | undefined;

    try {
      sessionLock = acquireGatewaySessionLock(config.server.dataDir, sessionId);
      const { GatewaySqliteStore } = await import('../store/sqlite-store.js');
      store = new GatewaySqliteStore(path.join(config.server.dataDir, 'gateway.db'));
      const shouldResumeSession = Boolean(store.getSession(sessionId));

      store.createSession({
        id: sessionId,
        agent,
        status: 'running',
        createdAt: now,
        updatedAt: now,
        metadata: {
          activeProject: config.activeProject,
          workProjectRoot: config.activeWorkProject?.rootDir ?? config.workspace.sharedDir,
        },
      });
      store.createRun({
        id: runId,
        sessionId,
        agent,
        status: 'queued',
        cwd: config.agentWorkspaces[agent] ?? config.workspace.cwd,
        prompt: request.prompt,
        createdAt: now,
      });
      store.insertMessage({
        sessionId,
        role: 'user',
        content: request.prompt,
        createdAt: now,
      });

      const runFiles = await createRunFilePaths(config.workspace.runDir, runId);
      const runtime = await materializeGatewayRuntime(config, runId);
      await writeRunMetadata(runFiles, {
        runId,
        sessionId,
        agent,
        projectRoot,
        cwd: config.agentWorkspaces[agent] ?? config.workspace.cwd,
        prompt: request.prompt,
        runtimeRoot: runtime.runtimeRoot,
      });

      if (request.isCancelled?.(runId)) {
        store.markRunFinished(runId, 'cancelled', undefined);
        store.updateSessionStatus(sessionId, 'cancelled');
        return {
          sessionId,
          runId,
          agent,
          status: 'cancelled',
          exitCode: null,
          signal: null,
          config,
        };
      }

      fileTracker = await FileChangeTracker.create({
        store,
        runId,
        sessionId,
        roots: [config.workspace.sharedDir, ...config.workspace.addDirs],
        ignoredRoots: [
          config.server.dataDir,
          config.workspace.runDir,
          runtime.runtimeRoot,
          runFiles.runRoot,
        ],
        onChanges: request.onFileChanges,
      });
      fileTracker.start();

      const result = await this.runner.run({
        executable: config.claude.executable,
        sessionId,
        resumeSession: shouldResumeSession,
        runId,
        agent,
        cwd: config.agentWorkspaces[agent] ?? config.workspace.cwd,
        prompt: request.prompt,
        addDirs: [config.workspace.sharedDir, ...config.workspace.addDirs],
        runtimeDir: runtime.runtimeRoot,
        systemPromptFile: runtime.systemPromptPath,
        appendSystemPromptFile: runtime.appendPromptPath,
        outputFormat: agentArgs.outputFormat ?? config.claude.defaultArgs.outputFormat,
        verbose: agentArgs.verbose ?? config.claude.defaultArgs.verbose,
        includePartialMessages: agentArgs.includePartialMessages ?? config.claude.defaultArgs.includePartialMessages,
        permissionMode: agentArgs.permissionMode ?? config.claude.defaultArgs.permissionMode,
        model: agentArgs.model ?? config.claude.defaultArgs.model,
        effort: agentArgs.effort ?? config.claude.defaultArgs.effort,
        extraArgs: [...config.claude.extraArgs, ...(agentArgs.extraArgs ?? [])],
        store,
        runFiles,
        onStarted: (processId, startedAt) => request.onStarted?.({
          runId,
          sessionId,
          agent,
          processId,
          startedAt,
        }),
        onEvent: request.onEvent,
      });

      const status = result.status;
      store.updateSessionStatus(sessionId, status);
      return {
        sessionId,
        runId,
        agent,
        status,
        exitCode: result.exitCode,
        signal: result.signal,
        error: result.error,
        config,
      };
    } catch (error) {
      if (store) {
        store.markRunFinished(runId, 'failed', (error as Error).message);
        store.updateSessionStatus(sessionId, 'failed');
      }
      throw error;
    } finally {
      await fileTracker?.stop();
      sessionLock?.release();
      store?.close();
    }
  }

  async cancelRun(runId: string): Promise<boolean> {
    return this.runner.cancel(runId);
  }
}
