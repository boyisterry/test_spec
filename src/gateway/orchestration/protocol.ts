import { z } from 'zod';

const GoalPhaseSchema = z.enum([
  'intake', 'planning', 'analysis', 'cases', 'review', 'execution',
  'retrospective', 'final_review', 'complete',
]);

export const PlanChangeSchema = z.object({
  op: z.enum(['add', 'update', 'cancel']),
  stepId: z.string().min(1),
  agent: z.string().min(1).optional(),
  phase: GoalPhaseSchema.optional(),
  objective: z.string().min(1).optional(),
  dependsOn: z.array(z.string()).default([]),
  inputs: z.array(z.string()).default([]),
  expectedOutputs: z.array(z.string()).default([]),
  completionCriteria: z.array(z.string()).default([]),
  priority: z.number().int().min(0).default(100),
});

export const FindingActionSchema = z.object({
  findingId: z.string().min(1),
  action: z.enum(['create', 'reopen', 'resolve', 'waive']),
  targetStepId: z.string().optional(),
  severity: z.enum(['critical', 'major', 'minor', 'suggestion']).optional(),
  title: z.string().optional(),
  details: z.string().optional(),
  resolution: z.string().optional(),
});

export const LeaderPlanUpdateSchema = z.object({
  schemaVersion: z.literal(1),
  goalId: z.string().min(1),
  planRevision: z.number().int().min(0),
  phase: GoalPhaseSchema,
  assessment: z.string().min(1),
  completedStepIds: z.array(z.string()).default([]),
  planChanges: z.array(PlanChangeSchema).default([]),
  findings: z.array(FindingActionSchema).default([]),
  gateRequest: z.object({
    gate: z.string().min(1),
    reviewerAgent: z.string().min(1),
    reason: z.string().min(1),
  }).nullable().default(null),
  nextAction: z.enum(['dispatch', 'review', 'wait_user', 'request_complete']),
  userBlocker: z.string().nullable().default(null),
});

export const AgentArtifactResultSchema = z.object({
  path: z.string().min(1),
  kind: z.enum(['created', 'modified', 'verified']),
  description: z.string().optional(),
});

export const AgentFindingResultSchema = z.object({
  id: z.string().min(1),
  severity: z.enum(['critical', 'major', 'minor', 'suggestion']),
  title: z.string().min(1),
  details: z.string().min(1),
  targetStepId: z.string().optional(),
});

export const AgentStepResultSchema = z.object({
  schemaVersion: z.literal(1),
  goalId: z.string().min(1),
  stepId: z.string().min(1),
  attemptId: z.string().min(1),
  status: z.enum(['completed', 'rework', 'blocked', 'failed']),
  summary: z.string().min(1),
  artifacts: z.array(AgentArtifactResultSchema).default([]),
  findings: z.array(AgentFindingResultSchema).default([]),
  completionEvidence: z.array(z.string()).default([]),
  recommendedNextSteps: z.array(z.string()).default([]),
  gateDecision: z.enum(['pass', 'rework', 'blocked']).nullable().default(null),
});

export type LeaderPlanUpdate = z.infer<typeof LeaderPlanUpdateSchema>;
export type PlanChange = z.infer<typeof PlanChangeSchema>;
export type AgentStepResult = z.infer<typeof AgentStepResultSchema>;

export const LEADER_PLAN_UPDATE_JSON_SCHEMA = z.toJSONSchema(LeaderPlanUpdateSchema) as Record<string, unknown>;
export const AGENT_STEP_RESULT_JSON_SCHEMA = z.toJSONSchema(AgentStepResultSchema) as Record<string, unknown>;
