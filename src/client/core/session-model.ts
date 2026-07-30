import type { RuntimeEvent } from '../../gateway/service/index.js';
import type {
  GatewayAgentEventRecord,
  GatewayMessageRecord,
  GatewayRawEventRecord,
  GatewayRunRecord,
  GatewaySessionRecord,
} from '../../gateway/store/types.js';
import {
  toClientAgentEvent,
  toClientTimelineItem,
  toClientMessage,
  toClientRun,
  toClientSession,
  type ClientAgentEvent,
  type ClientFileChange,
  type ClientRunAgentInstanceSummary,
  type ClientRunAgentSummary,
  type ClientRunTimelineItem,
  type ClientMessage,
  type ClientRun,
  type ClientSession,
} from './event-types.js';
import { normalizeRuntimeStreamEvents, type ClientStreamUpdate } from './stream-format.js';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringField(record: Record<string, unknown>, ...fields: string[]): string | undefined {
  for (const field of fields) {
    const value = record[field];
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }
  return undefined;
}

export class TestSpecClientState {
  activeRunId?: string;
  activeSessionId?: string;
  readonly runs = new Map<string, ClientRun>();
  readonly sessions = new Map<string, ClientSession>();
  readonly messagesBySession = new Map<string, ClientMessage[]>();
  readonly agentEventsByRun = new Map<string, ClientAgentEvent[]>();
  readonly fileChangesByRun = new Map<string, ClientFileChange[]>();
  readonly timelineByRun = new Map<string, ClientRunTimelineItem[]>();
  readonly recentEventsByRun = new Map<string, RuntimeEvent[]>();
  readonly streamingTextByRun = new Map<string, string>();
  readonly agentSummariesByRun = new Map<string, ClientRunAgentSummary[]>();
  private readonly agentTasksByRun = new Map<string, Map<string, RuntimeAgentTaskContext>>();

  applyRuntimeEvent(event: RuntimeEvent): void {
    if (event.sessionId) {
      this.activeSessionId = event.sessionId;
    }

    if (event.type === 'run.queued' && event.runId && event.sessionId && event.agent && event.status) {
      this.activeRunId = event.runId;
      this.runs.set(event.runId, {
        id: event.runId,
        sessionId: event.sessionId,
        agent: event.agent,
        status: event.status,
        createdAt: event.createdAt,
      });
      this.appendTimelineItem({
        id: `run-${event.runId}-queued`,
        runId: event.runId,
        sessionId: event.sessionId,
        agentName: event.agent,
        kind: 'queued',
        title: 'Run queued',
        status: event.status,
        createdAt: event.createdAt,
      });
      return;
    }

    if (event.type === 'run.running' && event.runId && event.sessionId && event.agent && event.status) {
      this.activeRunId = event.runId;
      const current = this.runs.get(event.runId);
      this.runs.set(event.runId, {
        id: event.runId,
        sessionId: event.sessionId,
        agent: event.agent,
        status: event.status,
        createdAt: current?.createdAt ?? event.createdAt,
        startedAt: event.createdAt,
      });
      this.appendTimelineItem({
        id: `run-${event.runId}-running`,
        runId: event.runId,
        sessionId: event.sessionId,
        agentName: event.agent,
        kind: 'running',
        title: 'Run started',
        status: event.status,
        createdAt: event.createdAt,
      });
      this.rememberRuntimeEvent(event);
      return;
    }

    if (event.type === 'run.file_changes' && event.runId && event.fileChanges) {
      this.upsertFileChanges(event.runId, event.fileChanges);
      this.rememberRuntimeEvent(event);
      return;
    }

    if (
      event.type === 'run.completed' ||
      event.type === 'run.failed' ||
      event.type === 'run.cancelled' ||
      event.type === 'run.conflict'
    ) {
      if (event.runId) {
        const current = this.runs.get(event.runId);
        this.runs.set(event.runId, {
          id: event.runId,
          sessionId: event.sessionId ?? current?.sessionId ?? '',
          agent: event.agent ?? current?.agent ?? '',
          status: event.status ?? 'failed',
          createdAt: current?.createdAt,
          startedAt: current?.startedAt,
          finishedAt: event.createdAt,
          error: event.error,
        });
        this.streamingTextByRun.delete(event.runId);
        if (this.activeRunId === event.runId) {
          this.activeRunId = undefined;
        }
        this.appendTimelineItem({
          id: `run-${event.runId}-${event.type}`,
          runId: event.runId,
          sessionId: event.sessionId,
          agentName: event.agent ?? current?.agent ?? '',
          kind: event.type.replace('run.', ''),
          title: event.type.replace('run.', 'Run '),
          status: event.status,
          content: event.error,
          createdAt: event.createdAt,
        });
      }
      this.rememberRuntimeEvent(event);
      return;
    }

    const streams = normalizeRuntimeStreamEvents(event);
    for (const stream of streams) {
      if (stream.kind === 'assistant_delta' && event.runId && stream.text) {
        this.streamingTextByRun.set(
          event.runId,
          `${this.streamingTextByRun.get(event.runId) ?? ''}${stream.text}`
        );
      }
    }
    if (event.type === 'stream.event' && event.runId) {
      const taskContext = this.resolveRuntimeAgentTask(event);
      for (const [index, stream] of streams.entries()) {
        if (stream.kind !== 'assistant_delta') {
          this.appendTimelineItem(timelineItemFromRuntimeEvent(event, taskContext, stream, index));
        }
      }
      if (streams.some((stream) => stream.kind !== 'assistant_delta')) {
        this.rememberRuntimeEvent(event);
      }
    }
  }

