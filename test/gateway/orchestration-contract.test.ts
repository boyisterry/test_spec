import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import { GatewayRunController } from '../../src/gateway/orchestrator/index.js';
import { GatewaySqliteStore } from '../../src/gateway/store/index.js';

function createProject(events: unknown[]): { projectRoot: string; fakeClaude: string } {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-orchestration-contract-'));
  const fakeClaude = path.join(projectRoot, 'fake-claude.mjs');
  fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
  fs.writeFileSync(fakeClaude, [
    '#!/usr/bin/env node',
    ...events.map((event) => `console.log(${JSON.stringify(JSON.stringify(event))});`),
    '',
  ].join('\n'));
  fs.chmodSync(fakeClaude, 0o755);
  fs.writeFileSync(path.join(projectRoot, 'testspec', 'config.yaml'), `schema: testspec
gateway:
  server:
    dataDir: .testspec/data
  claude:
    executable: ${JSON.stringify(fakeClaude)}
  activeProject: local
  workProjects:
    local:
      rootDir: workspace
      addDirs: []
  orchestration:
    enforceReview: true
    reviewerAgent: case-review-agent
    passPattern: '\\bPASS\\b'
  masterAgent: testspec-leader
  agents:
    testspec-leader:
      description: Leader
      prompt: Coordinate the workflow.
      skills: []
    case-writer-agent:
      description: Writer
      prompt: Write cases.
      skills: []
    case-review-agent:
      description: Reviewer
      prompt: Review cases and return PASS or REWORK.
      skills: []
`);
  return { projectRoot, fakeClaude };
}

const writerEvents = [
  {
    type: 'assistant',
    message: { content: [{
      type: 'tool_use', id: 'call-writer', name: 'Agent',
      input: { subagent_type: 'case-writer-agent', description: 'Write cases' },
    }] },
  },
  {
    type: 'system', subtype: 'task_started', task_id: 'task-writer',
    tool_use_id: 'call-writer', subagent_type: 'case-writer-agent',
  },
  {
    type: 'assistant', subagent_type: 'case-writer-agent', parent_tool_use_id: 'call-writer',
    content: 'Cases written.',
  },
  { type: 'system', subtype: 'task_updated', task_id: 'task-writer', patch: { status: 'completed' } },
];

describe('leader orchestration review contract', () => {
  it('fails a delegated workflow that has no final reviewer PASS', async () => {
    const { projectRoot } = createProject([...writerEvents, { type: 'result', subtype: 'success' }]);
    try {
      const result = await new GatewayRunController().run({
        projectRoot,
        prompt: 'write cases',
        sessionId: '11111111-1111-4111-8111-111111111111',
        trustProject: true,
      });
      expect(result).toEqual(expect.objectContaining({
        status: 'failed',
        error: expect.stringContaining('did not return an explicit PASS'),
      }));
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('completes when every delegated instance is terminal and the final reviewer passes', async () => {
    const reviewEvents = [
      {
        type: 'assistant',
        message: { content: [{
          type: 'tool_use', id: 'call-reviewer', name: 'Agent',
          input: { subagent_type: 'case-review-agent', description: 'Review cases' },
        }] },
      },
      {
        type: 'system', subtype: 'task_started', task_id: 'task-reviewer',
        tool_use_id: 'call-reviewer', subagent_type: 'case-review-agent',
      },
      {
        type: 'assistant', subagent_type: 'case-review-agent', parent_tool_use_id: 'call-reviewer',
        content: 'All quality gates passed.\nPASS',
      },
      { type: 'system', subtype: 'task_updated', task_id: 'task-reviewer', patch: { status: 'completed' } },
      { type: 'result', subtype: 'success' },
    ];
    const { projectRoot } = createProject([...writerEvents, ...reviewEvents]);
    try {
      const result = await new GatewayRunController().run({
        projectRoot,
        prompt: 'write and review cases',
        sessionId: '22222222-2222-4222-8222-222222222222',
        trustProject: true,
      });
      expect(result.status).toBe('completed');
      const store = new GatewaySqliteStore(path.join(projectRoot, '.testspec', 'data', 'gateway.db'));
      try {
        expect(store.getRun(result.runId)?.status).toBe('completed');
      } finally {
        store.close();
      }
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
