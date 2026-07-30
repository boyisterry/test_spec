import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';

import { OrchestrationFileMirror } from './file-mirror.js';
import {
  AGENT_STEP_RESULT_JSON_SCHEMA,
  AgentStepResultSchema,
  type AgentStepResult,
} from './protocol.js';
import { StructuredClaudeExecutor } from './structured-executor.js';
import type { OrchestrationGoalRecord, OrchestrationStepRecord, StepAttemptRecord } from './types.js';

export interface AgentDispatchResult {
  result: AgentStepResult;
  runId: string;
  sessionId: string;
  resultPath: string;
}

export class AgentDispatcher {
  private readonly activeRunsByGoal = new Map<string, Set<string>>();
  constructor(
    private readonly executor = new StructuredClaudeExecutor(),
    private readonly mirror = new OrchestrationFileMirror()
  ) {}

  async dispatch(goal: OrchestrationGoalRecord, step: OrchestrationStepRecord, attempt: StepAttemptRecord): Promise<AgentDispatchResult> {
    const attemptRoot = path.join(
      this.mirror.goalRoot(goal.workDir, goal.id),
      'steps', step.id, `attempt-${String(attempt.attempt).padStart(3, '0')}`
    );
    await fs.mkdir(attemptRoot, { recursive: true });
    const inputPath = path.join(attemptRoot, 'input.json');
    const resultPath = path.join(attemptRoot, 'result.json');
    await fs.writeFile(inputPath, `${JSON.stringify({ goal, step, attempt }, null, 2)}\n`, 'utf-8');
    const sessionId = randomUUID();
    const runId = randomUUID();
    const activeRuns = this.activeRunsByGoal.get(goal.id) ?? new Set<string>();
    activeRuns.add(runId);
    this.activeRunsByGoal.set(goal.id, activeRuns);
    const prompt = buildStepPrompt(goal, step, attempt, inputPath, resultPath);
    const execution = await this.executor.execute({
      projectRoot: goal.projectRoot, prompt, agent: step.agent, sessionId, runId,
      schema: AgentStepResultSchema, jsonSchema: AGENT_STEP_RESULT_JSON_SCHEMA, trustProject: true,
    }).finally(() => {
      activeRuns.delete(runId);
      if (activeRuns.size === 0) this.activeRunsByGoal.delete(goal.id);
    });
    const result = execution.value;
    if (result.goalId !== goal.id || result.stepId !== step.id || result.attemptId !== attempt.id) {
      throw new Error(`Agent result identity mismatch for attempt ${attempt.id}`);
    }
    await fs.writeFile(resultPath, `${JSON.stringify(result, null, 2)}\n`, 'utf-8');
    return { result, runId: execution.run.runId, sessionId, resultPath };
  }

  async cancelGoal(goalId: string): Promise<number> {
    const runIds = [...(this.activeRunsByGoal.get(goalId) ?? [])];
    const cancelled = await Promise.all(runIds.map((runId) => this.executor.cancelRun(runId)));
    return cancelled.filter(Boolean).length;
  }
}

function buildStepPrompt(
  goal: OrchestrationGoalRecord,
  step: OrchestrationStepRecord,
  attempt: StepAttemptRecord,
  inputPath: string,
  resultPath: string
): string {
  return `You are executing one TestSpec orchestration step as \`${step.agent}\`.

Goal: ${goal.objective}
Goal ID: ${goal.id}
Step ID: ${step.id}
Attempt ID: ${attempt.id}
Logical agent workspace: ${path.join(goal.workDir, 'agents', step.agent)}
Structured input: ${inputPath}
Result mirror path: ${resultPath}

Objective:
${step.objective}

Inputs:
${step.inputs.map((item) => `- ${item}`).join('\n') || '- none'}

Expected outputs:
${step.expectedOutputs.map((item) => `- ${item}`).join('\n') || '- none'}

Completion criteria:
${step.completionCriteria.map((item) => `- ${item}`).join('\n') || '- none'}

Read your generated responsibility and preloaded skills before working. Perform only this step. Your final response must be the structured AgentStepResult selected by the provided JSON schema. Do not wrap it in Markdown. Use the exact goalId, stepId, and attemptId above. For review or gate steps, set gateDecision explicitly to pass, rework, or blocked; never imply a gate decision only in prose.`;
}
