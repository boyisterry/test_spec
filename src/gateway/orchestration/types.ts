export type GoalStatus =
  | 'draft'
  | 'planning'
  | 'running'
  | 'waiting_input'
  | 'blocked'
  | 'paused'
  | 'reworking'
  | 'final_review'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type GoalPhase =
  | 'intake'
  | 'planning'
  | 'analysis'
  | 'cases'
  | 'review'
  | 'execution'
  | 'retrospective'
  | 'final_review'
  | 'complete';

export type StepStatus =
  | 'pending'
  | 'ready'
  | 'queued'
  | 'running'
  | 'waiting'
  | 'rework'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'skipped';

export type AttemptStatus = 'queued' | 'running' | 'completed' | 'rework' | 'blocked' | 'failed' | 'cancelled' | 'interrupted';
export type GateDecision = 'pending' | 'pass' | 'rework' | 'blocked' | 'waived';
export type FindingSeverity = 'critical' | 'major' | 'minor' | 'suggestion';
export type FindingStatus = 'open' | 'in_progress' | 'resolved' | 'waived';

export interface OrchestrationGoalRecord {
  id: string;
  projectRoot: string;
  workProject: string;
  workDir: string;
  objective: string;
  status: GoalStatus;
  phase: GoalPhase;
  leaderAgent: string;
  leaderSessionId?: string;
  planRevision: number;
  loopCount: number;
  maxLoops: number;
  metadata?: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
  version: number;
}

export interface OrchestrationPlanRecord {
  id: string;
  goalId: string;
  revision: number;
  assessment: string;
  createdBy: string;
  payload: Record<string, unknown>;
  createdAt: number;
}

export interface OrchestrationStepRecord {
  id: string;
  goalId: string;
  planRevision: number;
  phase: GoalPhase;
  agent: string;
  objective: string;
  status: StepStatus;
  priority: number;
  dependencies: string[];
  inputs: string[];
  expectedOutputs: string[];
  completionCriteria: string[];
  metadata?: Record<string, unknown>;
  createdAt: number;
  updatedAt: number;
  version: number;
}

export interface StepAttemptRecord {
  id: string;
  goalId: string;
  stepId: string;
  attempt: number;
  runId?: string;
  sessionId?: string;
  status: AttemptStatus;
  result?: Record<string, unknown>;
  error?: string;
  startedAt?: number;
  finishedAt?: number;
  createdAt: number;
}

export interface GateEvaluationRecord {
  id: string;
  goalId: string;
  gate: string;
  planRevision: number;
  decision: GateDecision;
  reviewerAgent?: string;
  artifactChecksums: Record<string, string>;
  evidence: string[];
  findings: string[];
  reason?: string;
  createdAt: number;
  updatedAt: number;
}

export interface OrchestrationFindingRecord {
  id: string;
  goalId: string;
  sourceStepId?: string;
  sourceAgent: string;
  targetStepId?: string;
  severity: FindingSeverity;
  status: FindingStatus;
  title: string;
  details: string;
  resolution?: string;
  createdAt: number;
  updatedAt: number;
}

export interface ArtifactRecord {
  id: string;
  goalId: string;
  stepId: string;
  attemptId: string;
  path: string;
  checksum: string;
  size: number;
  kind: 'created' | 'modified' | 'verified';
  createdAt: number;
  updatedAt: number;
}

export interface OrchestrationEventRecord {
  id?: number;
  goalId: string;
  type: string;
  entityType: 'goal' | 'plan' | 'step' | 'attempt' | 'gate' | 'finding' | 'artifact' | 'leader';
  entityId: string;
  payload: Record<string, unknown>;
  createdAt: number;
}

export interface GoalLeaseRecord {
  goalId: string;
  owner: string;
  expiresAt: number;
  updatedAt: number;
}

export interface GoalSnapshot {
  goal: OrchestrationGoalRecord;
  plans: OrchestrationPlanRecord[];
  steps: OrchestrationStepRecord[];
  attempts: StepAttemptRecord[];
  gates: GateEvaluationRecord[];
  findings: OrchestrationFindingRecord[];
  artifacts: ArtifactRecord[];
}
