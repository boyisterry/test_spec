export type GatewayRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';
export type GatewaySessionStatus = 'running' | 'completed' | 'failed' | 'cancelled';
export type GatewayMessageRole = 'user' | 'assistant' | 'system';

export type GatewayAgentEventKind =
  | 'started'
  | 'message'
  | 'tool_call'
  | 'tool_result'
  | 'status'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface GatewaySessionRecord {
  id: string;
  agent: string;
  status: GatewaySessionStatus;
  createdAt: number;
  updatedAt: number;
  metadata?: Record<string, unknown>;
}

export interface GatewayRunRecord {
  id: string;
  sessionId: string;
  agent: string;
  status: GatewayRunStatus;
  cwd: string;
  prompt: string;
  processId?: number;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface GatewayMessageRecord {
  id?: number;
  sessionId: string;
  runId?: string;
  role: GatewayMessageRole;
  content: string;
  agentName?: string;
  parentAgentName?: string;
  instanceId?: string;
  rawEventId?: number;
  toolCalls?: unknown[];
  createdAt: number;
}

export interface GatewayRawEventRecord {
  id?: number;
  sessionId: string;
  runId?: string;
  eventType: string;
  eventData: unknown;
  createdAt: number;
}

export interface GatewayAgentEventRecord {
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
  rawEventId?: number;
  createdAt: number;
}

export type GatewayFileChangeKind = 'created' | 'modified' | 'deleted';

export interface GatewayFileChangeRecord {
  id?: number;
  runId: string;
  sessionId: string;
  path: string;
  absolutePath: string;
  changeKind: GatewayFileChangeKind;
  size?: number;
  additions?: number;
  deletions?: number;
  isBinary?: boolean;
  createdAt: number;
  updatedAt: number;
}
