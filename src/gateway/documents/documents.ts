import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml, parseDocument, type Document as YamlDocument } from 'yaml';

import { getGlobalConfigDir } from '../../core/global-config.js';
import {
  GatewayProjectSchema,
  loadGatewayConfig,
  resolveGatewayPath,
  type GatewayAgentArgs,
  type GatewayAgentConfig,
  type GatewayProjectConfigInput,
  type ResolvedGatewayConfig,
} from '../config/index.js';
import { buildGatewaySubAgentRegistry, buildGatewaySystemPrompt } from '../materializer/index.js';

export type GatewayDocumentKind = 'skill' | 'prompt';
export type GatewayDocumentSource = 'project' | 'global' | 'built-in' | 'inline' | 'generated' | 'missing';
export type GatewayOverlayScope = 'project' | 'global';

export interface GatewayDocument {
  id: string;
  kind: GatewayDocumentKind;
  source: GatewayDocumentSource;
  path?: string;
  content: string;
  editable: boolean;
  overlayPath?: string;
}

export interface GatewayAgentUpdate {
  description: string;
  prompt: string;
  skills?: string[];
  args?: GatewayAgentArgs;
  makeMaster?: boolean;
}

export interface GatewayAgentTemplateSummary {
  name: string;
  description: string;
  prompt: string;
  skills: string[];
  args?: GatewayAgentArgs;
  configured: boolean;
}

export interface GatewaySkillSummary {
  id: string;
  source: GatewayDocumentSource;
  path: string;
}

const VALID_DOCUMENT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function packageRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
}

function assertDocumentId(id: string): void {
  if (!VALID_DOCUMENT_ID.test(id)) {
    throw new Error(`Invalid document id: ${id}`);
  }
}

function pathExists(filePath: string): boolean {
  return fs.existsSync(filePath);
}

function readFileIfExists(filePath: string): string | undefined {
  return pathExists(filePath) && fs.statSync(filePath).isFile()
    ? fs.readFileSync(filePath, 'utf-8')
    : undefined;
}

