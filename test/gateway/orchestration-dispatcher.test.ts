import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  AgentDispatcher,
  LeaderPlanner,
  OrchestrationEngine,
  OrchestrationSqliteStore,
  type OrchestrationStepRecord,
  type StepAttemptRecord,
} from '../../src/gateway/orchestration/index.js';

describe('structured orchestration dispatch', () => {
  it('runs each worker in its own configured cwd and parses typed worker/leader results', async () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-structured-dispatch-'));
    const observations = path.join(projectRoot, 'observations.json');
    const fakeClaude = path.join(projectRoot, 'fake-claude.mjs');
    fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
    fs.writeFileSync(fakeClaude, `#!/usr/bin/env node
import * as fs from 'node:fs';
const args = process.argv.slice(2);
const prompt = args.at(-1) ?? '';
const agent = args[args.indexOf('--agent') + 1];
const existing = fs.existsSync(${JSON.stringify(observations)}) ? JSON.parse(fs.readFileSync(${JSON.stringify(observations)}, 'utf8')) : [];
existing.push({ agent, cwd: process.cwd(), hasJsonSchema: args.includes('--json-schema') });
fs.writeFileSync(${JSON.stringify(observations)}, JSON.stringify(existing));
if (agent === 'testspec-leader') {
  const goalId = prompt.match(/"id": "([^"]+)"/)?.[1] ?? 'missing';
  const revision = Number(prompt.match(/"planRevision": (\d+)/)?.[1] ?? '0') + 1;
  console.log(JSON.stringify({ type: 'result', subtype: 'success', structured_output: {
    schemaVersion: 1, goalId, planRevision: revision, phase: 'analysis', assessment: 'Analysis is required',
    completedStepIds: [], planChanges: [{ op: 'add', stepId: 'analysis-1', agent: 'test-analysis-agent',
      phase: 'analysis', objective: 'Analyze requirements', dependsOn: [], inputs: [],
      expectedOutputs: ['analysis.md'], completionCriteria: ['Coverage documented'], priority: 1 }],
    findings: [], gateRequest: null, nextAction: 'dispatch', userBlocker: null
  }}));
} else {
  const goalId = prompt.match(/Goal ID: ([^\\n]+)/)?.[1] ?? 'missing';
  const stepId = prompt.match(/Step ID: ([^\\n]+)/)?.[1] ?? 'missing';
  const attemptId = prompt.match(/Attempt ID: ([^\\n]+)/)?.[1] ?? 'missing';
  console.log(JSON.stringify({ type: 'result', subtype: 'success', structured_output: {
    schemaVersion: 1, goalId, stepId, attemptId, status: 'completed', summary: 'Analysis complete',
    artifacts: [{ path: 'analysis.md', kind: 'created' }], findings: [],
    completionEvidence: ['analysis.md exists'], recommendedNextSteps: ['review analysis']
  }}));
}
`);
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
  masterAgent: testspec-leader
  agents:
    testspec-leader:
      description: Leader
      prompt: Plan work.
      skills: []
    test-analysis-agent:
      description: Analysis worker
      prompt: Analyze requirements.
      skills: []
`);

    const store = new OrchestrationSqliteStore(path.join(projectRoot, '.testspec', 'data', 'gateway.db'));
    const engine = new OrchestrationEngine(store);
    try {
      const goal = await engine.createGoal({
        projectRoot, workProject: 'local', workDir: path.join(projectRoot, 'workspace'),
        objective: 'Analyze and test requirements', leaderAgent: 'testspec-leader',
      });
      const now = Date.now();
      const step: OrchestrationStepRecord = {
        id: 'analysis-1', goalId: goal.id, planRevision: 1, phase: 'analysis',
        agent: 'test-analysis-agent', objective: 'Analyze requirements', status: 'ready', priority: 1,
        dependencies: [], inputs: [], expectedOutputs: ['analysis.md'],
        completionCriteria: ['Coverage documented'], createdAt: now, updatedAt: now, version: 1,
      };
      const attempt: StepAttemptRecord = {
        id: 'attempt-analysis-1', goalId: goal.id, stepId: step.id, attempt: 1,
        status: 'queued', createdAt: now,
      };
      const dispatched = await new AgentDispatcher().dispatch(goal, step, attempt);
      expect(dispatched.result).toEqual(expect.objectContaining({
        goalId: goal.id, stepId: step.id, attemptId: attempt.id, status: 'completed',
      }));
      expect(fs.existsSync(dispatched.resultPath)).toBe(true);

      const plan = await new LeaderPlanner().updatePlan(engine.getSnapshot(goal.id), 'initial planning');
      expect(plan).toEqual(expect.objectContaining({
        goalId: goal.id, planRevision: 1, nextAction: 'dispatch',
      }));
      expect(plan.planChanges[0]).toEqual(expect.objectContaining({ agent: 'test-analysis-agent' }));

      const observed = JSON.parse(fs.readFileSync(observations, 'utf-8')) as Array<Record<string, unknown>>;
      const canonicalProjectRoot = fs.realpathSync(projectRoot);
      expect(observed).toEqual(expect.arrayContaining([
        expect.objectContaining({
          agent: 'test-analysis-agent',
          cwd: path.join(canonicalProjectRoot, 'workspace', 'agents', 'test-analysis-agent'),
          hasJsonSchema: true,
        }),
        expect.objectContaining({
          agent: 'testspec-leader',
          cwd: path.join(canonicalProjectRoot, 'workspace', 'agents', 'testspec-leader'),
          hasJsonSchema: true,
        }),
      ]));
    } finally {
      store.close();
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
