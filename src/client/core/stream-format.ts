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

export function normalizeRuntimeStreamEvent(event: RuntimeEvent): ClientStreamUpdate | undefined {
  if (event.type !== 'stream.event' || !event.event) {
    return undefined;
  }

  const data = event.event.eventData;
  const type = streamEventType(event);
  if (type === 'assistant_delta' || type === 'content_block_delta' || type === 'text_delta') {
    return {
      kind: 'assistant_delta',
      text: extractText(data),
    };
  }

  if (type === 'assistant' || type === 'message') {
    const toolUse = firstContentItemByType(data, 'tool_use');
    if (toolUse) {
      const input = isRecord(toolUse.input) ? toolUse.input : {};
      return {
        kind: 'tool_call',
        title: typeof input.subagent_type === 'string'
          ? input.subagent_type
          : typeof toolUse.name === 'string'
            ? toolUse.name
            : 'tool',
      };
    }
    return {
      kind: 'assistant_message',
      text: extractText(data),
    };
  }

  if (type === 'tool_use' || type === 'tool_call') {
    return {
      kind: 'tool_call',
      title: isRecord(data) && typeof data.name === 'string' ? data.name : 'tool',
    };
  }

  if (type === 'tool_result') {
    return {
      kind: 'tool_result',
      title: isRecord(data) && typeof data.name === 'string' ? data.name : 'tool_result',
      text: extractText(data),
    };
  }

  if (type === 'user') {
    const toolResult = firstContentItemByType(data, 'tool_result');
    if (toolResult) {
      return {
        kind: 'tool_result',
        title: isRecord(data) && typeof data.subagent_type === 'string'
          ? data.subagent_type
          : 'tool_result',
        text: extractText(toolResult),
      };
    }
  }

  return {
    kind: 'raw',
    text: typeof data === 'string' ? data : undefined,
  };
}

export function formatRuntimeStreamEvent(event: RuntimeEvent): string | undefined {
  const update = normalizeRuntimeStreamEvent(event);
  if (!update) {
    return undefined;
  }
  if (update.kind === 'assistant_delta') {
    return update.text || undefined;
  }
  if (update.kind === 'assistant_message') {
    return update.text || undefined;
  }
  if (update.kind === 'tool_call') {
    return `\n[tool] ${update.title ?? 'tool'}\n`;
  }
  return undefined;
}