function ensureParentDir(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

function projectConfigPath(projectRoot: string): string {
  const yamlPath = path.join(projectRoot, 'testspec', 'config.yaml');
  const ymlPath = path.join(projectRoot, 'testspec', 'config.yml');
  return pathExists(yamlPath) ? yamlPath : pathExists(ymlPath) ? ymlPath : yamlPath;
}

function readProjectConfigDocument(projectRoot: string): YamlDocument {
  const configPath = projectConfigPath(projectRoot);
  if (!pathExists(configPath)) {
    return parseDocument('schema: testspec\n');
  }
  return parseDocument(fs.readFileSync(configPath, 'utf-8'));
}

function writeProjectConfigDocument(projectRoot: string, doc: YamlDocument): void {
  const configPath = projectConfigPath(projectRoot);
  ensureParentDir(configPath);
  fs.writeFileSync(configPath, doc.toString(), 'utf-8');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ensureGatewayNode(doc: YamlDocument): void {
  if (!doc.hasIn(['gateway'])) {
    doc.set('gateway', doc.createNode({}));
  }
}

function applyPatchToDoc(
  doc: YamlDocument,
  prefix: Array<string | number>,
  patch: Record<string, unknown>
): void {
  for (const [key, value] of Object.entries(patch)) {
    // undefined means "leave unchanged" (e.g. an empty browser form field).
    // Setting it via setIn would write `null`, which optional string schemas reject.
    if (value === undefined) {
      continue;
    }
    const nodePath = [...prefix, key];
    if (isPlainObject(value)) {
      applyPatchToDoc(doc, nodePath, value);
    } else {
      doc.setIn(nodePath, value);
    }
  }
}

function validateProjectConfigDocument(doc: YamlDocument): void {
  const raw = parseYaml(doc.toString());
  const gateway = isPlainObject(raw) ? raw.gateway : undefined;
  const parsed = GatewayProjectSchema.parse(gateway);
  if (!parsed.agents[parsed.masterAgent]) {
    const availableAgents = Object.keys(parsed.agents).sort().join(', ') || '(none)';
    throw new Error(
      `Gateway masterAgent "${parsed.masterAgent}" is not defined. Available agents: ${availableAgents}`
    );
  }
}

function ensureGatewayWorkDirectories(config: ResolvedGatewayConfig): void {
  fs.mkdirSync(config.workspace.sharedDir, { recursive: true });
  fs.mkdirSync(config.workspace.runDir, { recursive: true });
  for (const [agentName, cwd] of Object.entries(config.agentWorkspaces)) {
    fs.mkdirSync(cwd, { recursive: true });
    syncAgentClaudeWorkspace(config, agentName, cwd);
  }
}

function syncAgentClaudeWorkspace(config: ResolvedGatewayConfig, agentName: string, cwd: string): void {
  const agent = config.agents[agentName];
  if (!agent) {
    return;
  }
  const claudeDir = path.join(cwd, '.claude');
  const agentsDir = path.join(claudeDir, 'agents');
  const skillsDir = path.join(claudeDir, 'skills');
  fs.mkdirSync(agentsDir, { recursive: true });
  fs.mkdirSync(skillsDir, { recursive: true });

  const agentPrompt = agent.prompt ?? '';
  const promptPath = resolvePromptFile(config.projectRoot, agentPrompt);
  const prompt = promptPath ? readFileIfExists(promptPath) ?? agentPrompt : agentPrompt;
  fs.writeFileSync(
    path.join(agentsDir, `${agentName}.md`),
    buildWorkspaceAgentResponsibility(agentName, agent.description, prompt, agent.skills),
    'utf-8'
  );

  for (const skillId of agent.skills) {
    const target = path.join(skillsDir, skillId);
    const copied = [
      path.join(config.projectRoot, 'testspec', 'skills', skillId),
      path.join(getGlobalConfigDir(), 'skills', skillId),
      path.join(packageRoot(), 'skills', skillId),
    ].some((source) => {
      if (!pathExists(skillFilePath(path.dirname(source), path.basename(source)))) {
        return false;
      }
      fs.cpSync(source, target, { recursive: true, force: true });
      return true;
    });
    if (!copied) {
      fs.mkdirSync(target, { recursive: true });
      fs.writeFileSync(
        path.join(target, 'SKILL.md'),
        `# ${skillId}\n\nThis configured skill was not found in project, global, or built-in skill sources.\n`,
        'utf-8'
      );
    }
  }
}

function buildWorkspaceAgentResponsibility(
  agentName: string,
  description: string,
  prompt: string,
  skills: string[]
): string {
  return `# ${agentName}

## Responsibility

${description}

## System Prompt

${prompt.trim()}

## Assigned Skills

${skills.length > 0 ? skills.map((skill) => `- ${skill}`).join('\n') : 'No agent-specific skills are configured.'}

Before doing task work, read this responsibility file and the assigned skill files under \`.claude/skills/*/SKILL.md\` in this agent workspace.
`;
}

function relativeProjectPath(projectRoot: string, filePath: string): string {
  return path.relative(projectRoot, filePath).split(path.sep).join('/');
}

function sourceForPath(projectRoot: string, filePath: string): GatewayDocumentSource {
  const normalized = path.resolve(filePath);
  if (normalized.startsWith(path.resolve(projectRoot) + path.sep)) {
    return 'project';
  }
  if (normalized.startsWith(path.resolve(getGlobalConfigDir()) + path.sep)) {
    return 'global';
  }
  if (normalized.startsWith(packageRoot() + path.sep)) {
    return 'built-in';
  }
  return 'project';
}

function skillFilePath(root: string, skillId: string): string {
  return path.join(root, skillId, 'SKILL.md');
}

function listSkillSummaries(root: string, source: GatewayDocumentSource): GatewaySkillSummary[] {
  if (!pathExists(root) || !fs.statSync(root).isDirectory()) {
    return [];
  }
  return fs.readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      id: entry.name,
      source,
      path: skillFilePath(root, entry.name),
    }))
    .filter((entry) => pathExists(entry.path));
}

function skillOverlayPath(config: ResolvedGatewayConfig, skillId: string, scope: GatewayOverlayScope): string {
  return scope === 'global'
    ? skillFilePath(path.join(getGlobalConfigDir(), 'skills'), skillId)
    : skillFilePath(path.join(config.projectRoot, 'testspec', 'skills'), skillId);
}

function createSkillSkeleton(skillId: string): string {
  return `---
name: ${skillId}
description: Describe when to use this TestSpec skill.
---

# ${skillId}

Use this skill to describe specialized TestSpec runtime behavior.
`;
}

