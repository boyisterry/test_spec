import type { GatewayAgentEventRecord, GatewayMessageRecord } from '../store/types.js';
import { extractText, isRecord, stringField } from '../stream/text.js';

export interface StreamReducerOptions {
  store: StreamReducerStore;
  sessionId: string;
  runId: string;
  masterAgent: string;
  initialUserContent?: string;
  persistMessages?: boolean;
}

export interface StreamReducerStore {
  insertAgentEvent(record: GatewayAgentEventRecord): number;
  insertMessage(record: GatewayMessageRecord): number;
}

interface AgentTaskContext {
  agentName: string;
  parentAgentName: string;
  instanceId: string;
  title?: string;
}

interface AssistantBufferState {
  content: string;
  agentName: string;
  parentAgentName?: string;
  instanceId?: string;
  rawEventId?: number;
}

export class StreamReducer {
  private readonly store: StreamReducerStore;
  private readonly sessionId: string;
  private readonly runId: string;
  private readonly masterAgent: string;
  private readonly initialUserContent?: string;
  private readonly persistMessages: boolean;
  private readonly agentTasks = new Map<string, AgentTaskContext>();
  private readonly finishedAgentInstances = new Set<string>();
  private readonly assistantBuffers = new Map<string, AssistantBufferState>();
  private skippedInitialUserEcho = false;

  constructor(options: StreamReducerOptions) {
    this.store = options.store;
    this.sessionId = options.sessionId;
    this.runId = options.runId;
    this.masterAgent = options.masterAgent;
    this.initialUserContent = options.initialUserContent;
    this.persistMessages = options.persistMessages ?? true;
  }

