import type { ProjectConfig } from './project-config.js';

/**
 * Serialize config to YAML string with helpful comments.
 *
 * @param config - Partial config object (schema required, context/rules optional)
 * @returns YAML string ready to write to file
 */
export function serializeConfig(config: Partial<ProjectConfig>): string {
  const lines: string[] = [];

  // Schema (required)
  lines.push(`schema: ${config.schema}`);
  lines.push('');

  // Context section with comments
  lines.push('# Project context (optional)');
  lines.push('# This is shown to AI when creating artifacts.');
  lines.push('# Add your tech stack, conventions, style guides, domain knowledge, etc.');
  lines.push('# Example:');
  lines.push('#   context: |');
  lines.push('#     Tech stack: TypeScript, React, Node.js');
  lines.push('#     We use conventional commits');
  lines.push('#     Domain: e-commerce platform');
  lines.push('');

  // Rules section with comments
  lines.push('# Per-artifact rules (optional)');
  lines.push('# Add custom rules for specific artifacts.');
  lines.push('# Example:');
  lines.push('#   rules:');
  lines.push('#     analysis:');
  lines.push('#       - Generate analysis.md and test_plan.md first');
  lines.push('#       - Always include impacted modules and regression scope');
  lines.push('#       - Mark non-applicable template sections with a reason');
  lines.push('#     function_case:');
  lines.push('#       - Generate Markdown mind-map cases only, never CSV');
  lines.push('#       - Save final cases under function_case/<一级模块>/<二级子模块>.md');
  lines.push('#       - Reserve UI automation markers for later UI case IDs');
  lines.push('#     ui_case:');
  lines.push('#       - Create UI cases in the UI platform/tool');
  lines.push('#       - Write UI case IDs back to function cases');
  lines.push('#     api_case:');
  lines.push('#       - Follow api-test-case-generator execution-case rules');
  lines.push('#       - Save API execution case Markdown under api_case/<一级模块>/<二级子模块>.md');
  lines.push('#     tasks:');
  lines.push('#       - Include API/UI execution, result analysis, debugging, retest, and final checks');

  return lines.join('\n') + '\n';
}
