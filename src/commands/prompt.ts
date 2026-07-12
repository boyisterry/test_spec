import { Command } from 'commander';
import ora from 'ora';

import { loadGatewayConfig } from '../gateway/config/index.js';
import {
  ensureGatewayPromptOverlay,
  resolveGatewayPrompt,
} from '../gateway/documents/index.js';
import { openInEditor } from './editor.js';

interface PromptShowOptions {
  json?: boolean;
}

interface PromptEditOptions {
  json?: boolean;
}

export function registerPromptCommand(program: Command): void {
  const prompt = program
    .command('prompt')
    .description('Inspect and edit TestSpec runtime prompts');

  prompt
    .command('show <prompt-id>')
    .description('Show an effective prompt. Use an agent name, "system", or "append".')
    .option('--json', 'Output document metadata and content as JSON')
    .action((promptId: string, options: PromptShowOptions) => {
      try {
        const config = loadGatewayConfig(process.cwd());
        const document = resolveGatewayPrompt(config, promptId);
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

  prompt
    .command('edit <prompt-id>')
    .description('Edit an agent prompt overlay in $EDITOR')
    .option('--json', 'Print edited prompt metadata as JSON after the editor exits')
    .action(async (promptId: string, options: PromptEditOptions) => {
      try {
        const config = loadGatewayConfig(process.cwd());
        const document = ensureGatewayPromptOverlay(config, promptId);
        if (!document.path) {
          throw new Error(`Prompt overlay path is unavailable for ${promptId}`);
        }
        await openInEditor(document.path);
        const updated = resolveGatewayPrompt(loadGatewayConfig(process.cwd()), promptId);
        if (options.json) {
          console.log(JSON.stringify(updated, null, 2));
        } else {
          console.log(`Edited prompt ${promptId}: ${updated.path}`);
        }
      } catch (error) {
        console.log();
        ora().fail(`Error: ${(error as Error).message}`);
        process.exitCode = 1;
      }
    });
}
