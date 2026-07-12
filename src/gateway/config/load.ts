import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';

import { getGlobalDataDir } from '../../core/global-config.js';
import { GatewayProjectSchema, type GatewayProjectConfigInput, type ResolvedGatewayConfig } from './schema.js';

const ProjectFileSchema = z
  .object({
    gateway: z.unknown().optional(),
  })
  .passthrough();

function expandHome(inputPath: string): string {
  if (inputPath === '~') {
    return os.homedir();
  }
  if (inputPath.startsWith('~/') || inputPath.startsWith('~\\')) {
    return path.join(os.homedir(), inputPath.slice(2));
  }
  return inputPath;
}

export function resolveGatewayPath(projectRoot: string, inputPath: string): string {
  const expanded = expandHome(inputPath);
  return path.isAbsolute(expanded) ? path.resolve(expanded) : path.resolve(projectRoot, expanded);
}

function readProjectGatewayInput(projectRoot: string): GatewayProjectConfigInput | undefined {
  const yamlPath = path.join(projectRoot, 'testspec', 'config.yaml');
  const ymlPath = path.join(projectRoot, 'testspec', 'config.yml');
  const configPath = fs.existsSync(yamlPath) ? yamlPath : fs.existsSync(ymlPath) ? ymlPath : null;

  if (!configPath) {
    return undefined;
  }

  const raw = parseYaml(fs.readFileSync(configPath, 'utf-8'));
  const parsed = ProjectFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(`Invalid gateway config in ${configPath}: ${parsed.error.message}`);
  }

  return parsed.data.gateway as GatewayProjectConfigInput | undefined;
}

function hasExplicitSharedDir(input: GatewayProjectConfigInput | undefined): boolean {
  return Boolean(
    input &&
      isPlainObject(input) &&
      isPlainObject(input.workspace) &&
      typeof input.workspace.sharedDir === 'string' &&
      input.workspace.sharedDir.trim().length > 0
  );
}

function hasExplicitActiveWorkProject(input: GatewayProjectConfigInput | undefined): boolean {
  if (!input || !isPlainObject(input) || !isPlainObject(input.workProjects)) {
    return false;
  }
  const activeProject = typeof input.activeProject === 'string' && input.activeProject.trim()
    ? input.activeProject.trim()
    : Object.keys(input.workProjects)[0];
  if (!activeProject) {
    return false;
  }
  const project = input.workProjects[activeProject];
  return Boolean(
    isPlainObject(project) &&
      (
        typeof project.rootDir === 'string' &&
        project.rootDir.trim().length > 0 ||
        typeof project.workDir === 'string' &&
        project.workDir.trim().length > 0
      )
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function uniquePaths(paths: string[]): string[] {
  return [...new Set(paths)];
}

function mergeGatewayConfigInput(
  base: GatewayProjectConfigInput | undefined,
  overrides: Partial<GatewayProjectConfigInput>
): GatewayProjectConfigInput {
  if (!base) {
    return overrides;
  }

  const mergeObject = (baseObject: Record<string, unknown>, overrideObject: Record<string, unknown>): Record<string, unknown> => {
    const merged: Record<string, unknown> = { ...baseObject };
    for (const [key, overrideValue] of Object.entries(overrideObject)) {
      const baseValue = merged[key];
      merged[key] =
        isPlainObject(baseValue) && isPlainObject(overrideValue)
          ? mergeObject(baseValue, overrideValue)
          : overrideValue;
    }
    return merged;
  };

  return mergeObject(base as Record<string, unknown>, overrides as Record<string, unknown>) as GatewayProjectConfigInput;
}

export function loadGatewayConfig(
  projectRoot: string,
  overrides: Partial<GatewayProjectConfigInput> = {}
): ResolvedGatewayConfig {
  const rawConfig = readProjectGatewayInput(projectRoot);
  const activeWorkProjectConfigured = hasExplicitActiveWorkProject(rawConfig);
  const sharedDirConfigured = activeWorkProjectConfigured || hasExplicitSharedDir(rawConfig);
  const parsed = GatewayProjectSchema.parse(mergeGatewayConfigInput(rawConfig, overrides));

  if (!parsed.agents[parsed.masterAgent]) {
    const availableAgents = Object.keys(parsed.agents).sort().join(', ') || '(none)';
    throw new Error(
      `Gateway masterAgent "${parsed.masterAgent}" is not defined. Available agents: ${availableAgents}`
    );
  }

  const dataDirInput = parsed.server.dataDir ?? path.join(getGlobalDataDir(), 'gateway');
  const dataDir = resolveGatewayPath(projectRoot, dataDirInput);
  const resolvedWorkProjects = Object.fromEntries(
    Object.entries(parsed.workProjects).map(([name, workProject]) => {
      const projectDirInput = workProject.rootDir ?? workProject.workDir ?? '.';
      const rootDir = resolveGatewayPath(projectRoot, projectDirInput);
      const workDir = rootDir;
      return [name, {
        ...workProject,
        rootDir,
        workDir,
        addDirs: uniquePaths([
          rootDir,
          ...workProject.addDirs.map((dir) => resolveGatewayPath(projectRoot, dir)),
        ]),
      }];
    })
  );
  const configuredActiveProject = resolvedWorkProjects[parsed.activeProject]
    ? parsed.activeProject
    : Object.keys(resolvedWorkProjects)[0];
  const activeWorkProject = configuredActiveProject
    ? { name: configuredActiveProject, ...resolvedWorkProjects[configuredActiveProject] }
    : undefined;
  const cwd = activeWorkProject?.rootDir ?? resolveGatewayPath(projectRoot, parsed.workspace.cwd);
  const sharedDir = activeWorkProject?.rootDir ?? resolveGatewayPath(projectRoot, parsed.workspace.sharedDir);
  const runDir = activeWorkProject
    ? path.join(activeWorkProject.rootDir, 'runs')
    : resolveGatewayPath(projectRoot, parsed.workspace.runDir);
  const addDirs = uniquePaths(
    activeWorkProject?.addDirs ?? parsed.workspace.addDirs.map((dir) => resolveGatewayPath(projectRoot, dir))
  );
  const agentWorkspaces = Object.fromEntries(
    Object.keys(parsed.agents).map((name) => [
      name,
      path.join(sharedDir, 'agents', name),
    ])
  );

  return {
    ...parsed,
    projectRoot: path.resolve(projectRoot),
    workProjects: resolvedWorkProjects,
    activeProject: activeWorkProject?.name ?? parsed.activeProject,
    activeWorkProject,
    agentWorkspaces,
    server: {
      ...parsed.server,
      dataDir,
    },
    workspace: {
      ...parsed.workspace,
      cwd,
      sharedDir,
      runDir,
      addDirs,
      sharedDirConfigured,
    },
  };
}

export function assertGatewaySharedDirConfigured(config: ResolvedGatewayConfig): void {
  if (!config.workspace.sharedDirConfigured) {
    throw new Error(
      'A TestSpec work project directory must be explicitly configured before starting the runtime. ' +
      'Set gateway.workProjects.<project>.rootDir in testspec/config.yaml or create a project space in the client.'
    );
  }
}
