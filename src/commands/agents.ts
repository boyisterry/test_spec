import * as fs from 'node:fs';
import * as path from 'node:path';
import { Command } from 'commander';
import ora from 'ora';

import { getAgentViews } from '../client/core/config-model.js';
import { loadGatewayConfig, resolveGatewayPath, type GatewayAgentArgs, type ResolvedGatewayConfig } from '../gateway/config/index.js';
import {
  importGatewaySkill,
  addGatewayAgentFromTemplate,
  listGatewayAgentTemplates,
  removeGatewayAgent,
  setGatewayMasterAgent,
  updateGatewayAgent,
} from '../gateway/documents/index.js';

interface AgentsListOptions {
  json?: boolean;
}

interface AgentsShowOptions {
  json?: boolean;
}

interface AgentsEditOptions {
  description?: string;
  prompt?: string;
  promptFile?: string;
  skill?: string[];
  skills?: string;
  importSkill?: string[];
  model?: string;
  permissionMode?: GatewayAgentArgs['permissionMode'];
  effort?: GatewayAgentArgs['effort'];
  extraArg?: string[];
  master?: boolean;
  json?: boolean;
}

interface AgentsRemoveOptions {
  yes?: boolean;
  json?: boolean;
}

interface AgentsUseTemplateOptions {
  name?: string;
  master?: boolean;
  json?: boolean;
}

function defaultPrompt(agentName: string): string {
  return `You are the ${agentName} agent. Describe your specialized TestSpec runtime responsibilities here.\n`;
}

function defaultDescription(agentName: string): string {
  return `${agentName} TestSpec runtime agent.`;
}

function promptOverlayPath(projectRoot: string, agentName: string): string {
  return path.join(projectRoot, 'testspec', 'agents', `${agentName}.md`);
}

function relativeProjectPath(projectRoot: string, filePath: string): string {
  return path.relative(projectRoot, filePath).split(path.sep).join('/');
}

