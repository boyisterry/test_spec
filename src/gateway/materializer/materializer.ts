import * as fs from 'node:fs/promises';
import * as fsSync from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getGlobalConfigDir } from '../../core/global-config.js';
import type { ResolvedGatewayConfig } from '../config/schema.js';
import { cleanupGatewayRuntimeDirs } from './cleanup.js';

export interface GatewayRuntimeMaterialization {
  runtimeRoot: string;
  claudeDir: string;
  agentsDir: string;
  skillsDir: string;
  agentSkillsDir: string;
  promptsDir: string;
  appendPromptPath: string;
  systemPromptPath: string;
  agentManifestPath: string;
}

function packageRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function listSkillDirs(root: string): Promise<string[]> {
  if (!(await pathExists(root))) {
    return [];
  }
  const entries = await fs.readdir(root, { withFileTypes: true });
  const dirs: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const skillPath = path.join(root, entry.name, 'SKILL.md');
    if (await pathExists(skillPath)) {
      dirs.push(entry.name);
    }
  }
  return dirs.sort();
}

async function copySkillSource(sourceRoot: string, targetRoot: string): Promise<void> {
  for (const skillDir of await listSkillDirs(sourceRoot)) {
    await fs.cp(path.join(sourceRoot, skillDir), path.join(targetRoot, skillDir), {
      recursive: true,
      force: true,
    });
  }
}

async function copySkillById(skillId: string, targetRoot: string, sourceRoots: string[]): Promise<boolean> {
  for (const sourceRoot of sourceRoots) {
    const sourcePath = path.join(sourceRoot, skillId);
    if (await pathExists(path.join(sourcePath, 'SKILL.md'))) {
      await fs.cp(sourcePath, path.join(targetRoot, skillId), {
        recursive: true,
        force: true,
      });
      return true;
    }
  }
  return false;
}

function escapeFrontmatter(value: string): string {
  return JSON.stringify(value);
}

async function loadPrompt(projectRoot: string, prompt: string): Promise<string> {
  const candidate = path.isAbsolute(prompt) ? prompt : path.resolve(projectRoot, prompt);
  if (fsSync.existsSync(candidate) && fsSync.statSync(candidate).isFile()) {
    return fs.readFile(candidate, 'utf-8');
  }
  return prompt;
}

function buildAgentFile(
  name: string,
  description: string,
  prompt: string,
  options: {
    cwd: string;
    skills: string[];
  }
): string {
  const skillSection = options.skills.length > 0
    ? `\n## Assigned TestSpec Skills\n\n${options.skills.map((skill) => `- \`${skill}\``).join('\n')}\n\nUse only these assigned skills unless the master explicitly asks for broader project context.\n`
    : '\n## Assigned TestSpec Skills\n\nNo agent-specific skills are configured. Use the shared TestSpec runtime skills when needed.\n';
  return `---
name: ${escapeFrontmatter(name)}
description: ${escapeFrontmatter(description)}
---

## Agent Workspace

Work from this directory unless the user or master agent explicitly instructs otherwise:

\`${options.cwd}\`

## Required Startup Reading

At the start of each invocation, read your local work-project responsibility and skill files before doing task work:

- \`${path.join(options.cwd, '.claude', 'agents', `${name}.md`)}\`
- \`${path.join(options.cwd, '.claude', 'skills')}\` and every assigned \`SKILL.md\` inside it

${prompt.trim()}
${skillSection}
`;
}

export function buildGatewaySubAgentRegistry(config: ResolvedGatewayConfig): string {
  const lines = Object.entries(config.agents)
    .filter(([name]) => name !== config.masterAgent)
    .map(([name, agent]) => {
      const cwd = config.agentWorkspaces[name] ?? config.workspace.cwd;
      const skills = agent.skills.length > 0 ? ` Skills: ${agent.skills.join(', ')}.` : '';
      return `- \`${name}\`: ${agent.description} Workspace: ${cwd}.${skills}`;
    });

  if (lines.length === 0) {
    return '';
  }

  return `## Available Sub-Agents

${lines.join('\n')}

You are the master coordinator. Decompose work, delegate specialized subtasks when useful, reconcile results, and produce the final user-facing answer.
`;
}

export function buildGatewaySystemPrompt(config: ResolvedGatewayConfig): string {
  return `You are running inside the TestSpec runtime service.

Project root: ${config.projectRoot}
Workspace cwd: ${config.workspace.cwd}
Master agent: ${config.masterAgent}

Use the materialized TestSpec skills and configured Claude agents from the runtime directory. Keep user-facing responses concise, and persist implementation decisions in the workspace when the requested task changes files.

When invoking or acting as an agent, the selected agent must first inspect its generated work-project files under \`<agent-workspace>/.claude/agents/<agent>.md\` and \`<agent-workspace>/.claude/skills/*/SKILL.md\`.
`;
}

