import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  OrchestrationEngine,
  OrchestrationSqliteStore,
  assertGoalTransition,
  assertStepTransition,
  type OrchestrationStepRecord,
} from '../../src/gateway/orchestration/index.js';

describe('orchestration state foundation', () => {
  it('enforces state transitions, optimistic versions, and leases', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-goal-state-'));
    const store = new OrchestrationSqliteStore(path.join(root, 'gateway.db'));
    const engine = new OrchestrationEngine(store);
    try {
      const goal = await engine.createGoal({
        projectRoot: root,
        workProject: 'local',
        workDir: path.join(root, 'workspace'),
        objective: 'Complete the test workflow',
        leaderAgent: 'testspec-leader',
      });
      expect(goal.status).toBe('draft');
      expect((await engine.advanceGoal(goal.id)).action).toBe('needs_plan');

      const started = await engine.startGoal(goal.id);
      expect(started).toEqual(expect.objectContaining({ status: 'planning', phase: 'planning', version: 2 }));
      expect(() => store.transitionGoal(goal.id, 'completed')).toThrow(/Invalid goal transition/);
      expect(() => store.transitionGoal(goal.id, 'running', { expectedVersion: 1 })).toThrow(/version conflict/);

      expect(store.acquireLease(goal.id, 'owner-a', 1000, 100)).not.toBeNull();
      expect(store.acquireLease(goal.id, 'owner-b', 1000, 200)).toBeNull();
      expect(store.acquireLease(goal.id, 'owner-b', 1000, 1200)).not.toBeNull();

      const snapshotPath = path.join(root, 'workspace', '.testspec', 'orchestration', goal.id, 'goal.snapshot.json');
      expect(fs.existsSync(snapshotPath)).toBe(true);
      expect(JSON.parse(fs.readFileSync(snapshotPath, 'utf-8')).goal.id).toBe(goal.id);
    } finally {
      store.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('stores plans, steps, attempts, gates, findings, artifacts, and events', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-goal-store-'));
    const store = new OrchestrationSqliteStore(path.join(root, 'gateway.db'));
    const engine = new OrchestrationEngine(store);
    try {
      const now = Date.now();
      const goal = await engine.createGoal({
        projectRoot: root, workProject: 'local', workDir: root,
        objective: 'Generate and review cases', leaderAgent: 'testspec-leader',
      });
      store.insertPlan({
        id: 'plan-1', goalId: goal.id, revision: 1, assessment: 'Initial plan',
        createdBy: 'testspec-leader', payload: { phase: 'analysis' }, createdAt: now,
      });
      store.updateGoalPlanRevision(goal.id, 1, 'analysis');
      const step: OrchestrationStepRecord = {
        id: 'step-analysis', goalId: goal.id, planRevision: 1, phase: 'analysis',
        agent: 'test-analysis-agent', objective: 'Analyze requirements', status: 'pending', priority: 1,
        dependencies: [], inputs: ['requirements.md'], expectedOutputs: ['analysis.md'],
        completionCriteria: ['Risks are covered'], createdAt: now, updatedAt: now, version: 1,
      };
      store.insertStep(step);
      expect(store.transitionStep(step.id, 'ready').status).toBe('ready');
      store.insertAttempt({
        id: 'attempt-1', goalId: goal.id, stepId: step.id, attempt: 1,
        status: 'queued', createdAt: now,
      });
      expect(store.transitionAttempt('attempt-1', 'running').status).toBe('running');
      expect(store.transitionAttempt('attempt-1', 'completed', { result: { status: 'completed' } }).status).toBe('completed');
      store.upsertGate({
        id: 'gate-1', goalId: goal.id, gate: 'analysis_ready', planRevision: 1,
        decision: 'pass', artifactChecksums: { 'analysis.md': 'abc' }, evidence: ['analysis.md'],
        findings: [], createdAt: now, updatedAt: now,
      });
      store.upsertFinding({
        id: 'finding-1', goalId: goal.id, sourceStepId: step.id, sourceAgent: 'case-review-agent',
        severity: 'minor', status: 'resolved', title: 'Clarify role', details: 'Role clarified',
        resolution: 'Updated analysis', createdAt: now, updatedAt: now,
      });
      store.upsertArtifact({
        id: 'artifact-1', goalId: goal.id, stepId: step.id, attemptId: 'attempt-1',
        path: 'analysis.md', checksum: 'abc', size: 42, kind: 'created', createdAt: now, updatedAt: now,
      });
      store.insertEvent({
        goalId: goal.id, type: 'step.completed', entityType: 'step', entityId: step.id,
        payload: {}, createdAt: now,
      });

      const snapshot = store.getSnapshot(goal.id);
      expect(snapshot.plans).toHaveLength(1);
      expect(snapshot.steps).toHaveLength(1);
      expect(snapshot.attempts).toHaveLength(1);
      expect(snapshot.gates).toHaveLength(1);
      expect(snapshot.findings).toHaveLength(1);
      expect(snapshot.artifacts).toHaveLength(1);
      expect(store.listEvents(goal.id)).toEqual(expect.arrayContaining([
        expect.objectContaining({ type: 'goal.created' }),
        expect.objectContaining({ type: 'step.completed' }),
      ]));
    } finally {
      store.close();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('exposes explicit transition assertions', () => {
    expect(() => assertGoalTransition('running', 'final_review')).not.toThrow();
    expect(() => assertGoalTransition('completed', 'running')).toThrow();
    expect(() => assertStepTransition('completed', 'rework')).not.toThrow();
    expect(() => assertStepTransition('cancelled', 'ready')).toThrow();
  });
});