  setSessions(records: GatewaySessionRecord[], options: {
    lastMessagesBySession?: Map<string, GatewayMessageRecord>;
    runCountsBySession?: Map<string, number>;
  } = {}): void {
    this.sessions.clear();
    for (const record of records) {
      this.sessions.set(record.id, toClientSession(record, {
        lastMessage: options.lastMessagesBySession?.get(record.id),
        runCount: options.runCountsBySession?.get(record.id),
      }));
    }
  }

  setMessages(sessionId: string, records: GatewayMessageRecord[]): void {
    this.messagesBySession.set(sessionId, records.map(toClientMessage));
  }

  setRuns(records: GatewayRunRecord[]): void {
    for (const record of records) {
      const run = toClientRun(record);
      this.runs.set(record.id, run);
      this.mergeTimelineItems(record.id, this.timelineItemsForRun(run));
    }
  }

  setAgentEvents(runId: string, records: GatewayAgentEventRecord[]): void {
    const clientEvents = records.map(toClientAgentEvent);
    this.agentEventsByRun.set(runId, clientEvents);
    const lifecycleItems = (this.timelineByRun.get(runId) ?? [])
      .filter((item) => item.id.startsWith(`run-${runId}-`));
    this.timelineByRun.set(
      runId,
      [...lifecycleItems, ...records.map(toClientTimelineItem)]
        .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id))
        .slice(-200)
    );
    const masterAgent = this.runs.get(runId)?.agent;
    this.agentSummariesByRun.set(
      runId,
      buildAgentSummaries(clientEvents.filter((event) => event.agentName !== masterAgent))
    );
  }

  setRawEvents(records: GatewayRawEventRecord[], fallback: { agent?: string } = {}): void {
    const items: ClientRunTimelineItem[] = [];
    for (const record of records) {
      if (!record.runId) {
        continue;
      }
      const runtimeEvent: RuntimeEvent = {
        type: 'stream.event',
        runId: record.runId,
        sessionId: record.sessionId,
        agent: fallback.agent,
        event: {
          rawEventId: record.id ?? 0,
          eventType: record.eventType,
          eventData: record.eventData,
          createdAt: record.createdAt,
        },
        createdAt: record.createdAt,
      };
      const taskContext = this.resolveRuntimeAgentTask(runtimeEvent);
      for (const [index, stream] of normalizeRuntimeStreamEvents(runtimeEvent).entries()) {
        const item = timelineItemFromRuntimeEvent(runtimeEvent, taskContext, stream, index);
        if (item) {
          items.push(item);
        }
      }
    }
    const byRun = new Map<string, ClientRunTimelineItem[]>();
    for (const item of items) {
      const bucket = byRun.get(item.runId) ?? [];
      bucket.push(item);
      byRun.set(item.runId, bucket);
    }
    for (const [runId, runItems] of byRun) {
      if (!this.agentEventsByRun.has(runId)) {
        this.mergeTimelineItems(runId, runItems);
      }
    }
  }

  setFileChanges(runId: string, records: ClientFileChange[]): void {
    this.fileChangesByRun.set(runId, [...records]);
  }

  resetActiveSession(): void {
    this.activeRunId = undefined;
    this.activeSessionId = undefined;
  }

  private upsertFileChanges(runId: string, records: ClientFileChange[]): void {
    const byPath = new Map((this.fileChangesByRun.get(runId) ?? []).map((record) => [record.path, record]));
    for (const record of records) {
      byPath.set(record.path, record);
    }
    this.fileChangesByRun.set(
      runId,
      [...byPath.values()].sort((left, right) => left.updatedAt - right.updatedAt || left.path.localeCompare(right.path))
    );
  }

  private appendTimelineItem(item: ClientRunTimelineItem | undefined): void {
    if (!item) {
      return;
    }
    this.mergeTimelineItems(item.runId, [item]);
  }

  private mergeTimelineItems(runId: string, items: ClientRunTimelineItem[]): void {
    if (items.length === 0) {
      return;
    }
    const byId = new Map((this.timelineByRun.get(runId) ?? []).map((item) => [item.id, item]));
    for (const item of items) {
      byId.set(item.id, item);
    }
    this.timelineByRun.set(
      runId,
      [...byId.values()]
        .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id))
        .slice(-200)
    );
    this.agentSummariesByRun.set(
      runId,
      buildAgentSummariesFromTimeline(this.timelineByRun.get(runId) ?? [], this.runs.get(runId)?.agent)
    );
  }

  private timelineItemsForRun(run: ClientRun): ClientRunTimelineItem[] {
    const items: ClientRunTimelineItem[] = [];
    if (run.createdAt) {
      items.push({
        id: `run-${run.id}-queued`,
        runId: run.id,
        sessionId: run.sessionId,
        agentName: run.agent,
        kind: 'queued',
        title: 'Run queued',
        status: run.status,
        createdAt: run.createdAt,
      });
    }
    if (run.finishedAt && (run.status === 'completed' || run.status === 'failed' || run.status === 'cancelled')) {
      items.push({
        id: `run-${run.id}-run.${run.status}`,
        runId: run.id,
        sessionId: run.sessionId,
        agentName: run.agent,
        kind: run.status,
        title: `Run ${run.status}`,
        status: run.status,
        content: run.error,
        createdAt: run.finishedAt,
      });
    }
    return items;
  }

  private rememberRuntimeEvent(event: RuntimeEvent): void {
    if (!event.runId) {
      return;
    }
    const events = this.recentEventsByRun.get(event.runId) ?? [];
    this.recentEventsByRun.set(event.runId, [...events, event].slice(-80));
  }

  private resolveRuntimeAgentTask(event: RuntimeEvent): RuntimeAgentTaskContext | undefined {
    if (!event.runId || !event.event || !isRecord(event.event.eventData)) {
      return undefined;
    }
    const record = event.event.eventData;
    const tasks = this.agentTasksByRun.get(event.runId) ?? new Map<string, RuntimeAgentTaskContext>();
    this.agentTasksByRun.set(event.runId, tasks);
    const invocation = subagentInvocationFromEvent(record);
    if (invocation) {
      const caller = directSubagentNameFromEvent(record) ?? event.agent ?? 'agent';
      const context = {
        agentName: invocation.agentName,
        parentAgentName: caller,
        instanceId: invocation.instanceId,
      };
      tasks.set(invocation.instanceId, context);
      return context;
    }
    const ids = [
      stringField(record, 'task_id', 'taskId'),
      stringField(record, 'tool_use_id', 'toolUseId'),
      stringField(record, 'parent_tool_use_id'),
    ];
    const existing = ids.map((id) => id ? tasks.get(id) : undefined).find(Boolean);
    const directAgent = directSubagentNameFromEvent(record);
    if (record.type === 'system' && stringField(record, 'subtype') === 'task_started' && directAgent) {
      const context = existing ?? {
        agentName: directAgent,
        parentAgentName: event.agent ?? 'agent',
        instanceId: stringField(record, 'tool_use_id', 'toolUseId', 'task_id', 'taskId') ?? `${directAgent}-${event.createdAt}`,
      };
      for (const id of ids) {
        if (id) {
          tasks.set(id, context);
        }
      }
      return context;
    }
    return existing;
  }
}

