import type { ResolvedGatewayConfig } from '../../gateway/config/index.js';
import { TestSpecRuntimeService, type RuntimeEvent, type RuntimeEventFilter, type RuntimeRunHandle } from '../../gateway/service/index.js';
import type {
  GatewayAgentEventRecord,
  GatewayMessageRecord,
  GatewayRawEventRecord,
  GatewayRunRecord,
  GatewaySessionRecord,
} from '../../gateway/store/types.js';
import { TestSpecClientState } from './session-model.js';

export type ClientRuntimeEventListener = (event: RuntimeEvent) => void;
export type ClientUnsubscribe = () => void;

export interface RuntimeClient {
  readonly state: TestSpecClientState;
  onEvent(listener: ClientRuntimeEventListener): ClientUnsubscribe;
  sendMessage(input: Parameters<TestSpecRuntimeService['sendMessage']>[0]): RuntimeRunHandle;
  cancelRun(runId: string): Promise<boolean>;
  getEffectiveConfig(): ResolvedGatewayConfig;
  listSessions(limit?: number): GatewaySessionRecord[];
  getSession(sessionId: string): GatewaySessionRecord | null;
  getSessionMessages(sessionId: string): GatewayMessageRecord[];
  searchSessions(query: string): GatewaySessionRecord[];
  listRuns(sessionId: string): GatewayRunRecord[];
  listRunEvents(runId: string): GatewayAgentEventRecord[];
  listSessionAgentEvents(sessionId: string): GatewayAgentEventRecord[];
  listRawEvents(filter?: { runId?: string; sessionId?: string }): GatewayRawEventRecord[];
  close(): void;
}

export class InProcessRuntimeClient implements RuntimeClient {
  readonly state = new TestSpecClientState();
  private readonly service: TestSpecRuntimeService;
  private readonly listeners = new Set<ClientRuntimeEventListener>();
  private readonly serviceUnsubscribe: ClientUnsubscribe;

  constructor(config: ResolvedGatewayConfig, service = new TestSpecRuntimeService(config), filter: RuntimeEventFilter = {}) {
    this.service = service;
    this.serviceUnsubscribe = this.service.subscribe(filter, (event) => {
      this.state.applyRuntimeEvent(event);
      for (const listener of [...this.listeners]) {
        listener(event);
      }
    });
  }

  onEvent(listener: ClientRuntimeEventListener): ClientUnsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  sendMessage(input: Parameters<TestSpecRuntimeService['sendMessage']>[0]): RuntimeRunHandle {
    return this.service.sendMessage(input);
  }

  cancelRun(runId: string): Promise<boolean> {
    return this.service.cancelRun(runId);
  }

  getEffectiveConfig(): ResolvedGatewayConfig {
    return this.service.getEffectiveConfig();
  }

  listSessions(limit?: number): GatewaySessionRecord[] {
    return this.service.listSessions(limit);
  }

  getSession(sessionId: string): GatewaySessionRecord | null {
    return this.service.getSession(sessionId);
  }

  getSessionMessages(sessionId: string): GatewayMessageRecord[] {
    return this.service.getSessionMessages(sessionId);
  }

  searchSessions(query: string): GatewaySessionRecord[] {
    return this.service.searchSessions(query);
  }

  listRuns(sessionId: string): GatewayRunRecord[] {
    return this.service.listRuns(sessionId);
  }

  listRunEvents(runId: string): GatewayAgentEventRecord[] {
    return this.service.listRunEvents(runId);
  }

  listSessionAgentEvents(sessionId: string): GatewayAgentEventRecord[] {
    return this.service.listSessionAgentEvents(sessionId);
  }

  listRawEvents(filter: { runId?: string; sessionId?: string } = {}): GatewayRawEventRecord[] {
    return this.service.listRawEvents(filter);
  }

  close(): void {
    this.serviceUnsubscribe();
    this.listeners.clear();
    this.service.close();
  }
}
