import { StreamReducer } from './stream-reducer.js';
import type { GatewaySqliteStore } from '../store/sqlite-store.js';
import type { GatewayAgentEventRecord } from '../store/types.js';

export interface AgentEventReplayResult {
  runId: string;
  deletedEvents: number;
  rebuiltEvents: number;
}

export function rebuildAgentEventsForRun(
  store: GatewaySqliteStore,
  runId: string
): AgentEventReplayResult {
  const run = store.getRun(runId);
  if (!run) {
    throw new Error(`Run not found: ${runId}`);
  }
  const rawEvents = store.listRawEvents({ runId });
  const deletedEvents = store.listAgentEvents(runId).length;
  const rebuilt: GatewayAgentEventRecord[] = [];
  const reducer = new StreamReducer({
    store: {
      insertAgentEvent: (record) => {
        rebuilt.push(record);
        return rebuilt.length;
      },
      insertMessage: () => 0,
    },
    sessionId: run.sessionId,
    runId,
    masterAgent: run.agent,
    initialUserContent: run.prompt,
    persistMessages: false,
  });

  for (const event of rawEvents) {
    reducer.handleEvent(event.eventData, event.id, event.createdAt);
  }
  reducer.flushAssistant(run.finishedAt ?? Date.now());
  store.replaceAgentEvents(runId, rebuilt);

  return {
    runId,
    deletedEvents,
    rebuiltEvents: rebuilt.length,
  };
}
