import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

import { AgentDispatcher, type AgentDispatchResult } from './agent-dispatcher.js';
import { OrchestrationFileMirror } from './file-mirror.js';
import { LeaderPlanner } from './leader-planner.js';
import type { AgentStepResult, LeaderPlanUpdate, PlanChange } from './protocol.js';
import { isTerminalGoalStatus, isTerminalStepStatus } from './state-machine.js';
import { OrchestrationSqliteStore } from './sqlite-store.js';
import type {
  ArtifactRecord,
  GoalPhase,
  GoalSnapshot,
  GoalStatus,
  OrchestrationEventRecord,
  OrchestrationFindingRecord,
  OrchestrationGoalRecord,
  OrchestrationPlanRecord,
  OrchestrationStepRecord,
  StepAttemptRecord,
} from './types.js';

export interface CreateGoalInput {
  projectRoot: string;
  workProject: string;
  workDir: string;
  objective: string;
  leaderAgent: string;
  maxLoops?: number;
  metadata?: Record<string, unknown>;
}

export interface AdvanceGoalResult {
  goal: OrchestrationGoalRecord;
  action: 'needs_plan' | 'planned' | 'dispatched' | 'progressed' | 'waiting' | 'terminal' | 'lease_busy';
}

export interface GoalPlanner {
  updatePlan(snapshot: GoalSnapshot, reason: string): Promise<LeaderPlanUpdate>;
  cancelGoal?(goalId: string): Promise<number>;
}

export interface StepDispatcher {
  dispatch(goal: OrchestrationGoalRecord, step: OrchestrationStepRecord, attempt: StepAttemptRecord): Promise<AgentDispatchResult>;
  cancelGoal?(goalId: string): Promise<number>;
}

export interface OrchestrationEngineOptions {
  leaseTtlMs?: number;
  maxParallelAgents?: number;
  maxAttemptsPerStep?: number;
  maxPlanRevisions?: number;
  maxReworkRounds?: number;
  requireFinalReview?: boolean;
  reviewerAgent?: string;
  planner?: GoalPlanner;
  dispatcher?: StepDispatcher;
}

const ACTIVE_STEP_STATUSES = new Set(['queued', 'running']);
const BLOCKING_SEVERITIES = new Set(['critical', 'major']);

export class OrchestrationEngine {
  private readonly owner = `${process.pid}-${randomUUID()}`;
  private readonly emitter = new EventEmitter();
  private readonly planner: GoalPlanner;
  private readonly dispatcher: StepDispatcher;
  private readonly leaseTtlMs: number;
  private readonly maxParallelAgents: number;
  private readonly maxAttemptsPerStep: number;
  private readonly maxPlanRevisions: number;
  private readonly maxReworkRounds: number;
  private readonly requireFinalReview: boolean;
  private readonly reviewerAgent: string;
  private readonly advancing = new Map<string, Promise<AdvanceGoalResult>>();
  private readonly cancellationRequests = new Set<string>();
  private readonly pauseRequests = new Set<string>();

  constructor(
    readonly store: OrchestrationSqliteStore,
    private readonly mirror = new OrchestrationFileMirror(),
    options: OrchestrationEngineOptions | number = {}
  ) {
    const resolved = typeof options === 'number' ? { leaseTtlMs: options } : options;
    this.leaseTtlMs = resolved.leaseTtlMs ?? 90_000;
    this.maxParallelAgents = resolved.maxParallelAgents ?? 3;
    this.maxAttemptsPerStep = resolved.maxAttemptsPerStep ?? 3;
    this.maxPlanRevisions = resolved.maxPlanRevisions ?? 20;
    this.maxReworkRounds = resolved.maxReworkRounds ?? 3;
    this.requireFinalReview = resolved.requireFinalReview ?? true;
    this.reviewerAgent = resolved.reviewerAgent ?? 'case-review-agent';
    this.planner = resolved.planner ?? new LeaderPlanner();
    this.dispatcher = resolved.dispatcher ?? new AgentDispatcher();
  }

  onEvent(listener: (event: OrchestrationEventRecord) => void): () => void {
    this.emitter.on('event', listener);
    return () => this.emitter.off('event', listener);
  }