interface RuntimeAgentTaskContext {
  agentName: string;
  parentAgentName: string;
  instanceId: string;
}

function buildAgentSummaries(events: ClientAgentEvent[]): ClientRunAgentSummary[] {
  const grouped = new Map<string, ClientRunAgentSummary>();
  const instanceBuckets = new Map<string, ClientRunAgentInstanceSummary[]>();
  const instancesByKey = new Map<string, ClientRunAgentInstanceSummary>();

  for (const event of events) {
    const summary = grouped.get(event.agentName) ?? {
      agentName: event.agentName,
      parentAgentNames: [],
      eventCount: 0,
      eventKinds: [],
      lastEventAt: 0,
      status: 'queued',
      activeInstanceCount: 0,
      instances: [],
    };
    summary.eventCount += 1;
    summary.lastEventAt = Math.max(summary.lastEventAt, event.createdAt);
    if (event.parentAgentName && !summary.parentAgentNames.includes(event.parentAgentName)) {
      summary.parentAgentNames.push(event.parentAgentName);
    }
    if (!summary.eventKinds.includes(event.eventKind)) {
      summary.eventKinds.push(event.eventKind);
    }

    const instanceKey = `${event.agentName}::${event.instanceId ?? 'default'}`;
    let instance = instancesByKey.get(instanceKey);
    if (!instance) {
      instance = {
        instanceId: event.instanceId ?? `${event.agentName}#1`,
        agentName: event.agentName,
        parentAgentName: event.parentAgentName,
        status: statusFromAgentEvent(event),
        eventCount: 0,
        eventKinds: [],
        startedAt: event.createdAt,
        lastEventAt: event.createdAt,
      };
      instancesByKey.set(instanceKey, instance);
      const bucket = instanceBuckets.get(event.agentName) ?? [];
      bucket.push(instance);
      instanceBuckets.set(event.agentName, bucket);
    }

    instance.eventCount += 1;
    instance.status = statusFromAgentEvent(event, instance.status);
    instance.lastEventAt = Math.max(instance.lastEventAt, event.createdAt);
    if (!instance.eventKinds.includes(event.eventKind)) {
      instance.eventKinds.push(event.eventKind);
    }

    grouped.set(event.agentName, summary);
  }

  for (const summary of grouped.values()) {
    summary.instances = (instanceBuckets.get(summary.agentName) ?? [])
      .sort((left, right) => left.startedAt - right.startedAt || left.instanceId.localeCompare(right.instanceId));
    summary.parentAgentNames.sort((left, right) => left.localeCompare(right));
    summary.eventKinds.sort((left, right) => left.localeCompare(right));
    summary.activeInstanceCount = summary.instances.filter((instance) => instance.status === 'queued' || instance.status === 'running').length;
    summary.status = aggregateAgentStatus(summary.instances);
  }

  return [...grouped.values()].sort((left, right) => right.lastEventAt - left.lastEventAt || left.agentName.localeCompare(right.agentName));
}

