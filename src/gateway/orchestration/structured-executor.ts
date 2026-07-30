import * as path from 'node:path';
import type { z } from 'zod';

import { GatewayRunController, type GatewayRunControllerResult } from '../orchestrator/index.js';
import { GatewaySqliteStore } from '../store/index.js';
import { extractText, isRecord } from '../stream/text.js';

export class StructuredExecutionError extends Error {
  constructor(message: string, readonly result: GatewayRunControllerResult) {
    super(message);
    this.name = 'StructuredExecutionError';
  }
}

export class StructuredClaudeExecutor {
  constructor(private readonly controller = new GatewayRunController()) {}

  async execute<T>(request: {
    projectRoot: string;
    prompt: string;
    agent: string;
    sessionId: string;
    schema: z.ZodType<T>;
    jsonSchema: Record<string, unknown>;
    trustProject?: boolean;
    runId?: string;
  }): Promise<{ value: T; run: GatewayRunControllerResult }> {
    const run = await this.controller.run({
      projectRoot: request.projectRoot,
      prompt: request.prompt,
      agent: request.agent,
      sessionId: request.sessionId,
      jsonSchema: request.jsonSchema,
      trustProject: request.trustProject,
      runId: request.runId,
    });
    if (run.status !== 'completed') {
      throw new StructuredExecutionError(run.error ?? `Structured run ${run.runId} ${run.status}`, run);
    }

    const store = new GatewaySqliteStore(path.join(run.config.server.dataDir, 'gateway.db'));
    try {
      const candidates: unknown[] = [];
      for (const event of store.listRawEvents({ runId: run.runId }).reverse()) {
        candidates.push(...structuredCandidates(event.eventData));
      }
      for (const message of store.listMessages(run.sessionId).filter((entry) => entry.runId === run.runId).reverse()) {
        candidates.push(message.content);
      }
      for (const candidate of candidates) {
        const parsed = request.schema.safeParse(normalizeCandidate(candidate));
        if (parsed.success) {
          return { value: parsed.data, run };
        }
      }
      const error = `Run ${run.runId} did not produce a valid structured result.`;
      store.markRunFinished(run.runId, 'failed', error);
      store.updateSessionStatus(run.sessionId, 'failed');
      throw new StructuredExecutionError(error, { ...run, status: 'failed', error });
    } finally {
      store.close();
    }
  }

  cancelRun(runId: string): Promise<boolean> {
    return this.controller.cancelRun(runId);
  }
}

function structuredCandidates(value: unknown): unknown[] {
  if (!isRecord(value)) {
    return [value];
  }
  const candidates: unknown[] = [];
  for (const key of ['structured_output', 'structuredOutput', 'output', 'result']) {
    if (value[key] !== undefined) {
      candidates.push(value[key]);
    }
  }
  const text = extractText(value);
  if (text) {
    candidates.push(text);
  }
  return candidates;
}

function normalizeCandidate(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return value;
      }
    }
    return value;
  }
}
