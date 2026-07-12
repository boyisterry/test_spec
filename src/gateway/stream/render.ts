import type { ClaudeRunnerStreamEvent } from '../runner/index.js';
import { extractText, isRecord } from './text.js';

export type StreamEventWriter = (text: string) => void;

export function renderPrettyStreamEvent(
  event: ClaudeRunnerStreamEvent,
  write: StreamEventWriter = (text) => process.stdout.write(text)
): void {
  if (!isRecord(event.eventData)) {
    return;
  }

  const eventType = typeof event.eventData.type === 'string' ? event.eventData.type : event.eventType;
  if (eventType === 'assistant_delta' || eventType === 'content_block_delta' || eventType === 'text_delta') {
    const text = extractText(event.eventData);
    if (text) {
      write(text);
    }
    return;
  }

  if (eventType === 'tool_use' || eventType === 'tool_call') {
    const name = typeof event.eventData.name === 'string' ? event.eventData.name : 'tool';
    write(`\n[tool] ${name}\n`);
  }
}