  handleEvent(event: unknown, rawEventId?: number, createdAt = Date.now()): void {
    if (!isRecord(event)) {
      return;
    }

    const type = stringField(event, 'type', 'event', 'event_type') ?? 'unknown';
    const taskContext = this.taskContextFromEvent(event);
    const subAgentName = directSubagentNameFromEvent(event);
    const explicitAgentName = stringField(event, 'agentName', 'agent_name', 'agent') ?? subAgentName ?? taskContext?.agentName;
    const agentName = explicitAgentName ?? this.masterAgent;
    const parentAgentName = stringField(event, 'parentAgentName', 'parent_agent_name') ??
      taskContext?.parentAgentName ?? (subAgentName ? this.masterAgent : undefined);
    const instanceId = agentName === this.masterAgent
      ? undefined
      : stringField(event, 'parent_tool_use_id') ?? taskContext?.instanceId ?? stringField(event, 'tool_use_id');

    if (type === 'system') {
      if (this.handleSystemAgentEvent(event, agentName, parentAgentName, instanceId, rawEventId, createdAt)) {
        return;
      }
    }

    if (type === 'assistant' || type === 'message') {
      const handledToolEvent = this.handleAssistantToolEvents(event, agentName, parentAgentName, instanceId, rawEventId, createdAt);
      if (handledToolEvent && !extractText(event)) {
        return;
      }
    }

    if (type === 'user') {
      if (this.handleUserToolResults(event, agentName, parentAgentName, instanceId, rawEventId, createdAt)) {
        return;
      }

      const content = extractText(event);
      if (content) {
        if (!this.skippedInitialUserEcho && content === this.initialUserContent) {
          this.skippedInitialUserEcho = true;
          return;
        }
        this.store.insertAgentEvent({
          runId: this.runId,
          sessionId: this.sessionId,
          agentName,
          parentAgentName,
          instanceId,
          eventKind: 'status',
          title: internalUserEventTitle(content),
          content,
          rawEventId,
          createdAt,
        });
      }
      return;
    }

    if (type === 'assistant_delta' || type === 'content_block_delta' || type === 'text_delta') {
      const key = this.assistantBufferKey(agentName, instanceId);
      const buffer = this.assistantBuffers.get(key) ?? {
        content: '',
        agentName,
        parentAgentName,
        instanceId,
      };
      buffer.content += extractText(event);
      buffer.rawEventId = rawEventId;
      this.assistantBuffers.set(key, buffer);
      return;
    }

    if (type === 'assistant' || type === 'message') {
      const content = extractText(event);
      if (content) {
        const buffered = this.takeAssistantBuffer(agentName, instanceId);
        const bufferedAgentName = buffered?.agentName ?? agentName;
        const bufferedParentAgentName = buffered?.parentAgentName;
        const bufferedInstanceId = buffered?.instanceId;
        const bufferedRawEventId = buffered?.rawEventId;
        const bufferedContent = buffered?.content ?? '';
        if (bufferedContent && bufferedContent !== content && !content.includes(bufferedContent)) {
          this.insertAssistantMessage({
            content: bufferedContent,
            agentName: bufferedAgentName,
            parentAgentName: bufferedParentAgentName,
            instanceId: bufferedInstanceId,
            rawEventId: bufferedRawEventId,
            createdAt,
          });
        }
        const completeAgentName = explicitAgentName ?? (bufferedContent ? bufferedAgentName : agentName);
        const completeParentAgentName = parentAgentName ?? (bufferedContent ? bufferedParentAgentName : undefined);
        const completeInstanceId = instanceId ?? (bufferedContent ? bufferedInstanceId : undefined);
        if (this.persistMessages) {
          this.store.insertMessage({
            sessionId: this.sessionId,
            runId: this.runId,
            role: 'assistant',
            content,
            agentName: completeAgentName,
            parentAgentName: completeParentAgentName,
            instanceId: completeInstanceId,
            rawEventId,
            createdAt,
          });
        }
        this.store.insertAgentEvent({
          runId: this.runId,
          sessionId: this.sessionId,
          agentName: completeAgentName,
          parentAgentName: completeParentAgentName,
          instanceId: completeInstanceId,
          eventKind: 'message',
          content,
          rawEventId,
          createdAt,
        });
      }
      return;
    }

    if (type === 'tool_use' || type === 'tool_call') {
      this.store.insertAgentEvent({
        runId: this.runId,
        sessionId: this.sessionId,
        agentName,
        parentAgentName,
        instanceId,
        eventKind: 'tool_call',
        title: stringField(event, 'name', 'tool', 'title') ?? 'tool_call',
        content: JSON.stringify(event),
        rawEventId,
        createdAt,
      });
      return;
    }

    if (type === 'tool_result') {
      this.store.insertAgentEvent({
        runId: this.runId,
        sessionId: this.sessionId,
        agentName,
        parentAgentName,
        instanceId,
        eventKind: 'tool_result',
        title: stringField(event, 'name', 'tool', 'title') ?? 'tool_result',
        content: extractText(event) || JSON.stringify(event),
        rawEventId,
        createdAt,
      });
      return;
    }

    if (type === 'result' || type === 'completed' || type === 'failed' || type === 'cancelled') {
      this.flushAssistant(createdAt);
      const eventKind = type === 'failed' || type === 'cancelled' ? type : 'completed';
      this.store.insertAgentEvent({
        runId: this.runId,
        sessionId: this.sessionId,
        agentName,
        parentAgentName,
        instanceId,
        eventKind,
        status: stringField(event, 'subtype', 'status') ?? eventKind,
        rawEventId,
        createdAt,
      });
    }
  }

