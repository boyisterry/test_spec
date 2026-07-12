import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { runCLI } from '../helpers/run-cli.js';
import { createGatewayProject } from '../gateway/helpers/fake-claude.js';

function createEditor(projectRoot: string, marker: string): string {
  const editorPath = path.join(projectRoot, 'fake-editor.mjs');
  fs.writeFileSync(
    editorPath,
    `#!/usr/bin/env node
import * as fs from 'node:fs';
fs.appendFileSync(process.argv[2], ${JSON.stringify(`\n${marker}\n`)});
`
  );
  fs.chmodSync(editorPath, 0o755);
  return editorPath;
}

describe('gateway skill and prompt commands', () => {
  it('configures runtime agents from the CLI', async () => {
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-agent-cli-' });
    const importedSkillDir = path.join(projectRoot, 'external-review-skill');
    fs.mkdirSync(importedSkillDir, { recursive: true });
    fs.writeFileSync(path.join(importedSkillDir, 'SKILL.md'), 'Imported review skill');

    try {
      const add = await runCLI([
        'agents',
        'add',
        'qa-reviewer',
        '--description',
        'Reviews QA risk',
        '--prompt',
        'QA reviewer prompt',
        '--skill',
        'api-basic-validation',
        '--import-skill',
        importedSkillDir,
        '--model',
        'claude-opus-test',
        '--permission-mode',
        'plan',
        '--effort',
        'high',
        '--extra-arg',
        '--max-turns',
        '--extra-arg',
        '8',
        '--json',
      ], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(add.exitCode).toBe(0);
      const added = JSON.parse(add.stdout) as { agents: Array<{ name: string; prompt: string }> };
      expect(added.agents).toEqual(expect.arrayContaining([
        expect.objectContaining({
          name: 'qa-reviewer',
          prompt: 'testspec/agents/qa-reviewer.md',
          skills: ['api-basic-validation', 'external-review-skill'],
          args: {
            model: 'claude-opus-test',
            permissionMode: 'plan',
            effort: 'high',
            extraArgs: ['--max-turns', '8'],
          },
        }),
      ]));
      expect(fs.readFileSync(path.join(projectRoot, 'testspec', 'agents', 'qa-reviewer.md'), 'utf-8')).toBe('QA reviewer prompt');
      expect(fs.readFileSync(path.join(projectRoot, 'testspec', 'skills', 'external-review-skill', 'SKILL.md'), 'utf-8')).toBe('Imported review skill');

      const append = await runCLI(['prompt', 'show', 'append'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(append.exitCode).toBe(0);
      expect(append.stdout).toContain('qa-reviewer');
      expect(append.stdout).toContain(path.join(projectRoot, '.testspec', 'shared', 'agents', 'qa-reviewer'));

      const skillList = await runCLI(['skills', 'list', '--json'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(skillList.exitCode).toBe(0);
      expect(JSON.parse(skillList.stdout)).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'external-review-skill', source: 'project' }),
      ]));

      const master = await runCLI(['agents', 'master', 'qa-reviewer', '--json'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(master.exitCode).toBe(0);
      expect(JSON.parse(master.stdout)).toEqual(expect.objectContaining({
        masterAgent: 'qa-reviewer',
      }));

      const removeMaster = await runCLI(['agents', 'remove', 'qa-reviewer', '--yes'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(removeMaster.exitCode).toBe(1);
      expect(`${removeMaster.stdout}\n${removeMaster.stderr}`).toContain('Cannot remove master agent');

      const resetMaster = await runCLI(['agents', 'master', 'testspec-master', '--json'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(resetMaster.exitCode).toBe(0);

      const remove = await runCLI(['agents', 'remove', 'qa-reviewer', '--yes', '--json'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(remove.exitCode).toBe(0);
      expect(JSON.parse(remove.stdout).agents).not.toEqual(expect.arrayContaining([
        expect.objectContaining({ name: 'qa-reviewer' }),
      ]));
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('shows and edits skill overlays through the configured editor', async () => {
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-doc-cli-' });
    const editor = createEditor(projectRoot, 'Edited by skill test');

    try {
      const show = await runCLI(['skills', 'show', 'api-basic-validation', '--json'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(show.exitCode).toBe(0);
      const shown = JSON.parse(show.stdout) as { source: string; content: string };
      expect(shown.source).toBe('built-in');
      expect(shown.content).toContain('api-basic-validation');

      const edit = await runCLI(['skills', 'edit', 'api-basic-validation', '--json'], {
        cwd: projectRoot,
        env: { EDITOR: editor },
        timeoutMs: 10000,
      });
      expect(edit.exitCode).toBe(0);
      const edited = JSON.parse(edit.stdout) as { source: string; path: string; content: string };
      expect(edited.source).toBe('project');
      expect(edited.path).toBe(path.join(fs.realpathSync(projectRoot), 'testspec', 'skills', 'api-basic-validation', 'SKILL.md'));
      expect(edited.content).toContain('Edited by skill test');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('shows generated prompts and edits agent prompt overlays', async () => {
    const { projectRoot } = createGatewayProject({ prefix: 'testspec-gateway-doc-cli-' });
    const editor = createEditor(projectRoot, 'Edited by prompt test');

    try {
      const append = await runCLI(['prompt', 'show', 'append'], {
        cwd: projectRoot,
        timeoutMs: 10000,
      });
      expect(append.exitCode).toBe(0);
      expect(append.stdout).toContain('spec-reviewer');

      const edit = await runCLI(['prompt', 'edit', 'testspec-master', '--json'], {
        cwd: projectRoot,
        env: { EDITOR: editor },
        timeoutMs: 10000,
      });
      expect(edit.exitCode).toBe(0);
      const edited = JSON.parse(edit.stdout) as { source: string; path: string; content: string };
      expect(edited.source).toBe('project');
      expect(edited.path).toBe(path.join(fs.realpathSync(projectRoot), 'testspec', 'agents', 'testspec-master.md'));
      expect(edited.content).toContain('Edited by prompt test');

      const configYaml = fs.readFileSync(path.join(projectRoot, 'testspec', 'config.yaml'), 'utf-8');
      expect(configYaml).toContain('prompt: testspec/agents/testspec-master.md');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  it('reports generated prompts as read-only for edit', async () => {
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-gateway-doc-cli-'));
    fs.mkdirSync(path.join(projectRoot, 'testspec'), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'testspec', 'config.yaml'), 'schema: testspec\n');

    try {
      const result = await runCLI(['prompt', 'edit', 'system'], {
        cwd: projectRoot,
        env: { EDITOR: createEditor(projectRoot, 'unused') },
        timeoutMs: 10000,
      });

      expect(result.exitCode).toBe(1);
      expect(`${result.stdout}\n${result.stderr}`).toContain('Generated prompt "system" cannot be edited directly');
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
});
