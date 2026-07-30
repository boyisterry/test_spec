import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  OrchestrationEngine,
  OrchestrationSqliteStore,
  type AgentDispatchResult,
  type AgentStepResult,
  type GoalPlanner,
  type GoalSnapshot,
  type LeaderPlanUpdate,
  type OrchestrationGoalRecord,
  type OrchestrationStepRecord,
  type StepAttemptRecord,
  type StepDispatcher,
} from '../../src/gateway/orchestration/index.js';

class SequencePlanner implements GoalPlanner {
  constructor(private readonly updates: Array<(snapshot: GoalSnapshot) => LeaderPlanUpdate>) {}

  async updatePlan(snapshot: GoalSnapshot): Promise<LeaderPlanUpdate> {
    const next = this.updates.shift();
    if (!next) throw new Error('Unexpected leader planning request');
    return next(snapshot);
  }
}

class FakeDispatcher implements StepDispatcher {
  readonly attempts: Array<{ stepId: string; attempt: number }> = [];
  private reviewCount = 0;

  constructor(private readonly reworkOnce = false) {}

  async dispatch(
    goal: OrchestrationGoalRecord,
    step: OrchestrationStepRecord,
    attempt: StepAttemptRecord
  ): Promise<AgentDispatchResult> {
    this.attempts.push({ stepId: step.id, attempt: attempt.attempt });
    let result: AgentStepResult;
    if (step.phase === 'final_review') {
      this.reviewCount += 1;
      const rework = this.reworkOnce && this.reviewCount === 1;
      result = {
        schemaVersion: 1, goalId: goal.id, stepId: step.id, attemptId: attempt.id,
        status: 'completed', summary: rework ? 'Required output needs correction.' : 'All final checks passed.',
        artifacts: [], completionEvidence: ['Artifacts and completion criteria checked.'], recommendedNextSteps: [],
        gateDecision: rework ? 'rework' : 'pass',
        findings: rework ? [{
          id: 'finding-output', severity: 'major', title: 'Incomplete output',
          details: 'The analysis output must be revised.', targetStepId: 'analysis-1',
        }] : [],
      };
    } else {
      const agentRoot = path.join(goal.workDir, 'agents', step.agent);
      fs.mkdirSync(agentRoot, { recursive: true });
      fs.writeFileSync(path.join(agentRoot, 'analysis.md'), `attempt ${attempt.attempt}\n`);
      result = {
        schemaVersion: 1, goalId: goal.id, stepId: step.id, attemptId: attempt.id,
        status: 'completed', summary: 'Analysis delivered.',
        artifacts: [{ path: 'analysis.md', kind: attempt.attempt === 1 ? 'created' : 'modified' }],
        findings: [], completionEvidence: ['analysis.md'], recommendedNextSteps: [], gateDecision: null,
      };
    }
    return { result, runId: `run-${attempt.id}`, sessionId: `session-${attempt.id}`, resultPath: '/tmp/result.json' };
  }
}

class MissingArtifactDispatcher implements StepDispatcher {
  calls = 0;

  async dispatch(goal: OrchestrationGoalRecord, step: OrchestrationStepRecord, attempt: StepAttemptRecord): Promise<AgentDispatchResult> {
    this.calls += 1;
    return {
      runId: `run-${attempt.id}`, sessionId: `session-${attempt.id}`, resultPath: '/tmp/missing-result.json',
      result: {
        schemaVersion: 1, goalId: goal.id, stepId: step.id, attemptId: attempt.id,
        status: 'completed', summary: 'Claims completion without writing the file.',
        artifacts: [{ path: 'missing.md', kind: 'created' }], findings: [],
        completionEvidence: ['unsupported claim'], recommendedNextSteps: [], gateDecision: null,
      },
    };
  }
}

function initialPlan(snapshot: GoalSnapshot): LeaderPlanUpdate {
  return {
    schemaVersion: 1, goalId: snapshot.goal.id, planRevision: snapshot.goal.planRevision + 1,
    phase: 'analysis', assessment: 'Analyze before final review.', completedStepIds: [],
    planChanges: [{
      op: 'add', stepId: 'analysis-1', agent: 'test-analysis-agent', phase: 'analysis',
      objective: 'Produce analysis.', dependsOn: [], inputs: [], expectedOutputs: ['analysis.md'],
      completionCriteria: ['analysis.md exists'], priority: 1,
    }], findings: [], gateRequest: null, nextAction: 'dispatch', userBlocker: null,
  };
}

function completionPlan(snapshot: GoalSnapshot, resolveFinding = false): LeaderPlanUpdate {
  return {
    schemaVersion: 1, goalId: snapshot.goal.id, planRevision: snapshot.goal.planRevision + 1,
    phase: 'final_review', assessment: 'Worker output is ready for final verification.', completedStepIds: [],
    planChanges: [], findings: resolveFinding ? [{
      findingId: 'finding-output', action: 'resolve', resolution: 'Worker produced a corrected artifact.',
    }] : [], gateRequest: null, nextAction: 'request_complete', userBlocker: null,
  };
}

function reworkPlan(snapshot: GoalSnapshot): LeaderPlanUpdate {
  return {
    schemaVersion: 1, goalId: snapshot.goal.id, planRevision: snapshot.goal.planRevision + 1,
    phase: 'analysis', assessment: 'Apply the final reviewer finding.', completedStepIds: [],
    planChanges: [{
      op: 'update', stepId: 'analysis-1', agent: 'test-analysis-agent', phase: 'analysis',
      objective: 'Correct the analysis output.', dependsOn: [], inputs: [], expectedOutputs: ['analysis.md'],
      completionCriteria: ['Reviewer finding is addressed'], priority: 1,
    }], findings: [], gateRequest: null, nextAction: 'dispatch', userBlocker: null,
  };
}

