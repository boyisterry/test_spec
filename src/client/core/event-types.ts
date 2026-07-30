import type { RuntimeEvent, RuntimeRunHandle, RuntimeRunStatus } from '../../gateway/service/index.js';
import type {
  GatewayAgentEventKind,
  GatewayAgentEventRecord,
  GatewayFileChangeRecord,
  GatewayMessageRecord,
  GatewayRunRecord,
  GatewaySessionRecord,
} from '../../gateway/store/types.js';

export type ClientRunStatus = RuntimeRunStatus;
export type ClientRuntimeEvent = RuntimeEvent;
export type ClientRunHandle = RuntimeRunHandle;

export interface ClientRun {
  id: string;
  sessionId: string;
  agent: string;
  status: ClientRunStatus;
  createdAt?: number;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
}

export interface ClientMessage {
  id?: number;
  sessionId: string;
  runId?: string;
  role: GatewayMessageRecord['role'];
  content: string;
  agentName?: string;
  parentAgentName?: string;
  instanceId?: string;
  createdAt: number;
}

export interface ClientSession {
  id: string;
  agent: string;
  status: GatewaySessionRecord['status'];
  createdAt: number;
  updatedAt: number;
  metadata?: Record<string, unknown>;
  lastMessage?: ClientMessage;
  runCount?: number;
}

export interface ClientAgentEvent {
  id?: number;
  runId: string;
  sessionId: string;
  agentName: string;
  parentAgentName?: string;
  instanceId?: string;
  eventKind: GatewayAgentEventKind;
  title?: string;
  content?: string;
  status?: string;
  createdAt: number;
}

export interface ClientRunTimelineItem {
  id: string;
  runId: string;
  sessionId?: string;
  agentName: string;
  parentAgentName?: string;
  instanceId?: string;
  kind: string;
  title: string;
  content?: string;
  status?: string;
  createdAt: number;
}

export interface ClientRunAgentInstanceSummary {
  instanceId: string;
  agentName: string;
  parentAgentName?: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  eventCount: number;
  eventKinds: string[];
  startedAt: number;
  lastEventAt: number;
}

export interface ClientRunAgentSummary {
  agentName: string;
  parentAgentNames: string[];
  eventCount: number;
  eventKinds: string[];
  lastEventAt: number;
  status: 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
  activeInstanceCount: number;
  instances: ClientRunAgentInstanceSummary[];
}

export type ClientFileChange = GatewayFileChangeRecord;

export function isFinalRuntimeEvent(event: RuntimeEvent): boolean {
  return (
    event.type === 'run.completed' ||
    event.type === 'run.failed' ||
    event.type === 'run.cancelled' ||
    event.type === 'run.conflict'
  );
}

export function toClientRun(record: GatewayRunRecord): ClientRun {
  return {
    id: record.id,
    sessionId: record.sessionId,
    agent: record.agent,
    status: record.status,
    createdAt: record.createdAt,
    startedAt: record.startedAt,
    finishedAt: record.finishedAt,
    error: record.error,
  };
}

export function toClientMessage(record: GatewayMessageRecord): ClientMessage {
  return {
    id: record.id,
    sessionId: record.sessionId,
    runId: record.runId,
    role: record.role,
    content: record.content,
    agentName: record.agentName,
    parentAgentName: record.parentAgentName,
    instanceId: record.instanceId,
    createdAt: record.createdAt,
  };
}

export function toClientSession(record: GatewaySessionRecord, options: {
  lastMessage?: GatewayMessageRecord;
  runCount?: number;
} = {}): ClientSession {
  return {
    id: record.id,
    agent: record.agent,
    status: record.status,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    metadata: record.metadata,
    lastMessage: options.lastMessage ? toClientMessage(options.lastMessage) : undefined,
    runCount: options.runCount,
  };
}

export function toClientAgentEvent(record: GatewayAgentEventRecord): ClientAgentEvent {
  return {
    id: record.id,
    runId: record.runId,
    sessionId: record.sessionId,
    agentName: record.agentName,
    parentAgentName: record.parentAgentName,
    instanceId: record.instanceId,
    eventKind: record.eventKind,
    title: record.title,
    content: record.content,
    status: record.status,
    createdAt: record.createdAt,
  };
}

export function toClientTimelineItem(record: GatewayAgentEventRecord): ClientRunTimelineItem {
  return {
    id: `agent-event-${record.id ?? `${record.runId}-${record.createdAt}`}`,
    runId: record.runId,
    sessionId: record.sessionId,
    agentName: record.agentName,
    parentAgentName: record.parentAgentName,
    instanceId: record.instanceId,
    kind: record.eventKind,
    title: record.title ?? record.eventKind,
    content: record.content,
    status: record.status,
    createdAt: record.createdAt,
  };
}