export function resolveGatewaySkill(config: ResolvedGatewayConfig, skillId: string): GatewayDocument {
  assertDocumentId(skillId);
  const candidates: Array<{ source: GatewayDocumentSource; path: string }> = [
    { source: 'project', path: skillFilePath(path.join(config.projectRoot, 'testspec', 'skills'), skillId) },
    { source: 'global', path: skillFilePath(path.join(getGlobalConfigDir(), 'skills'), skillId) },
    { source: 'built-in', path: skillFilePath(path.join(packageRoot(), 'skills'), skillId) },
  ];

  for (const candidate of candidates) {
    const content = readFileIfExists(candidate.path);
    if (content !== undefined) {
      return {
        id: skillId,
        kind: 'skill',
        source: candidate.source,
        path: candidate.path,
        content,
        editable: candidate.source !== 'built-in',
        overlayPath: skillOverlayPath(config, skillId, 'project'),
      };
    }
  }

  return {
    id: skillId,
    kind: 'skill',
    source: 'missing',
    content: createSkillSkeleton(skillId),
    editable: true,
    overlayPath: skillOverlayPath(config, skillId, 'project'),
  };
}

export function listGatewaySkills(config: ResolvedGatewayConfig): GatewaySkillSummary[] {
  const byId = new Map<string, GatewaySkillSummary>();
  for (const skill of [
    ...listSkillSummaries(path.join(packageRoot(), 'skills'), 'built-in'),
    ...listSkillSummaries(path.join(getGlobalConfigDir(), 'skills'), 'global'),
    ...listSkillSummaries(path.join(config.projectRoot, 'testspec', 'skills'), 'project'),
  ]) {
    byId.set(skill.id, skill);
  }
  return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
}

export function ensureGatewaySkillOverlay(
  config: ResolvedGatewayConfig,
  skillId: string,
  scope: GatewayOverlayScope = 'project'
): GatewayDocument {
  assertDocumentId(skillId);
  const overlayPath = skillOverlayPath(config, skillId, scope);
  if (!pathExists(overlayPath)) {
    const effective = resolveGatewaySkill(config, skillId);
    ensureParentDir(overlayPath);
    fs.writeFileSync(overlayPath, effective.content, 'utf-8');
  }

  return {
    id: skillId,
    kind: 'skill',
    source: scope,
    path: overlayPath,
    content: fs.readFileSync(overlayPath, 'utf-8'),
    editable: true,
    overlayPath,
  };
}

export function updateGatewaySkill(
  config: ResolvedGatewayConfig,
  skillId: string,
  content: string,
  scope: GatewayOverlayScope = 'project'
): GatewayDocument {
  assertDocumentId(skillId);
  const overlayPath = skillOverlayPath(config, skillId, scope);
  ensureParentDir(overlayPath);
  fs.writeFileSync(overlayPath, content, 'utf-8');
  return ensureGatewaySkillOverlay(config, skillId, scope);
}

export function importGatewaySkill(
  config: ResolvedGatewayConfig,
  sourcePath: string,
  skillId?: string
): GatewayDocument {
  const resolvedSourcePath = resolveGatewayPath(config.projectRoot, sourcePath);
  if (!pathExists(resolvedSourcePath)) {
    throw new Error(`Skill source not found: ${sourcePath}`);
  }

  const stats = fs.statSync(resolvedSourcePath);
  const inferredId = skillId ??
    (stats.isDirectory()
      ? path.basename(resolvedSourcePath)
      : path.basename(resolvedSourcePath, path.extname(resolvedSourcePath)) === 'SKILL'
        ? path.basename(path.dirname(resolvedSourcePath))
        : path.basename(resolvedSourcePath, path.extname(resolvedSourcePath)));
  assertDocumentId(inferredId);

  const overlayDir = path.join(config.projectRoot, 'testspec', 'skills', inferredId);
  const overlayPath = skillFilePath(path.join(config.projectRoot, 'testspec', 'skills'), inferredId);
  fs.rmSync(overlayDir, { recursive: true, force: true });
  ensureParentDir(overlayPath);

  if (stats.isDirectory()) {
    const sourceSkillPath = path.join(resolvedSourcePath, 'SKILL.md');
    if (!pathExists(sourceSkillPath)) {
      throw new Error(`Skill directory must contain SKILL.md: ${sourcePath}`);
    }
    fs.cpSync(resolvedSourcePath, overlayDir, { recursive: true, force: true });
  } else {
    fs.writeFileSync(overlayPath, fs.readFileSync(resolvedSourcePath, 'utf-8'), 'utf-8');
  }

  return ensureGatewaySkillOverlay(config, inferredId, 'project');
}

