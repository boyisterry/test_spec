import * as fs from 'node:fs';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { assertAttemptTransition, assertGoalTransition, assertStepTransition } from './state-machine.js';
import type {
  ArtifactRecord,
  AttemptStatus,
  GateEvaluationRecord,
  GoalLeaseRecord,
  GoalPhase,
  GoalSnapshot,
  GoalStatus,
  OrchestrationEventRecord,
  OrchestrationFindingRecord,
  OrchestrationGoalRecord,
  OrchestrationPlanRecord,
  OrchestrationStepRecord,
  StepAttemptRecord,
  StepStatus,
} from './types.js';

function json(value: unknown): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

function parseObject(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'string' || !value) {
    return undefined;
  }
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : undefined;
  } catch {
    return undefined;
  }
}

function parseArray(value: unknown): string[] {
  if (typeof value !== 'string' || !value) {
    return [];
  }
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

export class OrchestrationSqliteStore {
  private readonly db: DatabaseSync;
  private closed = false;

  constructor(readonly dbPath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.initialize();
  }

  close(): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    this.db.close();
  }

  createGoal(goal: OrchestrationGoalRecord): void {
    this.db.prepare(`
      INSERT INTO orchestration_goals (
        id, project_root, work_project, work_dir, objective, status, phase,
        leader_agent, leader_session_id, plan_revision, loop_count, max_loops,
        metadata, created_at, updated_at, completed_at, version
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      goal.id, goal.projectRoot, goal.workProject, goal.workDir, goal.objective, goal.status, goal.phase,
      goal.leaderAgent, goal.leaderSessionId ?? null, goal.planRevision, goal.loopCount, goal.maxLoops,
      json(goal.metadata), goal.createdAt, goal.updatedAt, goal.completedAt ?? null, goal.version
    );
  }

  getGoal(goalId: string): OrchestrationGoalRecord | null {
    const row = this.db.prepare('SELECT * FROM orchestration_goals WHERE id = ?').get(goalId) as Record<string, unknown> | undefined;
    return row ? this.mapGoal(row) : null;
  }

  listGoals(projectRoot?: string): OrchestrationGoalRecord[] {
    const rows = projectRoot
      ? this.db.prepare('SELECT * FROM orchestration_goals WHERE project_root = ? ORDER BY updated_at DESC').all(projectRoot)
      : this.db.prepare('SELECT * FROM orchestration_goals ORDER BY updated_at DESC').all();
    return (rows as Record<string, unknown>[]).map((row) => this.mapGoal(row));
  }

  transitionGoal(
    goalId: string,
    status: GoalStatus,
    options: { phase?: GoalPhase; expectedVersion?: number; completedAt?: number; incrementLoop?: boolean } = {}
  ): OrchestrationGoalRecord {
    const current = this.requireGoal(goalId);
    assertGoalTransition(current.status, status);
    if (options.expectedVersion !== undefined && current.version !== options.expectedVersion) {
      throw new Error(`Goal version conflict for ${goalId}: expected ${options.expectedVersion}, received ${current.version}`);
    }
    const now = Date.now();
    const result = this.db.prepare(`
      UPDATE orchestration_goals
      SET status = ?, phase = ?, loop_count = ?, updated_at = ?, completed_at = ?, version = version + 1
      WHERE id = ? AND version = ?
    `).run(
      status,
      options.phase ?? current.phase,
      current.loopCount + (options.incrementLoop ? 1 : 0),
      now,
      options.completedAt ?? (status === 'completed' ? now : current.completedAt ?? null),
      goalId,
      current.version
    );
    if (Number(result.changes) !== 1) {
      throw new Error(`Goal version conflict for ${goalId}`);
    }
    return this.requireGoal(goalId);
  }

  updateGoalPlanRevision(goalId: string, revision: number, phase: GoalPhase): OrchestrationGoalRecord {
    const current = this.requireGoal(goalId);
    const result = this.db.prepare(`
      UPDATE orchestration_goals
      SET plan_revision = ?, phase = ?, updated_at = ?, version = version + 1
      WHERE id = ? AND version = ?
    `).run(revision, phase, Date.now(), goalId, current.version);
    if (Number(result.changes) !== 1) {
      throw new Error(`Goal version conflict for ${goalId}`);
    }
    return this.requireGoal(goalId);
  }

  insertPlan(plan: OrchestrationPlanRecord): void {
    this.db.prepare(`
      INSERT INTO orchestration_plans (id, goal_id, revision, assessment, created_by, payload, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(plan.id, plan.goalId, plan.revision, plan.assessment, plan.createdBy, json(plan.payload), plan.createdAt);
  }

  listPlans(goalId: string): OrchestrationPlanRecord[] {
    const rows = this.db.prepare('SELECT * FROM orchestration_plans WHERE goal_id = ? ORDER BY revision ASC').all(goalId) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row.id), goalId: String(row.goal_id), revision: Number(row.revision),
      assessment: String(row.assessment), createdBy: String(row.created_by),
      payload: parseObject(row.payload) ?? {}, createdAt: Number(row.created_at),
    }));
  }

  insertStep(step: OrchestrationStepRecord): void {
    this.db.prepare(`
      INSERT INTO orchestration_steps (
        id, goal_id, plan_revision, phase, agent, objective, status, priority,
        dependencies, inputs, expected_outputs, completion_criteria, metadata,
        created_at, updated_at, version
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      step.id, step.goalId, step.planRevision, step.phase, step.agent, step.objective, step.status, step.priority,
      json(step.dependencies), json(step.inputs), json(step.expectedOutputs), json(step.completionCriteria),
      json(step.metadata), step.createdAt, step.updatedAt, step.version
    );
  }

  getStep(stepId: string): OrchestrationStepRecord | null {
    const row = this.db.prepare('SELECT * FROM orchestration_steps WHERE id = ?').get(stepId) as Record<string, unknown> | undefined;
    return row ? this.mapStep(row) : null;
  }

  listSteps(goalId: string): OrchestrationStepRecord[] {
    const rows = this.db.prepare(`
      SELECT * FROM orchestration_steps WHERE goal_id = ? ORDER BY priority ASC, created_at ASC
    `).all(goalId) as Record<string, unknown>[];
    return rows.map((row) => this.mapStep(row));
  }

  transitionStep(stepId: string, status: StepStatus): OrchestrationStepRecord {
    const current = this.requireStep(stepId);
    assertStepTransition(current.status, status);
    const result = this.db.prepare(`
      UPDATE orchestration_steps SET status = ?, updated_at = ?, version = version + 1
      WHERE id = ? AND version = ?
    `).run(status, Date.now(), stepId, current.version);
    if (Number(result.changes) !== 1) {
      throw new Error(`Step version conflict for ${stepId}`);
    }
    return this.requireStep(stepId);
  }

  updateStep(stepId: string, patch: Partial<Pick<OrchestrationStepRecord,
    'planRevision' | 'phase' | 'agent' | 'objective' | 'priority' | 'dependencies' |
    'inputs' | 'expectedOutputs' | 'completionCriteria' | 'metadata'
  >>): OrchestrationStepRecord {
    const current = this.requireStep(stepId);
    const next = { ...current, ...patch };
    const result = this.db.prepare(`
      UPDATE orchestration_steps SET
        plan_revision = ?, phase = ?, agent = ?, objective = ?, priority = ?,
        dependencies = ?, inputs = ?, expected_outputs = ?, completion_criteria = ?,
        metadata = ?, updated_at = ?, version = version + 1
      WHERE id = ? AND version = ?
    `).run(
      next.planRevision, next.phase, next.agent, next.objective, next.priority,
      json(next.dependencies), json(next.inputs), json(next.expectedOutputs),
      json(next.completionCriteria), json(next.metadata), Date.now(), stepId, current.version
    );
    if (Number(result.changes) !== 1) {
      throw new Error(`Step version conflict for ${stepId}`);
    }
    return this.requireStep(stepId);
  }

  insertAttempt(attempt: StepAttemptRecord): void {
    this.db.prepare(`
      INSERT INTO step_attempts (
        id, goal_id, step_id, attempt, run_id, session_id, status, result, error,
        started_at, finished_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      attempt.id, attempt.goalId, attempt.stepId, attempt.attempt, attempt.runId ?? null,
      attempt.sessionId ?? null, attempt.status, json(attempt.result), attempt.error ?? null,
      attempt.startedAt ?? null, attempt.finishedAt ?? null, attempt.createdAt
    );
  }

  getAttempt(attemptId: string): StepAttemptRecord | null {
    const row = this.db.prepare('SELECT * FROM step_attempts WHERE id = ?').get(attemptId) as Record<string, unknown> | undefined;
    return row ? this.mapAttempt(row) : null;
  }

  listAttempts(goalId: string): StepAttemptRecord[] {
    const rows = this.db.prepare('SELECT * FROM step_attempts WHERE goal_id = ? ORDER BY created_at ASC').all(goalId) as Record<string, unknown>[];
    return rows.map((row) => this.mapAttempt(row));
  }

  transitionAttempt(
    attemptId: string,
    status: AttemptStatus,
    options: { runId?: string; sessionId?: string; result?: Record<string, unknown>; error?: string } = {}
  ): StepAttemptRecord {
    const current = this.requireAttempt(attemptId);
    assertAttemptTransition(current.status, status);
    const now = Date.now();
    this.db.prepare(`
      UPDATE step_attempts
      SET status = ?, run_id = ?, session_id = ?, result = ?, error = ?,
          started_at = ?, finished_at = ?
      WHERE id = ?
    `).run(
      status, options.runId ?? current.runId ?? null, options.sessionId ?? current.sessionId ?? null,
      json(options.result ?? current.result), options.error ?? current.error ?? null,
      status === 'running' ? current.startedAt ?? now : current.startedAt ?? null,
      ['completed', 'rework', 'blocked', 'failed', 'cancelled', 'interrupted'].includes(status) ? now : current.finishedAt ?? null,
      attemptId
    );
    return this.requireAttempt(attemptId);
  }

  upsertGate(gate: GateEvaluationRecord): void {
    this.db.prepare(`
      INSERT INTO gate_evaluations (
        id, goal_id, gate_name, plan_revision, decision, reviewer_agent,
        artifact_checksums, evidence, findings, reason, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        decision = excluded.decision, artifact_checksums = excluded.artifact_checksums,
        evidence = excluded.evidence, findings = excluded.findings, reason = excluded.reason,
        updated_at = excluded.updated_at
    `).run(
      gate.id, gate.goalId, gate.gate, gate.planRevision, gate.decision, gate.reviewerAgent ?? null,
      json(gate.artifactChecksums), json(gate.evidence), json(gate.findings), gate.reason ?? null,
      gate.createdAt, gate.updatedAt
    );
  }

  listGates(goalId: string): GateEvaluationRecord[] {
    const rows = this.db.prepare('SELECT * FROM gate_evaluations WHERE goal_id = ? ORDER BY created_at ASC').all(goalId) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row.id), goalId: String(row.goal_id), gate: String(row.gate_name),
      planRevision: Number(row.plan_revision), decision: row.decision as GateEvaluationRecord['decision'],
      reviewerAgent: typeof row.reviewer_agent === 'string' ? row.reviewer_agent : undefined,
      artifactChecksums: parseObject(row.artifact_checksums) as Record<string, string> ?? {},
      evidence: parseArray(row.evidence), findings: parseArray(row.findings),
      reason: typeof row.reason === 'string' ? row.reason : undefined,
      createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
    }));
  }

  upsertFinding(finding: OrchestrationFindingRecord): void {
    this.db.prepare(`
      INSERT INTO orchestration_findings (
        id, goal_id, source_step_id, source_agent, target_step_id, severity,
        status, title, details, resolution, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        target_step_id = excluded.target_step_id, status = excluded.status,
        resolution = excluded.resolution, updated_at = excluded.updated_at
    `).run(
      finding.id, finding.goalId, finding.sourceStepId ?? null, finding.sourceAgent,
      finding.targetStepId ?? null, finding.severity, finding.status, finding.title,
      finding.details, finding.resolution ?? null, finding.createdAt, finding.updatedAt
    );
  }

  listFindings(goalId: string): OrchestrationFindingRecord[] {
    const rows = this.db.prepare('SELECT * FROM orchestration_findings WHERE goal_id = ? ORDER BY created_at ASC').all(goalId) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row.id), goalId: String(row.goal_id),
      sourceStepId: typeof row.source_step_id === 'string' ? row.source_step_id : undefined,
      sourceAgent: String(row.source_agent), targetStepId: typeof row.target_step_id === 'string' ? row.target_step_id : undefined,
      severity: row.severity as OrchestrationFindingRecord['severity'], status: row.status as OrchestrationFindingRecord['status'],
      title: String(row.title), details: String(row.details), resolution: typeof row.resolution === 'string' ? row.resolution : undefined,
      createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
    }));
  }

  updateFindingStatus(
    findingId: string,
    status: OrchestrationFindingRecord['status'],
    resolution?: string
  ): void {
    const result = this.db.prepare(`
      UPDATE orchestration_findings SET status = ?, resolution = ?, updated_at = ? WHERE id = ?
    `).run(status, resolution ?? null, Date.now(), findingId);
    if (Number(result.changes) !== 1) {
      throw new Error(`Finding not found: ${findingId}`);
    }
  }

  recoverInterruptedGoals(now = Date.now()): string[] {
    const goals = this.db.prepare(`
      SELECT DISTINCT goal_id FROM step_attempts WHERE status IN ('queued', 'running')
    `).all() as Array<Record<string, unknown>>;
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare(`
        UPDATE step_attempts SET status = 'interrupted', error = ?, finished_at = ?
        WHERE status IN ('queued', 'running')
      `).run('Recovered after an interrupted TestSpec process.', now);
      this.db.prepare(`
        UPDATE orchestration_steps SET status = 'ready', updated_at = ?, version = version + 1
        WHERE status IN ('queued', 'running')
      `).run(now);
      this.db.prepare('DELETE FROM orchestration_leases WHERE expires_at <= ?').run(now);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return goals.map((row) => String(row.goal_id));
  }

  upsertArtifact(artifact: ArtifactRecord): void {
    this.db.prepare(`
      INSERT INTO artifact_records (
        id, goal_id, step_id, attempt_id, path, checksum, size, kind, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(goal_id, path) DO UPDATE SET
        step_id = excluded.step_id, attempt_id = excluded.attempt_id,
        checksum = excluded.checksum, size = excluded.size, kind = excluded.kind,
        updated_at = excluded.updated_at
    `).run(
      artifact.id, artifact.goalId, artifact.stepId, artifact.attemptId, artifact.path,
      artifact.checksum, artifact.size, artifact.kind, artifact.createdAt, artifact.updatedAt
    );
  }

  listArtifacts(goalId: string): ArtifactRecord[] {
    const rows = this.db.prepare('SELECT * FROM artifact_records WHERE goal_id = ? ORDER BY path ASC').all(goalId) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: String(row.id), goalId: String(row.goal_id), stepId: String(row.step_id),
      attemptId: String(row.attempt_id), path: String(row.path), checksum: String(row.checksum),
      size: Number(row.size), kind: row.kind as ArtifactRecord['kind'],
      createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
    }));
  }

  insertEvent(event: OrchestrationEventRecord): number {
    const result = this.db.prepare(`
      INSERT INTO orchestration_events (goal_id, event_type, entity_type, entity_id, payload, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(event.goalId, event.type, event.entityType, event.entityId, json(event.payload), event.createdAt);
    return Number(result.lastInsertRowid);
  }

  listEvents(goalId: string, afterId = 0): OrchestrationEventRecord[] {
    const rows = this.db.prepare(`
      SELECT * FROM orchestration_events WHERE goal_id = ? AND id > ? ORDER BY id ASC
    `).all(goalId, afterId) as Record<string, unknown>[];
    return rows.map((row) => ({
      id: Number(row.id), goalId: String(row.goal_id), type: String(row.event_type),
      entityType: row.entity_type as OrchestrationEventRecord['entityType'], entityId: String(row.entity_id),
      payload: parseObject(row.payload) ?? {}, createdAt: Number(row.created_at),
    }));
  }

  acquireLease(goalId: string, owner: string, ttlMs: number, now = Date.now()): GoalLeaseRecord | null {
    const expiresAt = now + ttlMs;
    const result = this.db.prepare(`
      INSERT INTO orchestration_leases (goal_id, owner, expires_at, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(goal_id) DO UPDATE SET
        owner = excluded.owner, expires_at = excluded.expires_at, updated_at = excluded.updated_at
      WHERE orchestration_leases.expires_at <= ? OR orchestration_leases.owner = excluded.owner
    `).run(goalId, owner, expiresAt, now, now);
    if (Number(result.changes) !== 1) {
      return null;
    }
    return { goalId, owner, expiresAt, updatedAt: now };
  }

  releaseLease(goalId: string, owner: string): boolean {
    return Number(this.db.prepare('DELETE FROM orchestration_leases WHERE goal_id = ? AND owner = ?').run(goalId, owner).changes) === 1;
  }

  getSnapshot(goalId: string): GoalSnapshot {
    return {
      goal: this.requireGoal(goalId),
      plans: this.listPlans(goalId),
      steps: this.listSteps(goalId),
      attempts: this.listAttempts(goalId),
      gates: this.listGates(goalId),
      findings: this.listFindings(goalId),
      artifacts: this.listArtifacts(goalId),
    };
  }

  private initialize(): void {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;

      CREATE TABLE IF NOT EXISTS orchestration_goals (
        id TEXT PRIMARY KEY, project_root TEXT NOT NULL, work_project TEXT NOT NULL,
        work_dir TEXT NOT NULL, objective TEXT NOT NULL, status TEXT NOT NULL,
        phase TEXT NOT NULL, leader_agent TEXT NOT NULL, leader_session_id TEXT,
        plan_revision INTEGER NOT NULL DEFAULT 0, loop_count INTEGER NOT NULL DEFAULT 0,
        max_loops INTEGER NOT NULL, metadata TEXT, created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL, completed_at INTEGER, version INTEGER NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS orchestration_plans (
        id TEXT PRIMARY KEY, goal_id TEXT NOT NULL, revision INTEGER NOT NULL,
        assessment TEXT NOT NULL, created_by TEXT NOT NULL, payload TEXT NOT NULL,
        created_at INTEGER NOT NULL, UNIQUE(goal_id, revision),
        FOREIGN KEY (goal_id) REFERENCES orchestration_goals(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS orchestration_steps (
        id TEXT PRIMARY KEY, goal_id TEXT NOT NULL, plan_revision INTEGER NOT NULL,
        phase TEXT NOT NULL, agent TEXT NOT NULL, objective TEXT NOT NULL,
        status TEXT NOT NULL, priority INTEGER NOT NULL, dependencies TEXT NOT NULL,
        inputs TEXT NOT NULL, expected_outputs TEXT NOT NULL, completion_criteria TEXT NOT NULL,
        metadata TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        version INTEGER NOT NULL DEFAULT 1,
        FOREIGN KEY (goal_id) REFERENCES orchestration_goals(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS step_attempts (
        id TEXT PRIMARY KEY, goal_id TEXT NOT NULL, step_id TEXT NOT NULL,
        attempt INTEGER NOT NULL, run_id TEXT, session_id TEXT, status TEXT NOT NULL,
        result TEXT, error TEXT, started_at INTEGER, finished_at INTEGER,
        created_at INTEGER NOT NULL, UNIQUE(step_id, attempt),
        FOREIGN KEY (goal_id) REFERENCES orchestration_goals(id) ON DELETE CASCADE,
        FOREIGN KEY (step_id) REFERENCES orchestration_steps(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS gate_evaluations (
        id TEXT PRIMARY KEY, goal_id TEXT NOT NULL, gate_name TEXT NOT NULL,
        plan_revision INTEGER NOT NULL, decision TEXT NOT NULL, reviewer_agent TEXT,
        artifact_checksums TEXT NOT NULL, evidence TEXT NOT NULL, findings TEXT NOT NULL,
        reason TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        FOREIGN KEY (goal_id) REFERENCES orchestration_goals(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS orchestration_findings (
        id TEXT PRIMARY KEY, goal_id TEXT NOT NULL, source_step_id TEXT,
        source_agent TEXT NOT NULL, target_step_id TEXT, severity TEXT NOT NULL,
        status TEXT NOT NULL, title TEXT NOT NULL, details TEXT NOT NULL,
        resolution TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        FOREIGN KEY (goal_id) REFERENCES orchestration_goals(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS artifact_records (
        id TEXT PRIMARY KEY, goal_id TEXT NOT NULL, step_id TEXT NOT NULL,
        attempt_id TEXT NOT NULL, path TEXT NOT NULL, checksum TEXT NOT NULL,
        size INTEGER NOT NULL, kind TEXT NOT NULL, created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL, UNIQUE(goal_id, path),
        FOREIGN KEY (goal_id) REFERENCES orchestration_goals(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS orchestration_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, goal_id TEXT NOT NULL,
        event_type TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT NOT NULL,
        payload TEXT NOT NULL, created_at INTEGER NOT NULL,
        FOREIGN KEY (goal_id) REFERENCES orchestration_goals(id) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS orchestration_leases (
        goal_id TEXT PRIMARY KEY, owner TEXT NOT NULL, expires_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        FOREIGN KEY (goal_id) REFERENCES orchestration_goals(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_orchestration_goals_project ON orchestration_goals(project_root, updated_at);
      CREATE INDEX IF NOT EXISTS idx_orchestration_steps_goal ON orchestration_steps(goal_id, status);
      CREATE INDEX IF NOT EXISTS idx_step_attempts_goal ON step_attempts(goal_id, status);
      CREATE INDEX IF NOT EXISTS idx_orchestration_events_goal ON orchestration_events(goal_id, id);
    `);
  }

  private requireGoal(goalId: string): OrchestrationGoalRecord {
    const goal = this.getGoal(goalId);
    if (!goal) throw new Error(`Goal not found: ${goalId}`);
    return goal;
  }

  private requireStep(stepId: string): OrchestrationStepRecord {
    const step = this.getStep(stepId);
    if (!step) throw new Error(`Step not found: ${stepId}`);
    return step;
  }

  private requireAttempt(attemptId: string): StepAttemptRecord {
    const attempt = this.getAttempt(attemptId);
    if (!attempt) throw new Error(`Attempt not found: ${attemptId}`);
    return attempt;
  }

  private mapGoal(row: Record<string, unknown>): OrchestrationGoalRecord {
    return {
      id: String(row.id), projectRoot: String(row.project_root), workProject: String(row.work_project),
      workDir: String(row.work_dir), objective: String(row.objective), status: row.status as GoalStatus,
      phase: row.phase as GoalPhase, leaderAgent: String(row.leader_agent),
      leaderSessionId: typeof row.leader_session_id === 'string' ? row.leader_session_id : undefined,
      planRevision: Number(row.plan_revision), loopCount: Number(row.loop_count), maxLoops: Number(row.max_loops),
      metadata: parseObject(row.metadata), createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
      completedAt: typeof row.completed_at === 'number' ? row.completed_at : undefined, version: Number(row.version),
    };
  }

  private mapStep(row: Record<string, unknown>): OrchestrationStepRecord {
    return {
      id: String(row.id), goalId: String(row.goal_id), planRevision: Number(row.plan_revision),
      phase: row.phase as GoalPhase, agent: String(row.agent), objective: String(row.objective),
      status: row.status as StepStatus, priority: Number(row.priority), dependencies: parseArray(row.dependencies),
      inputs: parseArray(row.inputs), expectedOutputs: parseArray(row.expected_outputs),
      completionCriteria: parseArray(row.completion_criteria), metadata: parseObject(row.metadata),
      createdAt: Number(row.created_at), updatedAt: Number(row.updated_at), version: Number(row.version),
    };
  }

  private mapAttempt(row: Record<string, unknown>): StepAttemptRecord {
    return {
      id: String(row.id), goalId: String(row.goal_id), stepId: String(row.step_id), attempt: Number(row.attempt),
      runId: typeof row.run_id === 'string' ? row.run_id : undefined,
      sessionId: typeof row.session_id === 'string' ? row.session_id : undefined,
      status: row.status as AttemptStatus, result: parseObject(row.result),
      error: typeof row.error === 'string' ? row.error : undefined,
      startedAt: typeof row.started_at === 'number' ? row.started_at : undefined,
      finishedAt: typeof row.finished_at === 'number' ? row.finished_at : undefined,
      createdAt: Number(row.created_at),
    };
  }
}
