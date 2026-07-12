import type { ResolvedGatewayConfig } from '../../gateway/config/index.js';
import type { RuntimeEvent, RuntimeEventFilter, RuntimeRunHandle } from '../../gateway/service/index.js';
import type {
  GatewayAgentEventRecord,
  GatewayFileChangeRecord,
  GatewayMessageRecord,
  GatewayRawEventRecord,
  GatewayRunRecord,
  GatewaySessionRecord,
} from '../../gateway/store/types.js';
import type { FilePreview } from './desktop-bridge.js';
import { TestSpecClientState } from './session-model.js';

type RpcId = number;
type RpcListener = (event: RuntimeEvent) => void;
type RpcUnsubscribe = () => void;

interface RpcFrame {
  id?: RpcId;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: {
    message?: string;
  };
}

interface RpcPending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
}

interface RuntimeWebSocket {
  readonly readyState: number;
  send(data: string): void;
  close(): void;
  addEventListener(type: 'open', listener: () => void, options?: { once?: boolean }): void;
  addEventListener(type: 'close', listener: () => void, options?: { once?: boolean }): void;
  addEventListener(type: 'error', listener: () => void, options?: { once?: boolean }): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
}

type RuntimeWebSocketConstructor = new (url: string) => RuntimeWebSocket;

interface TokenStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const DEFAULT_CALL_TIMEOUT_MS = 30_000;

export interface BrowserRpcRuntimeClientOptions {
  url?: string;
  token?: string | null;
  bootstrapToken?: string | null;
  storage?: TokenStorage | null;
  autoSubscribe?: boolean;
  subscriptionFilter?: RuntimeEventFilter;
  callTimeoutMs?: number;
}

export class BrowserRpcRuntimeClient {
  readonly state = new TestSpecClientState();
  private readonly listeners = new Set<RpcListener>();
  private readonly pending = new Map<RpcId, RpcPending>();
  private readonly storage: TokenStorage | null;
  private readonly autoSubscribe: boolean;
  private readonly subscriptionFilter: RuntimeEventFilter;
  private readonly callTimeoutMs: number;
  private socket?: RuntimeWebSocket;
  private connectingPromise?: Promise<void>;
  private nextId = 1;
  private token: string | null;
  private bootstrapToken: string | null;
  private url?: string;

  constructor(options: BrowserRpcRuntimeClientOptions = {}) {
    this.url = options.url;
    this.token = options.token ?? options.storage?.getItem('testspec.uiToken') ?? null;
    this.bootstrapToken = options.bootstrapToken ?? null;
    this.storage = options.storage ?? null;
    this.autoSubscribe = options.autoSubscribe ?? true;
    this.subscriptionFilter = options.subscriptionFilter ?? {};
    this.callTimeoutMs = options.callTimeoutMs ?? DEFAULT_CALL_TIMEOUT_MS;
  }

  get connected(): boolean {
    return this.socket?.readyState === 1;
  }