function resolvePromptFile(projectRoot: string, prompt: string): string | undefined {
  const candidate = resolveGatewayPath(projectRoot, prompt);
  return pathExists(candidate) && fs.statSync(candidate).isFile() ? candidate : undefined;
}

function getAgentPromptContent(config: ResolvedGatewayConfig, promptId: string): { content: string; path?: string; source: GatewayDocumentSource } {
  const agent = config.agents[promptId];
  if (!agent) {
    throw new Error(`Gateway prompt is not configured for agent: ${promptId}`);
  }

  const promptPath = resolvePromptFile(config.projectRoot, agent.prompt);
  if (promptPath) {
    return {
      content: fs.readFileSync(promptPath, 'utf-8'),
      path: promptPath,
      source: sourceForPath(config.projectRoot, promptPath),
    };
  }

  return {
    content: agent.prompt,
    source: 'inline',
  };
}

function promptOverlayPath(config: ResolvedGatewayConfig, promptId: string): string {
  return path.join(config.projectRoot, 'testspec', 'agents', `${promptId}.md`);
}

function updateGatewayAgentPromptPath(projectRoot: string, promptId: string, promptPath: string, description: string): void {
  const doc = readProjectConfigDocument(projectRoot);
  ensureGatewayNode(doc);
  if (!doc.hasIn(['gateway', 'masterAgent'])) {
    doc.setIn(['gateway', 'masterAgent'], 'testspec-master');
  }
  doc.setIn(['gateway', 'agents', promptId, 'description'], description);
  doc.setIn(['gateway', 'agents', promptId, 'prompt'], relativeProjectPath(projectRoot, promptPath));
  writeProjectConfigDocument(projectRoot, doc);
}

export function resolveGatewayPrompt(config: ResolvedGatewayConfig, promptId: string): GatewayDocument {
  assertDocumentId(promptId);
  if (promptId === 'system') {
    return {
      id: promptId,
      kind: 'prompt',
      source: 'generated',
      content: buildGatewaySystemPrompt(config),
      editable: false,
    };
  }
  if (promptId === 'append') {
    return {
      id: promptId,
      kind: 'prompt',
      source: 'generated',
      content: buildGatewaySubAgentRegistry(config),
      editable: false,
    };
  }

  const resolved = getAgentPromptContent(config, promptId);
  return {
    id: promptId,
    kind: 'prompt',
    source: resolved.source,
    path: resolved.path,
    content: resolved.content,
    editable: true,
    overlayPath: promptOverlayPath(config, promptId),
  };
}

export function ensureGatewayPromptOverlay(config: ResolvedGatewayConfig, promptId: string): GatewayDocument {
  assertDocumentId(promptId);
  if (promptId === 'system' || promptId === 'append') {
    throw new Error(`Generated prompt "${promptId}" cannot be edited directly`);
  }

  const agent = config.agents[promptId];
  if (!agent) {
    throw new Error(`Gateway prompt is not configured for agent: ${promptId}`);
  }

  const effective = getAgentPromptContent(config, promptId);
  const overlayPath = effective.path && effective.path.startsWith(path.resolve(config.projectRoot) + path.sep)
    ? effective.path
    : promptOverlayPath(config, promptId);

  if (!pathExists(overlayPath)) {
    ensureParentDir(overlayPath);
    fs.writeFileSync(overlayPath, effective.content, 'utf-8');
  }

  const desiredPromptRel = relativeProjectPath(config.projectRoot, overlayPath);
  if (agent.prompt !== desiredPromptRel) {
    updateGatewayAgentPromptPath(config.projectRoot, promptId, overlayPath, agent.description);
  }

  return {
    id: promptId,
    kind: 'prompt',
    source: 'project',
    path: overlayPath,
    content: fs.readFileSync(overlayPath, 'utf-8'),
    editable: true,
    overlayPath,
  };
}