function timelineItemFromRuntimeEvent(
  event: RuntimeEvent,
  taskContext: RuntimeAgentTaskContext | undefined,
  stream: ClientStreamUpdate,
  streamIndex = 0
): ClientRunTimelineItem | undefined {
  if (!event.runId || !event.event) {
    return undefined;
  }
  const data = event.event.eventData;
  const record = isRecord(data) ? data : {};
  const invocation = subagentInvocationFromEvent(record);
  const directSubAgent = directSubagentNameFromEvent(record);
  const usesTaskContext = stream.kind === 'tool_call' || Boolean(directSubAgent) ||
    (record.type === 'system' && Boolean(taskContext));
  const agentName = stream.agentName ?? stringField(record, 'agentName', 'agent_name', 'agent') ??
    (usesTaskContext ? taskContext?.agentName : undefined) ??
    (stream.kind === 'tool_call' ? invocation?.agentName : directSubAgent) ??
    event.agent ?? 'agent';
  const parentAgentName = stringField(record, 'parentAgentName', 'parent_agent_name') ??
    (usesTaskContext ? taskContext?.parentAgentName : undefined) ??
    (agentName !== event.agent ? event.agent : undefined);
  const title = timelineTitle(event.event.eventType, record, stream);
  const content = stream.text ?? (typeof data === 'string' ? data : undefined);
  const taskStatus = taskStatusFromRuntimeRecord(record);
  return {
    id: `raw-${event.event.rawEventId}-${streamIndex}`,
    runId: event.runId,
    sessionId: event.sessionId,
    agentName,
    parentAgentName,
    instanceId: stream.instanceId ?? (usesTaskContext ? taskContext?.instanceId : undefined) ??
      (stream.kind === 'tool_call' ? invocation?.instanceId : undefined) ??
      (directSubagentNameFromEvent(record) ? stringField(record, 'parent_tool_use_id') : undefined),
    kind: runtimeTaskKind(record, taskStatus) ?? stream.kind ?? event.event.eventType,
    title,
    content,
    status: taskStatus,
    createdAt: event.createdAt,
  };
}