function collectOption(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

function parseSkillIds(options: AgentsEditOptions): string[] | undefined {
  const values = [
    ...(options.skill ?? []),
    ...(options.skills ? options.skills.split(',') : []),
  ]
    .map((value) => value.trim())
    .filter(Boolean);
  return values.length > 0 ? [...new Set(values)] : undefined;
}

function parseAgentArgs(options: AgentsEditOptions): GatewayAgentArgs | undefined {
  const args: GatewayAgentArgs = {};
  if (options.model?.trim()) {
    args.model = options.model.trim();
  }
  if (options.permissionMode) {
    args.permissionMode = options.permissionMode;
  }
  if (options.effort) {
    args.effort = options.effort;
  }
  const extraArgs = (options.extraArg ?? []).map((value) => value.trim()).filter(Boolean);
  if (extraArgs.length > 0) {
    args.extraArgs = extraArgs;
  }
  return Object.keys(args).length > 0 ? args : undefined;
}

function formatAgentArgs(args: GatewayAgentArgs | undefined): string {
  if (!args || Object.keys(args).length === 0) {
    return '(global defaults)';
  }
  return [
    args.model ? `model=${args.model}` : '',
    args.permissionMode ? `permissionMode=${args.permissionMode}` : '',
    args.effort ? `effort=${args.effort}` : '',
    args.extraArgs && args.extraArgs.length > 0 ? `extraArgs=${args.extraArgs.join(' ')}` : '',
  ].filter(Boolean).join(', ') || '(global defaults)';
}

function resolvePromptValue(
  config: ResolvedGatewayConfig,
  agentName: string,
  options: AgentsEditOptions,
  existingPrompt?: string
): string {
  if (options.promptFile) {
    const promptPath = resolveGatewayPath(config.projectRoot, options.promptFile);
    if (!fs.existsSync(promptPath) || !fs.statSync(promptPath).isFile()) {
      throw new Error(`Prompt file not found: ${options.promptFile}`);
    }
    return path.isAbsolute(options.promptFile)
      ? promptPath
      : options.promptFile.split(path.sep).join('/');
  }

  if (options.prompt !== undefined) {
    const overlayPath = promptOverlayPath(config.projectRoot, agentName);
    fs.mkdirSync(path.dirname(overlayPath), { recursive: true });
    fs.writeFileSync(overlayPath, options.prompt, 'utf-8');
    return relativeProjectPath(config.projectRoot, overlayPath);
  }

  if (existingPrompt) {
    return existingPrompt;
  }

  const overlayPath = promptOverlayPath(config.projectRoot, agentName);
  fs.mkdirSync(path.dirname(overlayPath), { recursive: true });
  fs.writeFileSync(overlayPath, defaultPrompt(agentName), 'utf-8');
  return relativeProjectPath(config.projectRoot, overlayPath);
}

function printAgents(config: ResolvedGatewayConfig): void {
  const rows = getAgentViews(config);
  if (rows.length === 0) {
    console.log('No agents configured.');
    return;
  }
  for (const row of rows) {
    console.log(`${row.master ? '* ' : '  '}${row.name}`);
    console.log(`    Description: ${row.description}`);
    console.log(`    Prompt: ${row.prompt}`);
    console.log(`    Generated workspace: ${row.resolvedCwd ?? ''}`);
    console.log(`    Args: ${formatAgentArgs(row.args)}`);
    console.log(`    Skills: ${row.skills.length > 0 ? row.skills.join(', ') : '(shared)'}`);
  }
}

function printConfigResult(config: ResolvedGatewayConfig, json?: boolean): void {
  if (json) {
    console.log(JSON.stringify({
      masterAgent: config.masterAgent,
      agents: getAgentViews(config),
    }, null, 2));
  } else {
    printAgents(config);
  }
}

export function registerAgentsCommand(program: Command): void {
  const agents = program
    .command('agents')
    .description('Configure TestSpec runtime agents');

  agents
    .command('list')
    .description('List configured runtime agents')
    .option('--json', 'Output agents as JSON')
    .action((options: AgentsListOptions) => {
      try {
        printConfigResult(loadGatewayConfig(process.cwd()), options.json);
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  agents
    .command('templates')
    .description('List base runtime agent templates that can be added to the active team')
    .option('--json', 'Output templates as JSON')
    .action((options: AgentsListOptions) => {
      try {
        const config = loadGatewayConfig(process.cwd());
        const templates = listGatewayAgentTemplates(config);
        if (options.json) {
          console.log(JSON.stringify(templates, null, 2));
          return;
        }
        if (templates.length === 0) {
          console.log('No agent templates configured.');
          return;
        }
        for (const template of templates) {
          console.log(`${template.configured ? '* ' : '  '}${template.name}`);
          console.log(`    Description: ${template.description}`);
          console.log(`    Prompt: ${template.prompt}`);
          console.log(`    Args: ${formatAgentArgs(template.args)}`);
          console.log(`    Skills: ${template.skills.length > 0 ? template.skills.join(', ') : '(none)'}`);
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  agents
    .command('use <template>')
    .description('Add a base agent template to the active team')
    .option('--name <agent-name>', 'Configured team agent name; defaults to template name')
    .option('--master', 'Make this agent the master agent')
    .option('--json', 'Output updated agent config as JSON')
    .action((templateName: string, options: AgentsUseTemplateOptions) => {
      try {
        const updated = addGatewayAgentFromTemplate(loadGatewayConfig(process.cwd()), templateName, {
          agentName: options.name,
          makeMaster: options.master,
        });
        printConfigResult(updated, options.json);
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  agents
    .command('show <agent>')
    .description('Show a configured runtime agent')
    .option('--json', 'Output agent as JSON')
    .action((agentName: string, options: AgentsShowOptions) => {
      try {
        const config = loadGatewayConfig(process.cwd());
        const agent = config.agents[agentName];
        if (!agent) {
          throw new Error(`Gateway agent is not configured: ${agentName}`);
        }
        const result = {
          name: agentName,
          description: agent.description,
          prompt: agent.prompt,
          args: agent.args,
          master: agentName === config.masterAgent,
        };
        if (options.json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          console.log(`${result.master ? '* ' : ''}${result.name}`);
          console.log(`Description: ${result.description}`);
          console.log(`Prompt: ${result.prompt}`);
          console.log(`Args: ${formatAgentArgs(result.args)}`);
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  const configureAgent = (agentName: string, options: AgentsEditOptions): void => {
    const config = loadGatewayConfig(process.cwd());
    const existing = config.agents[agentName];
    const importedSkillIds = (options.importSkill ?? []).map((sourcePath) => (
      importGatewaySkill(config, sourcePath).id
    ));
    const explicitSkills = parseSkillIds(options);
    const skills = explicitSkills || importedSkillIds.length > 0
      ? [...new Set([...(explicitSkills ?? existing?.skills ?? []), ...importedSkillIds])]
      : undefined;
    const prompt = resolvePromptValue(config, agentName, options, existing?.prompt);
    const updated = updateGatewayAgent(config, agentName, {
      description: options.description ?? existing?.description ?? defaultDescription(agentName),
      prompt,
      skills,
      args: parseAgentArgs(options),
      makeMaster: options.master,
    });
    printConfigResult(updated, options.json);
  };

  agents
    .command('add <agent>')
    .description('Add or replace a runtime agent')
    .requiredOption('--description <text>', 'Agent description')
    .option('--prompt <text>', 'Prompt text to write to testspec/agents/<agent>.md')
    .option('--prompt-file <path>', 'Existing prompt file path to reference')
    .option('--skill <skill-id>', 'Assign a skill id to this agent (repeatable)', collectOption, [])
    .option('--skills <ids>', 'Comma-separated skill ids to assign to this agent')
    .option('--import-skill <path>', 'Import a skill file/directory and assign it to this agent (repeatable)', collectOption, [])
    .option('--model <name>', 'Claude model override for this agent')
    .option('--permission-mode <mode>', 'Claude permission mode override for this agent')
    .option('--effort <level>', 'Claude effort override for this agent')
    .option('--extra-arg <arg>', 'Extra Claude CLI argument for this agent (repeatable)', collectOption, [])
    .option('--master', 'Make this agent the master agent')
    .option('--json', 'Output updated agent config as JSON')
    .action((agentName: string, options: AgentsEditOptions) => {
      try {
        configureAgent(agentName, options);
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  agents
    .command('set <agent>')
    .description('Update a runtime agent')
    .option('--description <text>', 'Agent description')
    .option('--prompt <text>', 'Prompt text to write to testspec/agents/<agent>.md')
    .option('--prompt-file <path>', 'Existing prompt file path to reference')
    .option('--skill <skill-id>', 'Assign a skill id to this agent (repeatable)', collectOption, [])
    .option('--skills <ids>', 'Comma-separated skill ids to assign to this agent')
    .option('--import-skill <path>', 'Import a skill file/directory and assign it to this agent (repeatable)', collectOption, [])
    .option('--model <name>', 'Claude model override for this agent')
    .option('--permission-mode <mode>', 'Claude permission mode override for this agent')
    .option('--effort <level>', 'Claude effort override for this agent')
    .option('--extra-arg <arg>', 'Extra Claude CLI argument for this agent (repeatable)', collectOption, [])
    .option('--master', 'Make this agent the master agent')
    .option('--json', 'Output updated agent config as JSON')
    .action((agentName: string, options: AgentsEditOptions) => {
      try {
        configureAgent(agentName, options);
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  agents
    .command('master <agent>')
    .description('Set the master runtime agent')
    .option('--json', 'Output updated agent config as JSON')
    .action((agentName: string, options: AgentsListOptions) => {
      try {
        const updated = setGatewayMasterAgent(loadGatewayConfig(process.cwd()), agentName);
        printConfigResult(updated, options.json);
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  agents
    .command('remove <agent>')
    .description('Remove a non-master runtime agent')
    .option('-y, --yes', 'Confirm removal')
    .option('--json', 'Output updated agent config as JSON')
    .action((agentName: string, options: AgentsRemoveOptions) => {
      try {
        if (!options.yes) {
          throw new Error('Refusing to remove without --yes');
        }
        const updated = removeGatewayAgent(loadGatewayConfig(process.cwd()), agentName);
        printConfigResult(updated, options.json);
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });
}