export function updateGatewayPrompt(
  config: ResolvedGatewayConfig,
  promptId: string,
  content: string
): GatewayDocument {
  const overlay = ensureGatewayPromptOverlay(config, promptId);
  if (!overlay.path) {
    throw new Error(`Prompt overlay path is unavailable for ${promptId}`);
  }
  fs.writeFileSync(overlay.path, content, 'utf-8');
  return {
    ...overlay,
    content,
  };
}

export function saveGatewayAgentPrompt(
  config: ResolvedGatewayConfig,
  promptId: string,
  content: string,
  options: { promptPath?: string } = {}
): { document: GatewayDocument; config: ResolvedGatewayConfig } {
  assertDocumentId(promptId);
  const agent = config.agents[promptId];
  if (!agent) {
    throw new Error(`Gateway prompt is not configured for agent: ${promptId}`);
  }

  const requestedPath = options.promptPath?.trim();
  if (requestedPath && requestedPath !== agent.prompt) {
    const absolutePath = resolveGatewayPath(config.projectRoot, requestedPath);
    ensureParentDir(absolutePath);
    if (!pathExists(absolutePath)) {
      const current = getAgentPromptContent(config, promptId).content;
      fs.writeFileSync(absolutePath, current, 'utf-8');
    }
    updateGatewayAgentPromptPath(config.projectRoot, promptId, absolutePath, agent.description);
  }

  const workingConfig = loadGatewayConfig(config.projectRoot);
  const document = updateGatewayPrompt(workingConfig, promptId, content);
  return {
    document,
    config: loadGatewayConfig(config.projectRoot),
  };
}

export function updateGatewayConfig(projectRoot: string, patch: Partial<GatewayProjectConfigInput>): ResolvedGatewayConfig {
  const before = loadGatewayConfig(projectRoot);
  const doc = readProjectConfigDocument(projectRoot);
  ensureGatewayNode(doc);
  applyPatchToDoc(doc, ['gateway'], patch as Record<string, unknown>);
  validateProjectConfigDocument(doc);
  writeProjectConfigDocument(projectRoot, doc);
  const updated = loadGatewayConfig(projectRoot);
  ensureGatewayWorkDirectories(updated);
  if (patch.masterAgent && patch.masterAgent !== before.masterAgent) {
    syncMasterAgentDelegationRegistry(updated);
  }
  return updated;
}

const DELEGATION_SECTION_HEADER = '## Delegation Model';
const DELEGATION_SECTION_INTRO = 'Use the configured sub-agents instead of doing all specialized work yourself:';

function buildDelegationEntry(agentName: string, description: string): string {
  return `- \`${agentName}\`: ${description.trim()}`;
}

function upsertMarkdownSection(content: string, header: string, sectionBody: string): string {
  const headerIndex = content.indexOf(header);
  if (!sectionBody.trim()) {
    if (headerIndex === -1) {
      return content;
    }
    const afterHeader = content.slice(headerIndex);
    const nextHeaderMatch = afterHeader.slice(header.length).match(/\n## /);
    const sectionEnd = nextHeaderMatch
      ? headerIndex + header.length + (nextHeaderMatch.index ?? afterHeader.length)
      : content.length;
    const result = `${content.slice(0, headerIndex)}${content.slice(sectionEnd)}`;
    return result.replace(/\n{3,}/g, '\n\n').trimEnd() + (result.trim() ? '\n' : '');
  }

  const fullSection = sectionBody.endsWith('\n') ? sectionBody : `${sectionBody}\n`;
  if (headerIndex === -1) {
    const separator = content.trimEnd() ? '\n\n' : '';
    return `${content.trimEnd()}${separator}${fullSection}`;
  }

  const afterHeader = content.slice(headerIndex);
  const nextHeaderMatch = afterHeader.slice(header.length).match(/\n## /);
  const sectionEnd = nextHeaderMatch
    ? headerIndex + header.length + (nextHeaderMatch.index ?? 0)
    : content.length;
  return `${content.slice(0, headerIndex)}${fullSection}${content.slice(sectionEnd)}`;
}

function buildDelegationSection(subAgents: Array<{ name: string; description: string }>): string {
  if (subAgents.length === 0) {
    return '';
  }
  const lines = subAgents.map((agent) => buildDelegationEntry(agent.name, agent.description));
  return `${DELEGATION_SECTION_HEADER}\n\n${DELEGATION_SECTION_INTRO}\n\n${lines.join('\n')}`;
}

export function syncMasterAgentDelegationRegistry(config: ResolvedGatewayConfig): void {
  const masterAgent = config.masterAgent;
  const master = config.agents[masterAgent];
  if (!master) {
    return;
  }

  const subAgents = Object.entries(config.agents)
    .filter(([name]) => name !== masterAgent)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, agent]) => ({ name, description: agent.description }));

  const resolved = getAgentPromptContent(config, masterAgent);
  const nextContent = upsertMarkdownSection(resolved.content, DELEGATION_SECTION_HEADER, buildDelegationSection(subAgents));
  if (nextContent !== resolved.content) {
    updateGatewayPrompt(config, masterAgent, nextContent);
  }
}