function messageContentItems(event: Record<string, unknown>): unknown[] {
  if (Array.isArray(event.content)) {
    return event.content;
  }
  if (isRecord(event.message) && Array.isArray(event.message.content)) {
    return event.message.content;
  }
  return [];
}

function subagentNameFromEvent(event: Record<string, unknown>): string | undefined {
  const direct = stringField(event, 'subagent_type', 'subagentType');
  if (direct) {
    return direct;
  }
  for (const item of messageContentItems(event)) {
    if (!isRecord(item) || item.type !== 'tool_use') {
      continue;
    }
    const input = isRecord(item.input) ? item.input : {};
    const subagent = stringField(input, 'subagent_type', 'subagentType');
    if (subagent) {
      return subagent;
    }
  }
  return undefined;
}

function directSubagentNameFromEvent(event: Record<string, unknown>): string | undefined {
  return stringField(event, 'subagent_type', 'subagentType');
}

function subagentInvocationFromEvent(event: Record<string, unknown>): { agentName: string; instanceId: string } | undefined {
  for (const item of messageContentItems(event)) {
    if (!isRecord(item) || item.type !== 'tool_use' || stringField(item, 'name') !== 'Agent') {
      continue;
    }
    const input = isRecord(item.input) ? item.input : {};
    const agentName = stringField(input, 'subagent_type', 'subagentType');
    const instanceId = stringField(item, 'id');
    if (agentName && instanceId) {
      return { agentName, instanceId };
    }
  }
  return undefined;
}

function taskStatusFromRuntimeRecord(record: Record<string, unknown>): string | undefined {
  const patch = isRecord(record.patch) ? record.patch : {};
  if (record.type === 'system' && stringField(record, 'subtype') === 'task_started') {
    return 'running';
  }
  return stringField(record, 'status') ?? stringField(patch, 'status');
}