  private handleSystemAgentEvent(
    event: Record<string, unknown>,
    agentName: string,
    parentAgentName: string | undefined,
    instanceId: string | undefined,
    rawEventId: number | undefined,
    createdAt: number
  ): boolean {
    const subtype = stringField(event, 'subtype', 'status');
    const subAgentName = directSubagentNameFromEvent(event);
    const taskId = stringField(event, 'task_id', 'taskId');
    const toolUseId = stringField(event, 'tool_use_id', 'toolUseId');
    const taskContext = this.taskContextFromEvent(event);
    if (subtype === 'task_started' && subAgentName) {
      const context: AgentTaskContext = {
        agentName: subAgentName,
        parentAgentName: taskContext?.parentAgentName ?? parentAgentName ?? this.masterAgent,
        instanceId: taskContext?.instanceId ?? toolUseId ?? taskId ?? instanceId ?? `${subAgentName}-${createdAt}`,
        title: stringField(event, 'description') ?? taskContext?.title,
      };
      this.rememberAgentTask(context, taskId, toolUseId);
      this.store.insertAgentEvent({
        runId: this.runId,
        sessionId: this.sessionId,
        agentName: context.agentName,
        parentAgentName: context.parentAgentName,
        instanceId: context.instanceId,
        eventKind: 'started',
        title: context.title ?? 'Sub-agent started',
        content: JSON.stringify(event),
        status: 'running',
        rawEventId,
        createdAt,
      });
      return true;
    }
    if (!subAgentName && !taskContext) {
      return false;
    }
    const resolved = taskContext ?? {
      agentName,
      parentAgentName: parentAgentName ?? this.masterAgent,
      instanceId: instanceId ?? `${agentName}-${createdAt}`,
    };
    const patch = isRecord(event.patch) ? event.patch : {};
    const status = stringField(event, 'status') ?? stringField(patch, 'status') ?? subtype;
    const eventKind = status === 'completed' || status === 'failed' || status === 'cancelled'
      ? status
      : 'status';
    if (eventKind !== 'status' && this.finishedAgentInstances.has(resolved.instanceId)) {
      return true;
    }
    if (eventKind !== 'status') {
      this.finishedAgentInstances.add(resolved.instanceId);
    }
    this.store.insertAgentEvent({
      runId: this.runId,
      sessionId: this.sessionId,
      agentName: resolved.agentName,
      parentAgentName: resolved.parentAgentName,
      instanceId: resolved.instanceId,
      eventKind,
      title: stringField(event, 'description', 'summary', 'last_tool_name') ?? resolved.title ?? eventKind,
      content: JSON.stringify(event),
      status,
      rawEventId,
      createdAt,
    });
    return true;
  }

  private handleAssistantToolEvents(
    event: Record<string, unknown>,
    agentName: string,
    parentAgentName: string | undefined,
    instanceId: string | undefined,
    rawEventId: number | undefined,
    createdAt: number
  ): boolean {
    let handled = false;
    for (const item of messageContentItems(event)) {
      if (!isRecord(item) || stringField(item, 'type') !== 'tool_use') {
        continue;
      }
      const name = stringField(item, 'name') ?? 'tool_call';
      const input = isRecord(item.input) ? item.input : {};
      const targetSubAgent = stringField(input, 'subagent_type', 'subagentType');
      const targetInstanceId = targetSubAgent ? stringField(item, 'id') : undefined;
      if (targetSubAgent && targetInstanceId) {
        this.rememberAgentTask({
          agentName: targetSubAgent,
          parentAgentName: agentName,
          instanceId: targetInstanceId,
          title: stringField(input, 'description'),
        }, undefined, targetInstanceId);
      }
      this.store.insertAgentEvent({
        runId: this.runId,
        sessionId: this.sessionId,
        agentName: targetSubAgent ?? agentName,
        parentAgentName: targetSubAgent ? agentName : parentAgentName,
        instanceId: targetInstanceId ?? instanceId,
        eventKind: targetSubAgent ? 'status' : 'tool_call',
        title: targetSubAgent
          ? stringField(input, 'description', 'subagent_type') ?? targetSubAgent
          : name,
        content: JSON.stringify(item),
        status: targetSubAgent ? 'queued' : undefined,
        rawEventId,
        createdAt,
      });
      handled = true;
    }
    return handled;
  }

  private handleUserToolResults(
    event: Record<string, unknown>,
    agentName: string,
    parentAgentName: string | undefined,
    instanceId: string | undefined,
    rawEventId: number | undefined,
    createdAt: number
  ): boolean {
    let handled = false;
    for (const item of messageContentItems(event)) {
      if (!isRecord(item) || stringField(item, 'type') !== 'tool_result') {
        continue;
      }
      this.store.insertAgentEvent({
        runId: this.runId,
        sessionId: this.sessionId,
        agentName,
        parentAgentName,
        instanceId,
        eventKind: 'tool_result',
        title: stringField(item, 'tool_use_id') ?? 'tool_result',
        content: extractText(item) || JSON.stringify(item),
        rawEventId,
        createdAt,
      });
      handled = true;
    }
    return handled;
  }