function createHarness(planner: GoalPlanner, dispatcher: StepDispatcher) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-goal-loop-'));
  const store = new OrchestrationSqliteStore(path.join(root, 'gateway.db'));
  const engine = new OrchestrationEngine(store, undefined, {
    planner, dispatcher, reviewerAgent: 'case-review-agent', requireFinalReview: true,
    maxParallelAgents: 2, maxAttemptsPerStep: 3,
  });
  return { root, store, engine };
}

describe('orchestration execution loop', () => {
  it('plans, dispatches a worker, enforces final review, and completes', async () => {
    const dispatcher = new FakeDispatcher();
    const harness = createHarness(new SequencePlanner([initialPlan, (snapshot) => completionPlan(snapshot)]), dispatcher);
    try {
      const goal = await harness.engine.createGoal({
        projectRoot: harness.root, workProject: 'local', workDir: path.join(harness.root, 'workspace'),
        objective: 'Analyze the requirements completely.', leaderAgent: 'testspec-leader',
      });
      await harness.engine.startGoal(goal.id);
      const completed = await harness.engine.runGoal(goal.id);
      expect(completed).toEqual(expect.objectContaining({ status: 'completed', phase: 'complete' }));
      const snapshot = harness.engine.getSnapshot(goal.id);
      expect(snapshot.gates).toEqual(expect.arrayContaining([expect.objectContaining({ gate: 'final_review', decision: 'pass' })]));
      expect(snapshot.artifacts[0]).toEqual(expect.objectContaining({ path: 'agents/test-analysis-agent/analysis.md' }));
      expect(dispatcher.attempts.map((item) => item.stepId)).toEqual(['analysis-1', expect.stringMatching(/^gate-final_review/)]);
    } finally {
      harness.store.close();
      fs.rmSync(harness.root, { recursive: true, force: true });
    }
  });

  it('routes a major review finding back to its target step before passing a second gate', async () => {
    const dispatcher = new FakeDispatcher(true);
    const planner = new SequencePlanner([
      initialPlan,
      (snapshot) => completionPlan(snapshot),
      reworkPlan,
      (snapshot) => completionPlan(snapshot, true),
    ]);
    const harness = createHarness(planner, dispatcher);
    try {
      const goal = await harness.engine.createGoal({
        projectRoot: harness.root, workProject: 'local', workDir: path.join(harness.root, 'workspace'),
        objective: 'Produce reviewed analysis.', leaderAgent: 'testspec-leader',
      });
      await harness.engine.startGoal(goal.id);
      const completed = await harness.engine.runGoal(goal.id);
      expect(completed.status).toBe('completed');
      const snapshot = harness.engine.getSnapshot(goal.id);
      expect(snapshot.findings).toEqual([expect.objectContaining({ id: 'finding-output', status: 'resolved' })]);
      expect(dispatcher.attempts.filter((item) => item.stepId === 'analysis-1')).toEqual([
        { stepId: 'analysis-1', attempt: 1 },
        { stepId: 'analysis-1', attempt: 2 },
      ]);
      expect(snapshot.gates.map((gate) => gate.decision)).toEqual(['rework', 'pass']);
    } finally {
      harness.store.close();
      fs.rmSync(harness.root, { recursive: true, force: true });
    }
  });

  it('marks abandoned attempts interrupted and makes their steps ready again', async () => {
    const harness = createHarness(new SequencePlanner([]), new FakeDispatcher());
    try {
      const goal = await harness.engine.createGoal({
        projectRoot: harness.root, workProject: 'local', workDir: harness.root,
        objective: 'Recover work.', leaderAgent: 'testspec-leader',
      });
      const now = Date.now();
      harness.store.insertStep({
        id: 'recover-step', goalId: goal.id, planRevision: 1, phase: 'analysis', agent: 'test-analysis-agent',
        objective: 'Recover', status: 'running', priority: 1, dependencies: [], inputs: [], expectedOutputs: [],
        completionCriteria: [], createdAt: now, updatedAt: now, version: 1,
      });
      harness.store.insertAttempt({
        id: 'recover-attempt', goalId: goal.id, stepId: 'recover-step', attempt: 1,
        status: 'running', createdAt: now, startedAt: now,
      });
      expect(harness.store.recoverInterruptedGoals()).toEqual([goal.id]);
      expect(harness.store.getStep('recover-step')?.status).toBe('ready');
      expect(harness.store.getAttempt('recover-attempt')?.status).toBe('interrupted');
    } finally {
      harness.store.close();
      fs.rmSync(harness.root, { recursive: true, force: true });
    }
  });

  it('does not persist completion when a reported artifact is missing', async () => {
    const dispatcher = new MissingArtifactDispatcher();
    const harness = createHarness(new SequencePlanner([initialPlan]), dispatcher);
    try {
      const goal = await harness.engine.createGoal({
        projectRoot: harness.root, workProject: 'local', workDir: path.join(harness.root, 'workspace'),
        objective: 'Reject unsupported completion claims.', leaderAgent: 'testspec-leader',
      });
      await harness.engine.startGoal(goal.id);
      const failed = await harness.engine.runGoal(goal.id);
      expect(failed.status).toBe('failed');
      expect(dispatcher.calls).toBe(3);
      const snapshot = harness.engine.getSnapshot(goal.id);
      expect(snapshot.steps[0].status).toBe('failed');
      expect(snapshot.attempts).toHaveLength(3);
      expect(snapshot.attempts.every((attempt) => attempt.status === 'failed')).toBe(true);
      expect(snapshot.artifacts).toHaveLength(0);
    } finally {
      harness.store.close();
      fs.rmSync(harness.root, { recursive: true, force: true });
    }
  });
});