function isFinalAgentStatus(status: string | undefined): status is 'completed' | 'failed' | 'cancelled' {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}

function runtimeTaskKind(record: Record<string, unknown>, status: string | undefined): string | undefined {
  if (isFinalAgentStatus(status)) {
    return status;
  }
  if (record.type !== 'system') {
    return undefined;
  }
  const subtype = stringField(record, 'subtype');
  if (subtype === 'task_started') {
    return 'started';
  }
  if (subtype === 'task_progress' || subtype === 'task_updated' || subtype === 'task_notification') {
    return 'status';
  }
  return undefined;
}

function timelineTitle(
  eventType: string,
  record: Record<string, unknown>,
  stream: ClientStreamUpdate
): string {
  if (record.type === 'system') {
    const subtype = stringField(record, 'subtype');
    if (subtype === 'task_started') {
      return `Sub-agent started: ${stringField(record, 'description') ?? subagentNameFromEvent(record) ?? 'agent'}`;
    }
    if (subtype === 'task_progress') {
      return `Sub-agent progress: ${stringField(record, 'last_tool_name', 'description') ?? 'progress'}`;
    }
    if (subtype === 'task_updated' || subtype === 'task_notification') {
      return `Sub-agent ${taskStatusFromRuntimeRecord(record) ?? 'updated'}`;
    }
  }
  if (stream?.kind === 'tool_call') {
    return subagentNameFromEvent(record)
      ? `Sub-agent: ${stream.title ?? subagentNameFromEvent(record)}`
      : `Tool: ${stream.title ?? 'tool_call'}`;
  }
  if (stream?.kind === 'tool_result') {
    return `Tool result: ${stream.title ?? 'tool_result'}`;
  }
  if (stream?.kind === 'assistant_message') {
    return 'Assistant message';
  }
  return eventType;
}

function buildAgentSummariesFromTimeline(timeline: ClientRunTimelineItem[], masterAgent?: string): ClientRunAgentSummary[] {
  const events: ClientAgentEvent[] = timeline
    .filter((item) => item.agentName && item.agentName !== masterAgent)
    .map((item, index) => ({
      id: index,
      runId: item.runId,
      sessionId: item.sessionId ?? '',
      agentName: item.agentName,
      parentAgentName: item.parentAgentName,
      instanceId: item.instanceId,
      eventKind: (item.kind === 'tool_call' || item.kind === 'tool_result' || item.kind === 'started' || item.kind === 'completed' || item.kind === 'failed' || item.kind === 'cancelled')
        ? item.kind
        : 'status',
      title: item.title,
      content: item.content,
      status: item.status,
      createdAt: item.createdAt,
    }));
  return buildAgentSummaries(events);
}

function statusFromAgentEvent(
  event: ClientAgentEvent,
  current: ClientRunAgentInstanceSummary['status'] = 'queued'
): ClientRunAgentInstanceSummary['status'] {
  if (current === 'completed' || current === 'failed' || current === 'cancelled') {
    return current;
  }
  if (event.eventKind === 'completed' || event.eventKind === 'failed' || event.eventKind === 'cancelled') {
    return event.eventKind;
  }
  if (event.status === 'completed' || event.status === 'failed' || event.status === 'cancelled') {
    return event.status;
  }
  if (event.status === 'queued' && current === 'queued') {
    return 'queued';
  }
  return 'running';
}

function aggregateAgentStatus(instances: ClientRunAgentInstanceSummary[]): ClientRunAgentSummary['status'] {
  if (instances.some((instance) => instance.status === 'running')) {
    return 'running';
  }
  if (instances.some((instance) => instance.status === 'queued')) {
    return 'queued';
  }
  if (instances.some((instance) => instance.status === 'failed')) {
    return 'failed';
  }
  if (instances.some((instance) => instance.status === 'cancelled')) {
    return 'cancelled';
  }
  return 'completed';
}
