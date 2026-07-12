import { Command } from 'commander';
import ora from 'ora';

import { loadGatewayConfig } from '../gateway/config/index.js';
import type { TestSpecRuntimeService } from '../gateway/service/index.js';
import type {
  GatewayAgentEventRecord,
  GatewayMessageRecord,
  GatewayRunRecord,
  GatewaySessionRecord,
} from '../gateway/store/types.js';

interface SessionsListOptions {
  limit?: string;
  json?: boolean;
}

interface SessionsShowOptions {
  json?: boolean;
}

interface SessionsSearchOptions {
  json?: boolean;
}

interface SessionSummary {
  session: GatewaySessionRecord;
  lastMessage?: GatewayMessageRecord;
  runCount: number;
}

interface SessionDetail {
  session: GatewaySessionRecord;
  messages: GatewayMessageRecord[];
  runs: GatewayRunRecord[];
  agentEvents: GatewayAgentEventRecord[];
}

function parseLimit(input: string | undefined): number | undefined {
  if (input === undefined) {
    return undefined;
  }
  const parsed = Number(input);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid limit: ${input}`);
  }
  return parsed;
}

function formatDate(value: number): string {
  return new Date(value).toISOString();
}

function snippet(value: string | undefined, maxLength = 80): string {
  if (!value) {
    return '';
  }
  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength - 1)}...` : normalized;
}

async function createRuntimeService(): Promise<TestSpecRuntimeService> {
  const config = loadGatewayConfig(process.cwd());
  const { TestSpecRuntimeService } = await import('../gateway/service/index.js');
  return new TestSpecRuntimeService(config);
}

function buildSummary(service: TestSpecRuntimeService, session: GatewaySessionRecord): SessionSummary {
  const messages = service.getSessionMessages(session.id);
  return {
    session,
    lastMessage: messages.at(-1),
    runCount: service.listRuns(session.id).length,
  };
}

function printSessionSummaries(summaries: SessionSummary[]): void {
  if (summaries.length === 0) {
    console.log('No sessions found.');
    return;
  }

  for (const summary of summaries) {
    console.log(`${summary.session.id}`);
    console.log(`  Status: ${summary.session.status}`);
    console.log(`  Agent: ${summary.session.agent}`);
    console.log(`  Updated: ${formatDate(summary.session.updatedAt)}`);
    console.log(`  Runs: ${summary.runCount}`);
    if (summary.lastMessage) {
      console.log(`  Last: [${summary.lastMessage.role}] ${snippet(summary.lastMessage.content)}`);
    }
  }
}

function printSessionDetail(detail: SessionDetail): void {
  console.log(`Session: ${detail.session.id}`);
  console.log(`Status: ${detail.session.status}`);
  console.log(`Agent: ${detail.session.agent}`);
  console.log(`Created: ${formatDate(detail.session.createdAt)}`);
  console.log(`Updated: ${formatDate(detail.session.updatedAt)}`);
  console.log();

  console.log('Messages:');
  if (detail.messages.length === 0) {
    console.log('  (none)');
  } else {
    for (const message of detail.messages) {
      console.log(`  [${message.role}] ${message.content}`);
    }
  }

  console.log();
  console.log('Runs:');
  if (detail.runs.length === 0) {
    console.log('  (none)');
  } else {
    for (const run of detail.runs) {
      const finished = run.finishedAt ? `, finished ${formatDate(run.finishedAt)}` : '';
      console.log(`  ${run.id}: ${run.status}, agent ${run.agent}${finished}`);
      if (run.error) {
        console.log(`    Error: ${run.error}`);
      }
    }
  }

  console.log();
  console.log('Agent Events:');
  if (detail.agentEvents.length === 0) {
    console.log('  (none)');
  } else {
    for (const event of detail.agentEvents) {
      const content = event.content ? `: ${snippet(event.content, 100)}` : '';
      console.log(`  [${event.agentName}] ${event.eventKind}${content}`);
    }
  }
}

function buildDetail(service: TestSpecRuntimeService, sessionId: string): SessionDetail {
  const session = service.getSession(sessionId);
  if (!session) {
    throw new Error(`Session not found: ${sessionId}`);
  }
  return {
    session,
    messages: service.getSessionMessages(sessionId),
    runs: service.listRuns(sessionId),
    agentEvents: service.listSessionAgentEvents(sessionId),
  };
}

export function registerSessionsCommand(program: Command): void {
  const sessions = program
    .command('sessions')
    .description('Query TestSpec runtime sessions');

  sessions
    .command('list')
    .description('List runtime sessions')
    .option('--limit <n>', 'Maximum number of sessions to show')
    .option('--json', 'Output sessions as JSON')
    .action(async (options: SessionsListOptions) => {
      let service: TestSpecRuntimeService | undefined;
      try {
        const limit = parseLimit(options.limit);
        service = await createRuntimeService();
        const runtime = service;
        const summaries = runtime.listSessions(limit).map((session) => buildSummary(runtime, session));
        if (options.json) {
          console.log(JSON.stringify(summaries, null, 2));
        } else {
          printSessionSummaries(summaries);
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      } finally {
        service?.close();
      }
    });

  sessions
    .command('show <session-id>')
    .description('Show a runtime session transcript and agent activity')
    .option('--json', 'Output session detail as JSON')
    .action(async (sessionId: string, options: SessionsShowOptions) => {
      let service: TestSpecRuntimeService | undefined;
      try {
        service = await createRuntimeService();
        const detail = buildDetail(service, sessionId);
        if (options.json) {
          console.log(JSON.stringify(detail, null, 2));
        } else {
          printSessionDetail(detail);
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      } finally {
        service?.close();
      }
    });

  sessions
    .command('search <query>')
    .description('Search runtime session messages')
    .option('--json', 'Output matched sessions as JSON')
    .action(async (query: string, options: SessionsSearchOptions) => {
      let service: TestSpecRuntimeService | undefined;
      try {
        service = await createRuntimeService();
        const runtime = service;
        const summaries = runtime.searchSessions(query).map((session) => buildSummary(runtime, session));
        if (options.json) {
          console.log(JSON.stringify(summaries, null, 2));
        } else {
          printSessionSummaries(summaries);
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      } finally {
        service?.close();
      }
    });
}
