import type { AttemptStatus, GoalStatus, StepStatus } from './types.js';

const GOAL_TRANSITIONS: Record<GoalStatus, GoalStatus[]> = {
  draft: ['planning', 'cancelled'],
  planning: ['running', 'waiting_input', 'blocked', 'paused', 'final_review', 'failed', 'cancelled'],
  running: ['waiting_input', 'blocked', 'paused', 'reworking', 'final_review', 'failed', 'cancelled'],
  waiting_input: ['running', 'blocked', 'paused', 'cancelled'],
  blocked: ['planning', 'running', 'reworking', 'paused', 'failed', 'cancelled'],
  paused: ['planning', 'running', 'reworking', 'final_review', 'cancelled'],
  reworking: ['running', 'waiting_input', 'blocked', 'paused', 'final_review', 'failed', 'cancelled'],
  final_review: ['reworking', 'blocked', 'paused', 'completed', 'failed', 'cancelled'],
  completed: [],
  failed: ['planning', 'reworking', 'cancelled'],
  cancelled: [],
};

const STEP_TRANSITIONS: Record<StepStatus, StepStatus[]> = {
  pending: ['ready', 'waiting', 'cancelled', 'skipped'],
  ready: ['queued', 'waiting', 'cancelled', 'skipped'],
  queued: ['running', 'failed', 'cancelled'],
  running: ['waiting', 'rework', 'completed', 'failed', 'cancelled'],
  waiting: ['ready', 'running', 'failed', 'cancelled', 'skipped'],
  rework: ['ready', 'queued', 'cancelled'],
  completed: ['rework'],
  failed: ['ready', 'rework', 'cancelled'],
  cancelled: [],
  skipped: ['ready'],
};

const ATTEMPT_TRANSITIONS: Record<AttemptStatus, AttemptStatus[]> = {
  queued: ['running', 'failed', 'cancelled', 'interrupted'],
  running: ['completed', 'rework', 'blocked', 'failed', 'cancelled', 'interrupted'],
  completed: [],
  rework: [],
  blocked: [],
  failed: [],
  cancelled: [],
  interrupted: ['queued', 'cancelled'],
};

export function assertGoalTransition(from: GoalStatus, to: GoalStatus): void {
  assertTransition('goal', from, to, GOAL_TRANSITIONS[from]);
}

export function assertStepTransition(from: StepStatus, to: StepStatus): void {
  assertTransition('step', from, to, STEP_TRANSITIONS[from]);
}

export function assertAttemptTransition(from: AttemptStatus, to: AttemptStatus): void {
  assertTransition('attempt', from, to, ATTEMPT_TRANSITIONS[from]);
}

export function isTerminalGoalStatus(status: GoalStatus): boolean {
  return status === 'completed' || status === 'cancelled';
}

export function isTerminalStepStatus(status: StepStatus): boolean {
  return status === 'completed' || status === 'cancelled' || status === 'skipped';
}

function assertTransition(kind: string, from: string, to: string, allowed: string[]): void {
  if (from === to) {
    return;
  }
  if (!allowed.includes(to)) {
    throw new Error(`Invalid ${kind} transition: ${from} -> ${to}`);
  }
}