  flushAssistant(createdAt = Date.now()): void {
    const buffers = [...this.assistantBuffers.values()];
    this.assistantBuffers.clear();
    for (const buffer of buffers) {
      if (!buffer.content) {
        continue;
      }
      this.insertAssistantMessage({
        content: buffer.content,
        agentName: buffer.agentName,
        parentAgentName: buffer.parentAgentName,
        instanceId: buffer.instanceId,
        rawEventId: buffer.rawEventId,
        createdAt,
      });
    }
  }

  finalizeActiveAgents(
    status: 'completed' | 'failed' | 'cancelled',
    createdAt = Date.now()
  ): void {
    const contexts = new Map<string, AgentTaskContext>();
    for (const context of this.agentTasks.values()) {
      contexts.set(context.instanceId, context);
    }
    for (const context of contexts.values()) {
      if (this.finishedAgentInstances.has(context.instanceId)) {
        continue;
      }
      this.finishedAgentInstances.add(context.instanceId);
      this.store.insertAgentEvent({
        runId: this.runId,
        sessionId: this.sessionId,
        agentName: context.agentName,
        parentAgentName: context.parentAgentName,
        instanceId: context.instanceId,
        eventKind: status,
        title: status === 'completed' ? 'Sub-agent completed with run' : `Sub-agent ${status} with run`,
        status,
        createdAt,
      });
    }
  }

  private takeAssistantBuffer(agentName: string, instanceId: string | undefined): AssistantBufferState | undefined {
    const key = this.assistantBufferKey(agentName, instanceId);
    let buffer = this.assistantBuffers.get(key);
    if (!buffer && this.assistantBuffers.size === 1) {
      buffer = this.assistantBuffers.values().next().value as AssistantBufferState | undefined;
    }
    if (buffer) {
      this.assistantBuffers.delete(this.assistantBufferKey(buffer.agentName, buffer.instanceId));
    }
    return buffer;
  }

  private assistantBufferKey(agentName: string, instanceId: string | undefined): string {
    return `${agentName}\u0000${instanceId ?? ''}`;
  }

  private insertAssistantMessage(options: {
    content: string;
    agentName: string;
    parentAgentName?: string;
    instanceId?: string;
    rawEventId?: number;
    createdAt: number;
  }): void {
    if (this.persistMessages) {
      this.store.insertMessage({
        sessionId: this.sessionId,
        runId: this.runId,
        role: 'assistant',
        content: options.content,
        agentName: options.agentName,
        parentAgentName: options.parentAgentName,
        instanceId: options.instanceId,
        rawEventId: options.rawEventId,
        createdAt: options.createdAt,
      });
    }
    this.store.insertAgentEvent({
      runId: this.runId,
      sessionId: this.sessionId,
      agentName: options.agentName,
      parentAgentName: options.parentAgentName,
      instanceId: options.instanceId,
      eventKind: 'message',
      content: options.content,
      rawEventId: options.rawEventId,
      createdAt: options.createdAt,
    });
  }

  private rememberAgentTask(context: AgentTaskContext, taskId?: string, toolUseId?: string): void {
    if (taskId) {
      this.agentTasks.set(taskId, context);
    }
    if (toolUseId) {
      this.agentTasks.set(toolUseId, context);
    }
  }

  private taskContextFromEvent(event: Record<string, unknown>): AgentTaskContext | undefined {
    for (const id of [
      stringField(event, 'task_id', 'taskId'),
      stringField(event, 'tool_use_id', 'toolUseId'),
      stringField(event, 'parent_tool_use_id'),
    ]) {
      if (id && this.agentTasks.has(id)) {
        return this.agentTasks.get(id);
      }
    }
    return undefined;
  }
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

function directSubagentNameFromEvent(event: Record<string, unknown>): string | undefined {
  return stringField(event, 'subagent_type', 'subagentType');
}

function internalUserEventTitle(content: string): string {
  if (content.startsWith('Permission to use ')) {
    return 'Permission feedback';
  }
  if (content.startsWith('This Bash command contains ')) {
    return 'Command approval required';
  }
  if (content.startsWith('<retrieval_status>')) {
    return 'Sub-agent result';
  }
  if (/^Task #\d+ created successfully:/.test(content) || /^Updated task #\d+ status/.test(content)) {
    return 'Task status';
  }
  return 'Claude internal user event';
}