export async function materializeGatewayRuntime(
  config: ResolvedGatewayConfig,
  runId: string
): Promise<GatewayRuntimeMaterialization> {
  const runtimeRoot = path.join(config.server.dataDir, 'runtime', runId);
  const claudeDir = path.join(runtimeRoot, '.claude');
  const agentsDir = path.join(claudeDir, 'agents');
  const skillsDir = path.join(claudeDir, 'skills');
  const agentSkillsDir = path.join(runtimeRoot, 'agent-skills');
  const promptsDir = path.join(runtimeRoot, 'prompts');
  const systemPromptPath = path.join(promptsDir, 'system.md');
  const appendPromptPath = path.join(promptsDir, 'append.md');
  const agentManifestPath = path.join(runtimeRoot, 'agents.json');

  await cleanupGatewayRuntimeDirs(config.server.dataDir, { keepRunIds: [runId] });
  await fs.rm(runtimeRoot, { recursive: true, force: true });
  await fs.mkdir(agentsDir, { recursive: true });
  await fs.mkdir(skillsDir, { recursive: true });
  await fs.mkdir(agentSkillsDir, { recursive: true });
  await fs.mkdir(promptsDir, { recursive: true });

  const skillSourceRoots = [
    path.join(config.projectRoot, 'testspec', 'skills'),
    path.join(getGlobalConfigDir(), 'skills'),
    path.join(packageRoot(), 'skills'),
  ];
  await copySkillSource(path.join(packageRoot(), 'skills'), skillsDir);
  await copySkillSource(path.join(getGlobalConfigDir(), 'skills'), skillsDir);
  await copySkillSource(path.join(config.projectRoot, 'testspec', 'skills'), skillsDir);

  await fs.mkdir(config.workspace.sharedDir, { recursive: true });

  const resolvedAgents: Record<string, {
    description: string;
    prompt: string;
    cwd: string;
    skills: string[];
    missingSkills: string[];
  }> = {};
  for (const [name, agent] of Object.entries(config.agents)) {
    const prompt = await loadPrompt(config.projectRoot, agent.prompt);
    const cwd = config.agentWorkspaces[name] ?? config.workspace.cwd;
    await fs.mkdir(cwd, { recursive: true });
    const missingSkills: string[] = [];
    const perAgentSkillsDir = path.join(agentSkillsDir, name);
    const localClaudeDir = path.join(cwd, '.claude');
    const localAgentsDir = path.join(localClaudeDir, 'agents');
    const localSkillsDir = path.join(localClaudeDir, 'skills');
    await fs.mkdir(perAgentSkillsDir, { recursive: true });
    await fs.mkdir(localAgentsDir, { recursive: true });
    await fs.mkdir(localSkillsDir, { recursive: true });
    for (const skillId of agent.skills) {
      const copied = await copySkillById(skillId, perAgentSkillsDir, skillSourceRoots);
      await copySkillById(skillId, localSkillsDir, skillSourceRoots);
      if (!copied) {
        missingSkills.push(skillId);
      }
    }
    resolvedAgents[name] = {
      description: agent.description,
      prompt,
      cwd,
      skills: agent.skills,
      missingSkills,
    };
    await fs.writeFile(
      path.join(agentsDir, `${name}.md`),
      buildAgentFile(name, agent.description, prompt, {
        cwd,
        skills: agent.skills,
      }),
      'utf-8'
    );
    await fs.writeFile(
      path.join(localAgentsDir, `${name}.md`),
      buildAgentFile(name, agent.description, prompt, {
        cwd,
        skills: agent.skills,
      }),
      'utf-8'
    );
  }

  const registry = buildGatewaySubAgentRegistry(config);
  await fs.writeFile(systemPromptPath, buildGatewaySystemPrompt(config), 'utf-8');
  await fs.writeFile(appendPromptPath, registry, 'utf-8');
  await fs.writeFile(
    agentManifestPath,
    `${JSON.stringify({
      masterAgent: config.masterAgent,
      agents: resolvedAgents,
      sharedDir: config.workspace.sharedDir,
    }, null, 2)}\n`,
    'utf-8'
  );

  return {
    runtimeRoot,
    claudeDir,
    agentsDir,
    skillsDir,
    agentSkillsDir,
    promptsDir,
    systemPromptPath,
    appendPromptPath,
    agentManifestPath,
  };
}
