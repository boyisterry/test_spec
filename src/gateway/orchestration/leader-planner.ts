import { randomUUID } from 'node:crypto';

import {
  LEADER_PLAN_UPDATE_JSON_SCHEMA,
  LeaderPlanUpdateSchema,
  type LeaderPlanUpdate,
} from './protocol.js';
import { StructuredClaudeExecutor } from './structured-executor.js';
import type { GoalSnapshot } from './types.js';

export class LeaderPlanner {
  private readonly activeRunsByGoal = new Map<string, string>();
  constructor(private readonly executor = new StructuredClaudeExecutor()) {}

  async updatePlan(snapshot: GoalSnapshot, reason: string): Promise<LeaderPlanUpdate> {
    const sessionId = snapshot.goal.leaderSessionId ?? snapshot.goal.id;
    const runId = randomUUID();
    this.activeRunsByGoal.set(snapshot.goal.id, runId);
    const execution = await this.executor.execute({
      projectRoot: snapshot.goal.projectRoot,
      prompt: buildLeaderPrompt(snapshot, reason),
      agent: snapshot.goal.leaderAgent,
      sessionId,
      schema: LeaderPlanUpdateSchema,
      jsonSchema: LEADER_PLAN_UPDATE_JSON_SCHEMA,
      trustProject: true,
      runId,
    }).finally(() => this.activeRunsByGoal.delete(snapshot.goal.id));
    const update = execution.value;
    if (update.goalId !== snapshot.goal.id) {
      throw new Error(`Leader returned goal ${update.goalId}, expected ${snapshot.goal.id}`);
    }
    if (update.planRevision !== snapshot.goal.planRevision + 1) {
      throw new Error(`Leader plan revision must be ${snapshot.goal.planRevision + 1}, received ${update.planRevision}`);
    }
    return update;
  }

  async cancelGoal(goalId: string): Promise<number> {
    const runId = this.activeRunsByGoal.get(goalId);
    return runId && await this.executor.cancelRun(runId) ? 1 : 0;
  }
}

function buildLeaderPrompt(snapshot: GoalSnapshot, reason: string): string {
  return `You are updating a persisted TestSpec goal plan.

Reason for planning: ${reason}

Current goal snapshot:
${JSON.stringify(snapshot, null, 2)}

Return exactly one LeaderPlanUpdate matching the provided JSON schema.

In goal mode, do not invoke sub-agents yourself. The TestSpec OrchestrationEngine dispatches every plan step as an independent agent process. Your responsibility is to assess completion, add/update/cancel steps, route findings, request gates, and choose the next action. You may request completion, but only the engine can mark the goal completed.`;
}
