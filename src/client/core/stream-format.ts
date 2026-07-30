import type { RuntimeEvent } from '../../gateway/service/index.js';

export type ClientStreamUpdateKind =
  | 'assistant_delta'
  | 'assistant_message'
  | 'tool_call'
  | 'tool_result'
  | 'raw';

export interface ClientStreamUpdate {
  kind: ClientStreamUpdateKind;
  text?: string;
  title?: string;
  agentName?: string;
  instanceId?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractText(value: unknown): string {
  if (!isRecord(value)) {
    return typeof value === 'string' ? value : '';
  }
  if (typeof value.text === 'string') {
    return value.text;
  }
  if (typeof value.content === 'string') {
    return value.content;
  }
  if (Array.isArray(value.content)) {
    return value.content.map(extractText).join('');
  }
  if (isRecord(value.delta)) {
    return extractText(value.delta);
  }
  if (isRecord(value.message)) {
    return extractText(value.message);
  }
  return '';
}

function streamEventType(event: RuntimeEvent): string | undefined {
  const data = event.event?.eventData;
  return isRecord(data) && typeof data.type === 'string'
    ? data.type
    : event.event?.eventType;
}

function messageContentItems(value: unknown): unknown[] {
  if (!isRecord(value)) {
    return [];
  }
  if (Array.isArray(value.content)) {
    return value.content;
  }
  if (isRecord(value.message) && Array.isArray(value.message.content)) {
    return value.message.content;
  }
  return [];
}

function firstContentItemByType(value: unknown, type: string): Record<string, unknown> | undefined {
  return messageContentItems(value).find((item): item is Record<string, unknown> =>
    isRecord(item) && item.type === type
  );
}

export function normalizeRuntimeStreamEvents(event: RuntimeEvent): ClientStreamUpdate[] {
  if (event.type !== 'stream.event' || !event.event) {
    return [];
  }

  const data = event.event.eventData;
  const type = streamEventType(event);
  if (type === 'assistant_delta' || type === 'content_block_delta' || type === 'text_delta') {
    return [{
      kind: 'assistant_delta',
      text: extractText(data),
      agentName: isRecord(data) ? directAgentName(data) : undefined,
      instanceId: isRecord(data) ? directInstanceId(data) : undefined,
    }];
  }

  if (type === 'assistant' || type === 'message') {
    const updates: ClientStreamUpdate[] = [];
    const text = extractText(data);
    if (text) {
      updates.push({
        kind: 'assistant_message',
        text,
        agentName: isRecord(data) ? directAgentName(data) : undefined,
        instanceId: isRecord(data) ? directInstanceId(data) : undefined,
      });
    }
    for (const toolUse of messageContentItems(data).filter((item): item is Record<string, unknown> =>
      isRecord(item) && item.type === 'tool_use'
    )) {
      const input = isRecord(toolUse.input) ? toolUse.input : {};
      const subAgentName = typeof input.subagent_type === 'string' ? input.subagent_type : undefined;
      updates.push({
        kind: 'tool_call',
        title: subAgentName
          ? subAgentName
          : typeof toolUse.name === 'string'
            ? toolUse.name
            : 'tool',
        agentName: subAgentName,
        instanceId: typeof toolUse.id === 'string' ? toolUse.id : undefined,
      });
    }
    return updates;
  }

  if (type === 'tool_use' || type === 'tool_call') {
    return [{
      kind: 'tool_call',
      title: isRecord(data) && typeof data.name === 'string' ? data.name : 'tool',
      agentName: isRecord(data) ? directAgentName(data) : undefined,
      instanceId: isRecord(data) && typeof data.tool_use_id === 'string' ? data.tool_use_id : undefined,
    }];
  }

  if (type === 'tool_result') {
    return [{
      kind: 'tool_result',
      title: isRecord(data) && typeof data.name === 'string' ? data.name : 'tool_result',
      text: extractText(data),
      agentName: isRecord(data) ? directAgentName(data) : undefined,
    }];
  }

  if (type === 'user') {
    const toolResult = firstContentItemByType(data, 'tool_result');
    if (toolResult) {
      return [{
        kind: 'tool_result',
        title: isRecord(data) && typeof data.subagent_type === 'string'
          ? data.subagent_type
          : 'tool_result',
        text: extractText(toolResult),
        agentName: isRecord(data) ? directAgentName(data) : undefined,
      }];
    }
  }

  return [{
    kind: 'raw',
    text: typeof data === 'string' ? data : undefined,
    agentName: isRecord(data) ? directAgentName(data) : undefined,
  }];
}

export function normalizeRuntimeStreamEvent(event: RuntimeEvent): ClientStreamUpdate | undefined {
  return normalizeRuntimeStreamEvents(event)[0];
}

export function formatRuntimeStreamEvent(event: RuntimeEvent): string | undefined {
  const output = normalizeRuntimeStreamEvents(event).map((update) => {
    if (update.kind === 'assistant_delta' || update.kind === 'assistant_message') {
      return update.text ?? '';
    }
    if (update.kind === 'tool_call') {
      return `\n[tool] ${update.title ?? 'tool'}\n`;
    }
    return '';
  }).join('');
  return output || undefined;
}

function directAgentName(record: Record<string, unknown>): string | undefined {
  for (const key of ['agentName', 'agent_name', 'agent', 'subagent_type', 'subagentType']) {
    if (typeof record[key] === 'string' && record[key].length > 0) {
      return record[key] as string;
    }
  }
  return undefined;
}

function directInstanceId(record: Record<string, unknown>): string | undefined {
  for (const key of ['instanceId', 'instance_id', 'parent_tool_use_id', 'tool_use_id']) {
    if (typeof record[key] === 'string' && record[key].length > 0) {
      return record[key] as string;
    }
  }
  return undefined;
}