  async createGoal(input: CreateGoalInput): Promise<OrchestrationGoalRecord> {
    const now = Date.now();
    const goal: OrchestrationGoalRecord = {
      id: randomUUID(), projectRoot: input.projectRoot, workProject: input.workProject,
      workDir: input.workDir, objective: input.objective.trim(), status: 'draft', phase: 'intake',
      leaderAgent: input.leaderAgent, planRevision: 0, loopCount: 0,
      leaderSessionId: randomUUID(), maxLoops: input.maxLoops ?? 30, metadata: input.metadata,
      createdAt: now, updatedAt: now, version: 1,
    };
    if (!goal.objective) throw new Error('Goal objective cannot be empty');
    this.store.createGoal(goal);
    await this.publish({
      goalId: goal.id, type: 'goal.created', entityType: 'goal', entityId: goal.id,
      payload: { objective: goal.objective }, createdAt: now,
    });
    await this.writeSnapshot(goal.id);
    return goal;
  }

  async startGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    const goal = this.store.transitionGoal(goalId, 'planning', { phase: 'planning' });
    await this.publishGoalStatus(goal);
    await this.writeSnapshot(goalId);
    return goal;
  }

  async pauseGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    if (this.advancing.has(goalId)) {
      this.pauseRequests.add(goalId);
      await this.publish({
        goalId, type: 'goal.pause_requested', entityType: 'goal', entityId: goalId,
        payload: {}, createdAt: Date.now(),
      });
      return this.requireGoal(goalId);
    }
    const goal = this.store.transitionGoal(goalId, 'paused');
    await this.publishGoalStatus(goal);
    await this.writeSnapshot(goalId);
    return goal;
  }

  async resumeGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    const current = this.requireGoal(goalId);
    const status = current.planRevision === 0
      ? 'planning'
      : current.status === 'failed'
        ? 'reworking'
        : current.phase === 'final_review' ? 'final_review' : 'running';
    const goal = this.store.transitionGoal(goalId, status);
    await this.publishGoalStatus(goal);
    await this.writeSnapshot(goalId);
    return goal;
  }

  async cancelGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    this.cancellationRequests.add(goalId);
    await Promise.all([this.dispatcher.cancelGoal?.(goalId), this.planner.cancelGoal?.(goalId)]);
    const snapshot = this.store.getSnapshot(goalId);
    for (const step of snapshot.steps.filter((item) => !isTerminalStepStatus(item.status))) {
      if (step.status !== 'cancelled') this.store.transitionStep(step.id, 'cancelled');
    }
    const goal = this.store.transitionGoal(goalId, 'cancelled');
    this.cancellationRequests.delete(goalId);
    await this.publishGoalStatus(goal);
    await this.writeSnapshot(goalId);
    return goal;
  }

  advanceGoal(goalId: string): Promise<AdvanceGoalResult> {
    const current = this.advancing.get(goalId);
    if (current) return current;
    const advancing = this.advanceGoalExclusive(goalId).finally(() => this.advancing.delete(goalId));
    this.advancing.set(goalId, advancing);
    return advancing;
  }

  async runGoal(goalId: string): Promise<OrchestrationGoalRecord> {
    for (let cycle = 0; cycle < 500; cycle += 1) {
      const result = await this.advanceGoal(goalId);
      if (result.action === 'terminal' || result.action === 'waiting' || result.action === 'lease_busy' || result.action === 'needs_plan') {
        return result.goal;
      }
    }
    return this.failGoal(goalId, 'Goal exceeded the orchestration engine cycle limit.');
  }

  async recoverInterruptedGoals(autoResume = true): Promise<string[]> {
    const goalIds = this.store.recoverInterruptedGoals();
    for (const goalId of goalIds) {
      await this.publish({
        goalId, type: 'goal.recovered', entityType: 'goal', entityId: goalId,
        payload: { autoResume }, createdAt: Date.now(),
      });
      await this.writeSnapshot(goalId);
      if (autoResume) void this.runGoal(goalId);
    }
    return goalIds;
  }

  getSnapshot(goalId: string): GoalSnapshot {
    return this.store.getSnapshot(goalId);
  }

  private async advanceGoalExclusive(goalId: string): Promise<AdvanceGoalResult> {
    const lease = this.store.acquireLease(goalId, this.owner, this.leaseTtlMs);
    if (!lease) return { goal: this.requireGoal(goalId), action: 'lease_busy' };
    const heartbeat = setInterval(() => this.store.acquireLease(goalId, this.owner, this.leaseTtlMs), Math.max(1000, this.leaseTtlMs / 3));
    heartbeat.unref();
    try {
      let goal = this.requireGoal(goalId);
      if (isTerminalGoalStatus(goal.status) || goal.status === 'failed') return { goal, action: 'terminal' };
      if (goal.status === 'paused' || goal.status === 'waiting_input' || goal.status === 'blocked') {
        return { goal, action: 'waiting' };
      }
      if (goal.status === 'draft') return { goal, action: 'needs_plan' };

      if (goal.status === 'planning' || goal.status === 'reworking' || goal.planRevision === 0) {
        if (goal.planRevision >= this.maxPlanRevisions || goal.loopCount >= goal.maxLoops) {
          goal = await this.failGoal(goalId, 'Goal exceeded its planning or rework limit.');
          return { goal, action: 'terminal' };
        }
        const reason = goal.planRevision === 0 ? 'Create the initial executable plan.' : 'Reassess completed work, findings, and gates.';
        const update = await this.planner.updatePlan(this.store.getSnapshot(goalId), reason);
        goal = await this.applyPlanUpdate(goal, update);
        if (this.pauseRequests.delete(goalId)) {
          goal = await this.setGoalStatus(goalId, 'paused', goal.phase);
          return { goal, action: 'waiting' };
        }
        if (update.nextAction === 'wait_user') {
          goal = await this.setGoalStatus(goalId, 'waiting_input', update.phase);
          return { goal, action: 'waiting' };
        }
        if (update.nextAction === 'request_complete') {
          const completion = await this.tryCompleteGoal(goalId);
          return { goal: completion.goal, action: completion.completed ? 'terminal' : 'progressed' };
        }
      }

      this.activateReadySteps(goalId);
      let snapshot = this.store.getSnapshot(goalId);
      const activeCount = snapshot.steps.filter((step) => ACTIVE_STEP_STATUSES.has(step.status)).length;
      const ready = snapshot.steps
        .filter((step) => step.status === 'ready')
        .sort((left, right) => left.priority - right.priority)
        .slice(0, Math.max(0, this.maxParallelAgents - activeCount));
      if (ready.length > 0) {
        await this.dispatchSteps(snapshot.goal, ready);
        if (this.pauseRequests.delete(goalId)) {
          const paused = await this.setGoalStatus(goalId, 'paused', this.requireGoal(goalId).phase);
          await this.writeSnapshot(goalId);
          return { goal: paused, action: 'waiting' };
        }
        await this.writeSnapshot(goalId);
        return { goal: this.requireGoal(goalId), action: 'dispatched' };
      }

      snapshot = this.store.getSnapshot(goalId);
      if (snapshot.steps.some((step) => ACTIVE_STEP_STATUSES.has(step.status))) {
        return { goal: snapshot.goal, action: 'waiting' };
      }
      if (snapshot.steps.length > 0 && snapshot.steps.every((step) => isTerminalStepStatus(step.status))) {
        const latestPlan = snapshot.plans.at(-1)?.payload;
        if (latestPlan?.nextAction === 'request_complete') {
          const completion = await this.tryCompleteGoal(goalId);
          return { goal: completion.goal, action: completion.completed ? 'terminal' : 'progressed' };
        }
        goal = await this.setGoalStatus(goalId, 'reworking', snapshot.goal.phase);
        return { goal, action: 'progressed' };
      }
      return { goal: snapshot.goal, action: 'waiting' };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const current = this.requireGoal(goalId);
      if (this.cancellationRequests.has(goalId) || current.status === 'cancelled') {
        return { goal: current, action: current.status === 'cancelled' ? 'terminal' : 'waiting' };
      }
      if (!isTerminalGoalStatus(current.status) && current.status !== 'failed') await this.failGoal(goalId, message);
      return { goal: this.requireGoal(goalId), action: 'terminal' };
    } finally {
      clearInterval(heartbeat);
      this.store.releaseLease(goalId, this.owner);
    }
  }

  private async applyPlanUpdate(goal: OrchestrationGoalRecord, update: LeaderPlanUpdate): Promise<OrchestrationGoalRecord> {
    const now = Date.now();
    const plan: OrchestrationPlanRecord = {
      id: randomUUID(), goalId: goal.id, revision: update.planRevision,
      assessment: update.assessment, createdBy: goal.leaderAgent,
      payload: update as unknown as Record<string, unknown>, createdAt: now,
    };
    this.store.insertPlan(plan);
    for (const change of update.planChanges) this.applyPlanChange(goal, update.planRevision, change, now);
    for (const stepId of update.completedStepIds) {
      const step = this.store.getStep(stepId);
      if (step?.goalId === goal.id && !isTerminalStepStatus(step.status)) this.store.transitionStep(step.id, 'completed');
    }
    this.applyFindingActions(goal, update, now);
    if (update.gateRequest) this.ensureGateStep(goal, update.planRevision, update.gateRequest.gate, update.gateRequest.reviewerAgent, update.gateRequest.reason);
    this.store.transitionGoal(goal.id, goal.status, { incrementLoop: true });
    let updated = this.store.updateGoalPlanRevision(goal.id, update.planRevision, update.phase);
    const targetStatus: GoalStatus = update.phase === 'final_review' || update.nextAction === 'review' ? 'final_review' : 'running';
    updated = await this.setGoalStatus(goal.id, targetStatus, update.phase);
    await this.mirror.writePlan(goal.workDir, plan);
    await this.publish({
      goalId: goal.id, type: 'leader.plan_updated', entityType: 'leader', entityId: goal.leaderAgent,
      payload: { revision: update.planRevision, assessment: update.assessment, nextAction: update.nextAction }, createdAt: now,
    });
    await this.writeSnapshot(goal.id);
    return updated;
  }

  private applyPlanChange(goal: OrchestrationGoalRecord, revision: number, change: PlanChange, now: number): void {
    const existing = this.store.getStep(change.stepId);
    if (existing && existing.goalId !== goal.id) throw new Error(`Step id already belongs to another goal: ${change.stepId}`);
    if (change.op === 'cancel') {
      if (existing && !isTerminalStepStatus(existing.status)) this.store.transitionStep(existing.id, 'cancelled');
      return;
    }
    if (change.op === 'update') {
      if (!existing) throw new Error(`Cannot update missing step: ${change.stepId}`);
      this.store.updateStep(existing.id, {
        planRevision: revision, phase: change.phase ?? existing.phase, agent: change.agent ?? existing.agent,
        objective: change.objective ?? existing.objective, priority: change.priority,
        dependencies: change.dependsOn, inputs: change.inputs, expectedOutputs: change.expectedOutputs,
        completionCriteria: change.completionCriteria,
      });
      if (existing.status === 'completed' || existing.status === 'failed') this.store.transitionStep(existing.id, 'rework');
      return;
    }
    if (existing) throw new Error(`Cannot add duplicate step: ${change.stepId}`);
    if (!change.agent || !change.phase || !change.objective) throw new Error(`Added step ${change.stepId} is incomplete.`);
    this.store.insertStep({
      id: change.stepId, goalId: goal.id, planRevision: revision, phase: change.phase,
      agent: change.agent, objective: change.objective, status: 'pending', priority: change.priority,
      dependencies: change.dependsOn, inputs: change.inputs, expectedOutputs: change.expectedOutputs,
      completionCriteria: change.completionCriteria, createdAt: now, updatedAt: now, version: 1,
    });
  }

  private applyFindingActions(goal: OrchestrationGoalRecord, update: LeaderPlanUpdate, now: number): void {
    for (const action of update.findings) {
      if (action.action === 'resolve' || action.action === 'waive') {
        this.store.updateFindingStatus(action.findingId, action.action === 'resolve' ? 'resolved' : 'waived', action.resolution);
        continue;
      }
      const existing = this.store.listFindings(goal.id).find((finding) => finding.id === action.findingId);
      this.store.upsertFinding({
        id: action.findingId, goalId: goal.id, sourceAgent: goal.leaderAgent,
        targetStepId: action.targetStepId ?? existing?.targetStepId,
        severity: action.severity ?? existing?.severity ?? 'major', status: 'open',
        title: action.title ?? existing?.title ?? action.findingId,
        details: action.details ?? existing?.details ?? 'Reopened by the leader.',
        createdAt: existing?.createdAt ?? now, updatedAt: now,
      });
    }
  }

  private ensureGateStep(goal: OrchestrationGoalRecord, revision: number, gate: string, reviewerAgent: string, reason: string): void {
    const id = `gate-${gate}-r${revision}`;
    if (this.store.getStep(id)) return;
    const dependencies = this.store.listSteps(goal.id)
      .filter((step) => !['review', 'final_review'].includes(step.phase) && step.status !== 'cancelled')
      .map((step) => step.id);
    const now = Date.now();
    this.store.insertStep({
      id, goalId: goal.id, planRevision: revision, phase: gate === 'final_review' ? 'final_review' : 'review',
      agent: reviewerAgent, objective: `Evaluate gate ${gate}: ${reason}`, status: 'pending', priority: 10_000,
      dependencies, inputs: [], expectedOutputs: [],
      completionCriteria: [`Return an explicit gateDecision for ${gate}.`],
      metadata: { gate }, createdAt: now, updatedAt: now, version: 1,
    });
  }

  private activateReadySteps(goalId: string): void {
    const steps = this.store.listSteps(goalId);
    const byId = new Map(steps.map((step) => [step.id, step]));
    for (const step of steps) {
      if (step.status !== 'pending' && step.status !== 'waiting' && step.status !== 'rework') continue;
      const dependencies = step.dependencies.map((id) => byId.get(id));
      if (dependencies.some((dependency) => !dependency)) continue;
      if (dependencies.every((dependency) => dependency && isTerminalStepStatus(dependency.status))) {
        this.store.transitionStep(step.id, 'ready');
      }
    }
  }

  private async dispatchSteps(goal: OrchestrationGoalRecord, steps: OrchestrationStepRecord[]): Promise<void> {
    const jobs = steps.map(async (step) => {
      const attempts = this.store.listAttempts(goal.id).filter((attempt) => attempt.stepId === step.id);
      const attempt: StepAttemptRecord = {
        id: randomUUID(), goalId: goal.id, stepId: step.id, attempt: attempts.length + 1,
        status: 'queued', createdAt: Date.now(),
      };
      this.store.transitionStep(step.id, 'queued');
      this.store.insertAttempt(attempt);
      this.store.transitionAttempt(attempt.id, 'running');
      this.store.transitionStep(step.id, 'running');
      await this.publish({
        goalId: goal.id, type: 'step.started', entityType: 'step', entityId: step.id,
        payload: { agent: step.agent, attemptId: attempt.id, attempt: attempt.attempt }, createdAt: Date.now(),
      });
      try {
        const dispatched = await this.dispatcher.dispatch(goal, step, attempt);
        await this.applyAgentResult(goal, step, attempt, dispatched);
      } catch (error) {
        await this.handleDispatchFailure(goal, step, attempt, error);
      }
    });
    await Promise.all(jobs);
  }

  private async applyAgentResult(
    goal: OrchestrationGoalRecord,
    step: OrchestrationStepRecord,
    attempt: StepAttemptRecord,
    dispatched: AgentDispatchResult
  ): Promise<void> {
    const result = dispatched.result;
    if (this.cancellationRequests.has(goal.id) || this.requireGoal(goal.id).status === 'cancelled') {
      const currentAttempt = this.store.getAttempt(attempt.id);
      if (currentAttempt?.status === 'running') this.store.transitionAttempt(attempt.id, 'cancelled');
      return;
    }
    await this.recordArtifacts(goal, step, attempt, result);
    this.recordFindings(goal, step, result);
    const attemptStatus = result.status === 'completed' ? 'completed' : result.status;
    this.store.transitionAttempt(attempt.id, attemptStatus, {
      runId: dispatched.runId, sessionId: dispatched.sessionId,
      result: result as unknown as Record<string, unknown>,
    });

    if (result.status === 'completed') {
      this.store.transitionStep(step.id, 'completed');
      if (step.phase === 'review' || step.phase === 'final_review' || step.metadata?.gate) {
        await this.recordGate(goal, step, result);
      }
    } else if (result.status === 'rework') {
      this.store.transitionStep(step.id, 'rework');
      if (attempt.attempt < this.maxAttemptsPerStep) this.store.transitionStep(step.id, 'ready');
      else await this.failGoal(goal.id, `Step ${step.id} exceeded ${this.maxAttemptsPerStep} attempts.`);
    } else if (result.status === 'blocked') {
      this.store.transitionStep(step.id, 'waiting');
      await this.setGoalStatus(goal.id, 'blocked', step.phase);
    } else {
      this.store.transitionStep(step.id, 'failed');
      if (attempt.attempt < this.maxAttemptsPerStep) this.store.transitionStep(step.id, 'ready');
      else await this.failGoal(goal.id, `Step ${step.id} failed ${this.maxAttemptsPerStep} times.`);
    }
    await this.publish({
      goalId: goal.id, type: `step.${result.status}`, entityType: 'step', entityId: step.id,
      payload: { agent: step.agent, attemptId: attempt.id, summary: result.summary }, createdAt: Date.now(),
    });
  }

  private async handleDispatchFailure(goal: OrchestrationGoalRecord, step: OrchestrationStepRecord, attempt: StepAttemptRecord, error: unknown): Promise<void> {
    const message = error instanceof Error ? error.message : String(error);
    if (this.cancellationRequests.has(goal.id) || this.requireGoal(goal.id).status === 'cancelled') {
      const currentAttempt = this.store.getAttempt(attempt.id);
      if (currentAttempt?.status === 'running') this.store.transitionAttempt(attempt.id, 'cancelled', { error: message });
      const currentStep = this.store.getStep(step.id);
      if (currentStep && !isTerminalStepStatus(currentStep.status)) this.store.transitionStep(step.id, 'cancelled');
      return;
    }
    this.store.transitionAttempt(attempt.id, 'failed', { error: message });
    this.store.transitionStep(step.id, 'failed');
    if (attempt.attempt < this.maxAttemptsPerStep) this.store.transitionStep(step.id, 'ready');
    else await this.failGoal(goal.id, `Step ${step.id} failed: ${message}`);
    await this.publish({
      goalId: goal.id, type: 'step.failed', entityType: 'step', entityId: step.id,
      payload: { agent: step.agent, attemptId: attempt.id, error: message }, createdAt: Date.now(),
    });
  }

  private recordFindings(goal: OrchestrationGoalRecord, step: OrchestrationStepRecord, result: AgentStepResult): void {
    const now = Date.now();
    for (const finding of result.findings) {
      this.store.upsertFinding({
        id: finding.id, goalId: goal.id, sourceStepId: step.id, sourceAgent: step.agent,
        targetStepId: finding.targetStepId, severity: finding.severity, status: 'open',
        title: finding.title, details: finding.details, createdAt: now, updatedAt: now,
      });
      if (BLOCKING_SEVERITIES.has(finding.severity) && finding.targetStepId) {
        const target = this.store.getStep(finding.targetStepId);
        if (target?.goalId === goal.id && (target.status === 'completed' || target.status === 'failed')) {
          this.store.transitionStep(target.id, 'rework');
        }
      }
    }
  }

  private async recordGate(goal: OrchestrationGoalRecord, step: OrchestrationStepRecord, result: AgentStepResult): Promise<void> {
    const gate = typeof step.metadata?.gate === 'string' ? step.metadata.gate : step.phase === 'final_review' ? 'final_review' : step.id;
    const decision = result.gateDecision ?? (result.status === 'completed' ? 'blocked' : result.status === 'rework' ? 'rework' : 'blocked');
    const now = Date.now();
    const artifacts = this.store.listArtifacts(goal.id);
    this.store.upsertGate({
      id: `${goal.id}:${gate}:r${step.planRevision}`, goalId: goal.id, gate,
      planRevision: step.planRevision, decision, reviewerAgent: step.agent,
      artifactChecksums: Object.fromEntries(artifacts.map((artifact) => [artifact.path, artifact.checksum])),
      evidence: result.completionEvidence, findings: result.findings.map((finding) => finding.id),
      reason: result.summary, createdAt: now, updatedAt: now,
    });
    await this.publish({
      goalId: goal.id, type: `gate.${decision}`, entityType: 'gate', entityId: gate,
      payload: { reviewerAgent: step.agent, evidence: result.completionEvidence }, createdAt: now,
    });
    if (decision === 'rework') {
      const reworkCount = this.store.listGates(goal.id).filter((item) => item.gate === gate && item.decision === 'rework').length;
      if (reworkCount > this.maxReworkRounds) {
        await this.failGoal(goal.id, `Gate ${gate} exceeded ${this.maxReworkRounds} rework rounds.`);
        return;
      }
      for (const dependencyId of step.dependencies) {
        const dependency = this.store.getStep(dependencyId);
        if (dependency?.status === 'completed') this.store.transitionStep(dependency.id, 'rework');
      }
      await this.setGoalStatus(goal.id, 'reworking', step.phase);
    } else if (decision === 'blocked') {
      await this.setGoalStatus(goal.id, 'blocked', step.phase);
    }
  }

  private async recordArtifacts(goal: OrchestrationGoalRecord, step: OrchestrationStepRecord, attempt: StepAttemptRecord, result: AgentStepResult): Promise<void> {
    for (const reported of result.artifacts) {
      const absolute = path.isAbsolute(reported.path)
        ? path.resolve(reported.path)
        : path.resolve(goal.workDir, 'agents', step.agent, reported.path);
      const relative = path.relative(goal.workDir, absolute);
      if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error(`Artifact is outside the work project: ${reported.path}`);
      const bytes = await fs.readFile(absolute);
      const now = Date.now();
      const artifact: ArtifactRecord = {
        id: randomUUID(), goalId: goal.id, stepId: step.id, attemptId: attempt.id,
        path: relative, checksum: createHash('sha256').update(bytes).digest('hex'), size: bytes.byteLength,
        kind: reported.kind, createdAt: now, updatedAt: now,
      };
      this.store.upsertArtifact(artifact);
      await this.publish({
        goalId: goal.id, type: 'artifact.recorded', entityType: 'artifact', entityId: artifact.path,
        payload: { stepId: step.id, checksum: artifact.checksum, size: artifact.size, kind: artifact.kind }, createdAt: now,
      });
    }
  }

  private async tryCompleteGoal(goalId: string): Promise<{ goal: OrchestrationGoalRecord; completed: boolean }> {
    let snapshot = this.store.getSnapshot(goalId);
    const blockers = snapshot.findings.filter((finding) => finding.status === 'open' && BLOCKING_SEVERITIES.has(finding.severity));
    if (blockers.length > 0) {
      const goal = await this.setGoalStatus(goalId, 'reworking', snapshot.goal.phase);
      return { goal, completed: false };
    }
    if (snapshot.steps.some((step) => !isTerminalStepStatus(step.status))) return { goal: snapshot.goal, completed: false };
    const finalGate = snapshot.gates.filter((gate) => gate.gate === 'final_review').at(-1);
    if (this.requireFinalReview && finalGate?.decision !== 'pass') {
      this.ensureGateStep(snapshot.goal, snapshot.goal.planRevision, 'final_review', this.reviewerAgent, 'Verify the complete goal and all artifacts.');
      const goal = await this.setGoalStatus(goalId, 'final_review', 'final_review');
      this.activateReadySteps(goalId);
      await this.writeSnapshot(goalId);
      return { goal, completed: false };
    }
    snapshot = this.store.getSnapshot(goalId);
    let goal = snapshot.goal;
    if (goal.status !== 'final_review') goal = await this.setGoalStatus(goalId, 'final_review', 'final_review');
    goal = this.store.transitionGoal(goalId, 'completed', { phase: 'complete', completedAt: Date.now() });
    await this.publishGoalStatus(goal);
    await this.writeSnapshot(goalId);
    return { goal, completed: true };
  }

  private async failGoal(goalId: string, error: string): Promise<OrchestrationGoalRecord> {
    const current = this.requireGoal(goalId);
    if (current.status === 'failed') return current;
    const goal = this.store.transitionGoal(goalId, 'failed');
    await this.publish({
      goalId, type: 'goal.failed', entityType: 'goal', entityId: goalId,
      payload: { error }, createdAt: Date.now(),
    });
    await this.writeSnapshot(goalId);
    return goal;
  }

  private async setGoalStatus(goalId: string, status: GoalStatus, phase: GoalPhase): Promise<OrchestrationGoalRecord> {
    const current = this.requireGoal(goalId);
    if (current.status === status && current.phase === phase) return current;
    const goal = this.store.transitionGoal(goalId, status, { phase });
    await this.publishGoalStatus(goal);
    return goal;
  }

  private requireGoal(goalId: string): OrchestrationGoalRecord {
    const goal = this.store.getGoal(goalId);
    if (!goal) throw new Error(`Goal not found: ${goalId}`);
    return goal;
  }

  private async publishGoalStatus(goal: OrchestrationGoalRecord): Promise<void> {
    await this.publish({
      goalId: goal.id, type: 'goal.status', entityType: 'goal', entityId: goal.id,
      payload: { status: goal.status, phase: goal.phase, version: goal.version }, createdAt: Date.now(),
    });
  }

  private async publish(event: OrchestrationEventRecord): Promise<void> {
    event.id = this.store.insertEvent(event);
    const goal = this.requireGoal(event.goalId);
    await this.mirror.appendEvent(goal.workDir, event);
    this.emitter.emit('event', event);
  }

  private async writeSnapshot(goalId: string): Promise<void> {
    await this.mirror.writeSnapshot(this.store.getSnapshot(goalId));
  }
}
