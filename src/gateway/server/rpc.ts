import type * as http from 'node:http';
import type { Duplex } from 'node:stream';

import type { GatewayAgentArgs, ResolvedGatewayConfig } from '../config/index.js';
import type { RuntimeEventFilter, TestSpecRuntimeService } from '../service/index.js';
import { consumeGatewayBootstrapToken, ensureGatewayToken } from './token.js';
import { acceptWebSocket, type WebSocketConnection } from './websocket.js';

interface RpcRequest {
  id?: string | number | null;
  method?: string;
  params?: unknown;
}

interface RpcAuthState {
  authenticated: boolean;
  bootstrapToken?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unauthorized(socket: Duplex): void {
  socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
  socket.destroy();
}

function notFound(socket: Duplex): void {
  socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
  socket.destroy();
}

function getAuthState(request: http.IncomingMessage, url: URL, config: ResolvedGatewayConfig): RpcAuthState | null {
  const token = ensureGatewayToken(config.server.dataDir);
  const bearer = request.headers.authorization === `Bearer ${token}`;
  const queryToken = url.searchParams.get('token') === token;
  const bootstrap = url.searchParams.get('bootstrap');
  if (bearer || queryToken) {
    return { authenticated: true };
  }
  if (bootstrap) {
    return { authenticated: false, bootstrapToken: bootstrap };
  }
  return null;
}

function sendResult(connection: WebSocketConnection, id: RpcRequest['id'], result: unknown): void {
  if (id !== undefined) {
    connection.send({ id, result });
  }
}

function sendError(connection: WebSocketConnection, id: RpcRequest['id'], error: unknown): void {
  if (id !== undefined) {
    const code = error instanceof Error && error.name === 'GatewaySessionConflictError'
      ? 'session_conflict'
      : undefined;
    connection.send({
      id,
      error: {
        message: error instanceof Error ? error.message : String(error),
        code,
      },
    });
  }
}

function paramsRecord(params: unknown): Record<string, unknown> {
  return isRecord(params) ? params : {};
}

function paramsStringArray(value: unknown): string[] | undefined {
  if (Array.isArray(value)) {
    return value
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  if (typeof value === 'string') {
    const entries = value.split(/[\n,]/).map((entry) => entry.trim()).filter(Boolean);
    return entries.length > 0 ? entries : [];
  }
  return undefined;
}

function paramsGatewayAgentArgs(value: unknown): GatewayAgentArgs | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (!isRecord(value)) {
    return undefined;
  }
  const args: GatewayAgentArgs = {};
  if (typeof value.model === 'string' && value.model.trim()) {
    args.model = value.model.trim();
  }
  if (typeof value.permissionMode === 'string' && value.permissionMode.trim()) {
    args.permissionMode = value.permissionMode.trim() as GatewayAgentArgs['permissionMode'];
  }
  if (typeof value.effort === 'string' && value.effort.trim()) {
    args.effort = value.effort.trim() as GatewayAgentArgs['effort'];
  }
  if (Array.isArray(value.extraArgs)) {
    const extraArgs = value.extraArgs
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (extraArgs.length > 0) {
      args.extraArgs = extraArgs;
    }
  }
  return args;
}

async function handleRpcRequest(
  service: TestSpecRuntimeService,
  connection: WebSocketConnection,
  config: ResolvedGatewayConfig,
  auth: RpcAuthState,
  request: RpcRequest,
  subscriptions: Set<() => void>
): Promise<void> {
  if (!request.method) {
    sendError(connection, request.id, new Error('Missing RPC method'));
    return;
  }

  const params = paramsRecord(request.params);

  if (request.method === 'ui.bootstrap') {
    if (!auth.bootstrapToken || !consumeGatewayBootstrapToken(config.server.dataDir, auth.bootstrapToken)) {
      sendError(connection, request.id, new Error('Invalid or expired UI bootstrap token'));
      return;
    }
    auth.authenticated = true;
    auth.bootstrapToken = undefined;
    sendResult(connection, request.id, {
      token: ensureGatewayToken(config.server.dataDir),
    });
    return;
  }

  if (!auth.authenticated) {
    sendError(connection, request.id, new Error('Call ui.bootstrap before using service RPC methods'));
    return;
  }

  switch (request.method) {
    case 'subscribe': {
      const filter: RuntimeEventFilter = {
        runId: typeof params.runId === 'string' ? params.runId : undefined,
        sessionId: typeof params.sessionId === 'string' ? params.sessionId : undefined,
      };
      // A connection has one active subscription; replace any prior one so
      // re-subscribing (e.g. to change the filter) does not duplicate events.
      for (const unsubscribe of subscriptions) {
        unsubscribe();
      }
      subscriptions.clear();
      const unsubscribe = service.subscribe(filter, (event) => {
        connection.send({ method: 'event', params: event });
      });
      subscriptions.add(unsubscribe);
      sendResult(connection, request.id, { subscribed: true });
      return;
    }
    case 'sendMessage':
      sendResult(connection, request.id, service.sendMessage({
        prompt: typeof params.prompt === 'string' ? params.prompt : '',
        sessionId: typeof params.sessionId === 'string' ? params.sessionId : undefined,
        agent: typeof params.agent === 'string' ? params.agent : undefined,
      }));
      return;
    case 'cancelRun':
      sendResult(connection, request.id, {
        cancelled: await service.cancelRun(String(params.runId ?? '')),
      });
      return;
    case 'getEffectiveConfig':
      sendResult(connection, request.id, service.getEffectiveConfig());
      return;
    case 'updateConfig':
      sendResult(connection, request.id, service.updateConfig(paramsRecord(params.patch)));
      return;
    case 'updateAgent':
      sendResult(connection, request.id, service.updateAgent(
        String(params.agentName ?? params.name ?? ''),
        {
          description: String(params.description ?? ''),
          prompt: String(params.prompt ?? ''),
          skills: paramsStringArray(params.skills),
          args: paramsGatewayAgentArgs(params.args),
          makeMaster: params.makeMaster === true,
        }
      ));
      return;
    case 'setMasterAgent':
      sendResult(connection, request.id, service.setMasterAgent(String(params.agentName ?? params.name ?? '')));
      return;
    case 'removeAgent':
      sendResult(connection, request.id, service.removeAgent(String(params.agentName ?? params.name ?? '')));
      return;
    case 'listAgentTemplates':
      sendResult(connection, request.id, service.listAgentTemplates());
      return;
    case 'addAgentFromTemplate':
      sendResult(connection, request.id, service.addAgentFromTemplate(
        String(params.templateName ?? params.template ?? ''),
        typeof params.agentName === 'string' || typeof params.name === 'string'
          ? String(params.agentName ?? params.name)
          : undefined,
        params.makeMaster === true
      ));
      return;
    case 'getSkill':
      sendResult(connection, request.id, service.getSkill(String(params.skillId ?? params.id ?? '')));
      return;
    case 'listSkills':
      sendResult(connection, request.id, service.listSkills());
      return;
    case 'importSkill':
      sendResult(connection, request.id, service.importSkill(
        String(params.sourcePath ?? params.path ?? ''),
        typeof params.skillId === 'string' || typeof params.id === 'string'
          ? String(params.skillId ?? params.id)
          : undefined
      ));
      return;
    case 'updateSkill':
      sendResult(connection, request.id, service.updateSkill(
        String(params.skillId ?? params.id ?? ''),
        String(params.content ?? ''),
        params.scope === 'global' ? 'global' : 'project'
      ));
      return;
    case 'getPrompt':
      sendResult(connection, request.id, service.getPrompt(String(params.promptId ?? params.id ?? '')));
      return;
    case 'updatePrompt':
      sendResult(connection, request.id, service.updatePrompt(
        String(params.promptId ?? params.id ?? ''),
        String(params.content ?? ''),
        typeof params.promptPath === 'string' ? params.promptPath : undefined
      ));
      return;
    case 'listSessions':
      sendResult(connection, request.id, service.listSessions(typeof params.limit === 'number' ? params.limit : undefined));
      return;
    case 'getSession':
      sendResult(connection, request.id, service.getSession(String(params.sessionId ?? '')));
      return;
    case 'updateSessionTitle':
      sendResult(connection, request.id, service.updateSessionTitle(
        String(params.sessionId ?? ''),
        String(params.title ?? '')
      ));
      return;
    case 'deleteSession':
      sendResult(connection, request.id, service.deleteSession(String(params.sessionId ?? '')));
      return;
    case 'getSessionMessages':
      sendResult(connection, request.id, service.getSessionMessages(String(params.sessionId ?? '')));
      return;
    case 'searchSessions':
      sendResult(connection, request.id, service.searchSessions(String(params.query ?? '')));
      return;
    case 'listRuns':
      sendResult(connection, request.id, service.listRuns(String(params.sessionId ?? '')));
      return;
    case 'getRun':
      sendResult(connection, request.id, service.getRun(String(params.runId ?? '')));
      return;
    case 'listRunEvents':
      sendResult(connection, request.id, service.listRunEvents(String(params.runId ?? '')));
      return;
    case 'listSessionAgentEvents':
      sendResult(connection, request.id, service.listSessionAgentEvents(String(params.sessionId ?? '')));
      return;
    case 'listRawEvents':
      sendResult(connection, request.id, service.listRawEvents({
        runId: typeof params.runId === 'string' ? params.runId : undefined,
        sessionId: typeof params.sessionId === 'string' ? params.sessionId : undefined,
      }));
      return;
    case 'listRunFileChanges':
      sendResult(connection, request.id, service.listRunFileChanges(String(params.runId ?? '')));
      return;
    case 'readFilePreview':
      sendResult(connection, request.id, service.readFilePreview(String(params.filePath ?? params.path ?? '')));
      return;
    default:
      sendError(connection, request.id, new Error(`Unknown RPC method: ${request.method}`));
  }
}

export function attachGatewayRpc(options: {
  server: http.Server;
  config: ResolvedGatewayConfig;
  service: TestSpecRuntimeService;
}): void {
  options.server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url ?? '/', `http://${request.headers.host ?? '127.0.0.1'}`);
    if (url.pathname !== '/rpc') {
      notFound(socket);
      return;
    }
    const auth = getAuthState(request, url, options.config);
    if (!auth) {
      unauthorized(socket);
      return;
    }

    const subscriptions = new Set<() => void>();
    const connection = acceptWebSocket({
      request,
      socket,
      head,
      onMessage: (ws, message) => {
        let parsed: RpcRequest;
        try {
          parsed = JSON.parse(message) as RpcRequest;
        } catch {
          sendError(ws, null, new Error('Invalid JSON-RPC payload'));
          return;
        }
        void handleRpcRequest(options.service, ws, options.config, auth, parsed, subscriptions).catch((error) => {
          sendError(ws, parsed.id, error);
        });
      },
      onClose: () => {
        for (const unsubscribe of subscriptions) {
          unsubscribe();
        }
        subscriptions.clear();
      },
    });

    connection?.send({
      method: 'ready',
      params: {
        projectRoot: options.config.projectRoot,
      },
    });
  });
}
