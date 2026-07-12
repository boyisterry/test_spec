import { Command } from 'commander';
import ora from 'ora';

import { loadGatewayConfig } from '../gateway/config/index.js';
import {
  ensureGatewaySkillOverlay,
  importGatewaySkill,
  listGatewaySkills,
  resolveGatewaySkill,
  type GatewayOverlayScope,
} from '../gateway/documents/index.js';
import { openInEditor } from './editor.js';

interface SkillShowOptions {
  json?: boolean;
}

interface SkillListOptions {
  json?: boolean;
}

interface SkillImportOptions {
  id?: string;
  json?: boolean;
}

interface SkillEditOptions {
  scope?: GatewayOverlayScope;
  json?: boolean;
}

function parseScope(scope: string | undefined): GatewayOverlayScope {
  if (scope === undefined || scope === 'project') {
    return 'project';
  }
  if (scope === 'global') {
    return 'global';
  }
  throw new Error(`Invalid skill scope: ${scope}`);
}

export function registerSkillsCommand(program: Command): void {
  const skills = program
    .command('skills')
    .description('Inspect and edit TestSpec runtime skill overlays');

  skills
    .command('list')
    .description('List effective runtime skills')
    .option('--json', 'Output skill metadata as JSON')
    .action((options: SkillListOptions) => {
      try {
        const config = loadGatewayConfig(process.cwd());
        const rows = listGatewaySkills(config);
        if (options.json) {
          console.log(JSON.stringify(rows, null, 2));
        } else {
          for (const row of rows) {
            console.log(`${row.id} (${row.source})`);
            console.log(`  ${row.path}`);
          }
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  skills
    .command('import <path>')
    .description('Import a skill file or directory into the project overlay')
    .option('--id <skill-id>', 'Override imported skill id')
    .option('--json', 'Output imported document metadata as JSON')
    .action((sourcePath: string, options: SkillImportOptions) => {
      try {
        const config = loadGatewayConfig(process.cwd());
        const document = importGatewaySkill(config, sourcePath, options.id);
        if (options.json) {
          console.log(JSON.stringify(document, null, 2));
        } else {
          console.log(`Imported skill ${document.id}: ${document.path}`);
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  skills
    .command('show <skill-id>')
    .description('Show the effective skill document')
    .option('--json', 'Output document metadata and content as JSON')
    .action((skillId: string, options: SkillShowOptions) => {
      try {
        const config = loadGatewayConfig(process.cwd());
        const document = resolveGatewaySkill(config, skillId);
        if (options.json) {
          console.log(JSON.stringify(document, null, 2));
        } else {
          console.log(document.content);
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });

  skills
    .command('edit <skill-id>')
    .description('Edit a project or global skill overlay in $EDITOR')
    .option('--scope <scope>', 'Overlay scope: project or global', 'project')
    .option('--json', 'Print edited overlay metadata as JSON after the editor exits')
    .action(async (skillId: string, options: SkillEditOptions) => {
      try {
        const config = loadGatewayConfig(process.cwd());
        const document = ensureGatewaySkillOverlay(config, skillId, parseScope(options.scope));
        if (!document.path) {
          throw new Error(`Skill overlay path is unavailable for ${skillId}`);
        }
        await openInEditor(document.path);
        const updated = ensureGatewaySkillOverlay(config, skillId, parseScope(options.scope));
        if (options.json) {
          console.log(JSON.stringify(updated, null, 2));
        } else {
          console.log(`Edited skill ${skillId}: ${updated.path}`);
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });
}
