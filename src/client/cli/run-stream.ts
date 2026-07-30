import type { RuntimeEvent } from '../../gateway/service/index.js';
import { normalizeRuntimeStreamEvents } from '../core/stream-format.js';

export type CliEventWriter = (text: string) => void;

const assistantDeltaByRun = new Map<string, string>();

function runKey(event: RuntimeEvent): string {
  return event.runId ?? event.sessionId ?? 'default';
}

function clearRunState(event: RuntimeEvent): void {
  if (
    event.type === 'run.completed' ||
    event.type === 'run.failed' ||
    event.type === 'run.cancelled'
  ) {
    assistantDeltaByRun.delete(runKey(event));
  }
}

export function renderCliRuntimeEvent(
  event: RuntimeEvent,
  options: {
    json?: boolean;
    write?: CliEventWriter;
  } = {}
): void {
  if (options.json) {
    console.log(JSON.stringify(event));
    return;
  }

  const key = runKey(event);
  const write = options.write ?? ((chunk: string) => process.stdout.write(chunk));
  for (const update of normalizeRuntimeStreamEvents(event)) {
    let text: string | undefined;
    if (update.kind === 'assistant_delta') {
      text = update.text || undefined;
      assistantDeltaByRun.set(key, `${assistantDeltaByRun.get(key) ?? ''}${text ?? ''}`);
    } else if (update.kind === 'assistant_message') {
      const fullText = update.text ?? '';
      const streamedText = assistantDeltaByRun.get(key) ?? '';
      assistantDeltaByRun.delete(key);
      text = streamedText && fullText.startsWith(streamedText)
        ? fullText.slice(streamedText.length) || undefined
        : fullText || undefined;
    } else if (update.kind === 'tool_call') {
      text = `\n[tool] ${update.title ?? 'tool'}\n`;
    }
    if (text) {
      write(text);
    }
  }
  clearRunState(event);
}