export function listGatewayAgentTemplates(config: ResolvedGatewayConfig): GatewayAgentTemplateSummary[] {
  return Object.entries(config.agentTemplates)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, template]) => ({
      name,
      description: template.description,
      prompt: template.prompt,
      skills: [...template.skills],
      args: template.args,
      configured: Boolean(config.agents[name]),
    }));
}

export function addGatewayAgentFromTemplate(
  config: ResolvedGatewayConfig,
  templateName: string,
  options: {
    agentName?: string;
    makeMaster?: boolean;
  } = {}
): ResolvedGatewayConfig {
  assertDocumentId(templateName);
  const template = config.agentTemplates[templateName];
  if (!template) {
    throw new Error(`Gateway agent template is not configured: ${templateName}`);
  }
  const agentName = options.agentName ?? templateName;
  assertDocumentId(agentName);
  return updateGatewayAgent(config, agentName, {
    description: template.description,
    prompt: template.prompt,
    skills: [...template.skills],
    args: template.args,
    makeMaster: options.makeMaster,
  });
}

export function updateGatewayAgent(
  config: ResolvedGatewayConfig,
  agentName: string,
  agent: GatewayAgentUpdate
): ResolvedGatewayConfig {
  assertDocumentId(agentName);
  const existing = config.agents[agentName];
  const nextAgent: GatewayAgentConfig = {
    description: agent.description,
    prompt: agent.prompt,
    skills: agent.skills ?? existing?.skills ?? [],
  };
  if (agent.args !== undefined) {
    if (Object.keys(agent.args).length > 0) {
      nextAgent.args = agent.args;
    }
  } else if (existing?.args) {
    nextAgent.args = existing.args;
  }

  const doc = readProjectConfigDocument(config.projectRoot);
  ensureGatewayNode(doc);
  const mergedAgents = {
    ...config.agents,
    [agentName]: nextAgent,
  };
  doc.setIn(['gateway', 'agents'], mergedAgents);
  if (agent.args !== undefined && Object.keys(agent.args).length === 0) {
    doc.deleteIn(['gateway', 'agents', agentName, 'args']);
  }
  if (agent.makeMaster) {
    doc.setIn(['gateway', 'masterAgent'], agentName);
  }
  validateProjectConfigDocument(doc);
  writeProjectConfigDocument(config.projectRoot, doc);
  const updated = loadGatewayConfig(config.projectRoot);
  ensureGatewayWorkDirectories(updated);
  if (agent.makeMaster || agentName !== updated.masterAgent) {
    syncMasterAgentDelegationRegistry(updated);
  }
  return updated;
}

export function setGatewayMasterAgent(config: ResolvedGatewayConfig, agentName: string): ResolvedGatewayConfig {
  assertDocumentId(agentName);
  const updated = updateGatewayConfig(config.projectRoot, { masterAgent: agentName });
  syncMasterAgentDelegationRegistry(updated);
  return updated;
}

export function removeGatewayAgent(config: ResolvedGatewayConfig, agentName: string): ResolvedGatewayConfig {
  assertDocumentId(agentName);
  if (agentName === config.masterAgent) {
    throw new Error(`Cannot remove master agent "${agentName}". Set a different master agent first.`);
  }
  if (!config.agents[agentName]) {
    throw new Error(`Gateway agent is not configured: ${agentName}`);
  }

  const doc = readProjectConfigDocument(config.projectRoot);
  doc.deleteIn(['gateway', 'agents', agentName]);
  validateProjectConfigDocument(doc);
  writeProjectConfigDocument(config.projectRoot, doc);
  const updated = loadGatewayConfig(config.projectRoot);
  syncMasterAgentDelegationRegistry(updated);
  return updated;
}