  onEvent(listener: RpcListener): RpcUnsubscribe {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async connect(): Promise<void> {
    if (this.connected) {
      return;
    }
    // Coalesce concurrent connect attempts (e.g. boot() racing the 5s retry
    // interval) onto a single socket so we never double-subscribe or orphan
    // a connecting socket.
    if (this.connectingPromise) {
      return this.connectingPromise;
    }
    this.connectingPromise = this.performConnect();
    try {
      await this.connectingPromise;
    } finally {
      this.connectingPromise = undefined;
    }
  }

  private async performConnect(): Promise<void> {
    if (this.connected) {
      return;
    }

    const socket = new (this.getWebSocketConstructor())(this.resolveRpcUrl());
    this.socket = socket;
    socket.addEventListener('message', (message) => this.handleMessage(message.data));
    socket.addEventListener('close', () => this.rejectPending(new Error('RPC socket closed')));
    socket.addEventListener('error', () => this.rejectPending(new Error('RPC socket error')));

    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => resolve(), { once: true });
      socket.addEventListener('error', () => reject(new Error('WebSocket connection failed')), { once: true });
    });

    if (this.bootstrapToken) {
      const response = await this.call('ui.bootstrap');
      if (isRecord(response) && typeof response.token === 'string') {
        this.token = response.token;
        this.storage?.setItem('testspec.uiToken', response.token);
      }
      this.bootstrapToken = null;
    }

    if (this.autoSubscribe) {
      await this.call('subscribe', compactRecord(this.subscriptionFilter));
    }
  }

  async call<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    const socket = this.socket;
    if (!this.connected || !socket) {
      throw new Error('RPC socket is not connected');
    }

    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) {
          reject(new Error(`RPC call "${method}" timed out`));
        }
      }, this.callTimeoutMs);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value as T);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  sendMessage(input: { prompt: string; sessionId?: string; agent?: string }): Promise<RuntimeRunHandle> {
    return this.call<RuntimeRunHandle>('sendMessage', input);
  }

  async cancelRun(runId: string): Promise<boolean> {
    const result = await this.call('cancelRun', { runId });
    return isRecord(result) && result.cancelled === true;
  }

  getEffectiveConfig(): Promise<ResolvedGatewayConfig> {
    return this.call<ResolvedGatewayConfig>('getEffectiveConfig');
  }

  listSessions(limit?: number): Promise<GatewaySessionRecord[]> {
    return this.call<GatewaySessionRecord[]>('listSessions', limit === undefined ? {} : { limit });
  }

  getSession(sessionId: string): Promise<GatewaySessionRecord | null> {
    return this.call<GatewaySessionRecord | null>('getSession', { sessionId });
  }

  getSessionMessages(sessionId: string): Promise<GatewayMessageRecord[]> {
    return this.call<GatewayMessageRecord[]>('getSessionMessages', { sessionId });
  }

  searchSessions(query: string): Promise<GatewaySessionRecord[]> {
    return this.call<GatewaySessionRecord[]>('searchSessions', { query });
  }

  listRuns(sessionId: string): Promise<GatewayRunRecord[]> {
    return this.call<GatewayRunRecord[]>('listRuns', { sessionId });
  }

  getRun(runId: string): Promise<GatewayRunRecord | null> {
    return this.call<GatewayRunRecord | null>('getRun', { runId });
  }

  listRunEvents(runId: string): Promise<GatewayAgentEventRecord[]> {
    return this.call<GatewayAgentEventRecord[]>('listRunEvents', { runId });
  }

  listSessionAgentEvents(sessionId: string): Promise<GatewayAgentEventRecord[]> {
    return this.call<GatewayAgentEventRecord[]>('listSessionAgentEvents', { sessionId });
  }

  listRawEvents(filter: { runId?: string; sessionId?: string } = {}): Promise<GatewayRawEventRecord[]> {
    return this.call<GatewayRawEventRecord[]>('listRawEvents', filter);
  }

  listRunFileChanges(runId: string): Promise<GatewayFileChangeRecord[]> {
    return this.call<GatewayFileChangeRecord[]>('listRunFileChanges', { runId });
  }

  readFilePreview(filePath: string): Promise<FilePreview> {
    return this.call<FilePreview>('readFilePreview', { filePath });
  }

  close(): void {
    this.socket?.close();
    this.socket = undefined;
    this.rejectPending(new Error('RPC socket closed'));
    this.listeners.clear();
  }

  private resolveRpcUrl(): string {
    const url = new URL(this.url ?? '/rpc', globalThis.location?.href ?? 'http://127.0.0.1/');
    if (url.protocol === 'http:') {
      url.protocol = 'ws:';
    } else if (url.protocol === 'https:') {
      url.protocol = 'wss:';
    }

    if (this.bootstrapToken) {
      url.searchParams.set('bootstrap', this.bootstrapToken);
    } else if (this.token) {
      url.searchParams.set('token', this.token);
    }
    return url.toString();
  }

  private getWebSocketConstructor(): RuntimeWebSocketConstructor {
    const WebSocketCtor = (globalThis as typeof globalThis & {
      WebSocket?: RuntimeWebSocketConstructor;
    }).WebSocket;
    if (!WebSocketCtor) {
      throw new Error('WebSocket is not available in this runtime');
    }
    return WebSocketCtor;
  }

  private handleMessage(data: unknown): void {
    let payload: unknown;
    try {
      payload = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!isRecord(payload)) {
      return;
    }

    const frame = payload as RpcFrame;
    if (typeof frame.id === 'number') {
      const pending = this.pending.get(frame.id);
      if (!pending) {
        return;
      }
      this.pending.delete(frame.id);
      if (frame.error) {
        pending.reject(new Error(frame.error.message ?? 'RPC failed'));
      } else {
        pending.resolve(frame.result);
      }
      return;
    }

    if (frame.method === 'event' && isRuntimeEvent(frame.params)) {
      this.state.applyRuntimeEvent(frame.params);
      for (const listener of [...this.listeners]) {
        listener(frame.params);
      }
    }
  }

  private rejectPending(error: Error): void {
    for (const pending of this.pending.values()) {
      pending.reject(error);
    }
    this.pending.clear();
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isRuntimeEvent(value: unknown): value is RuntimeEvent {
  return isRecord(value) && typeof value.type === 'string';
}

function compactRecord(record: object): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined)
  );
}
