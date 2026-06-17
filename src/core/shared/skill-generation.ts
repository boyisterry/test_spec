/**
 * Skill Generation Utilities
 *
 * Shared utilities for generating skill and command files.
 */

import path from 'path';
import * as fs from 'fs';
import { fileURLToPath } from 'node:url';
import {
  getExploreSkillTemplate,
  getNewChangeSkillTemplate,
  getContinueChangeSkillTemplate,
  getApplyChangeSkillTemplate,
  getFfChangeSkillTemplate,
  getSyncSpecsSkillTemplate,
  getArchiveChangeSkillTemplate,
  getBulkArchiveChangeSkillTemplate,
  getVerifyChangeSkillTemplate,
  getOnboardSkillTemplate,
  getTpsxProposeSkillTemplate,
  getTpsxExploreCommandTemplate,
  getTpsxNewCommandTemplate,
  getTpsxContinueCommandTemplate,
  getTpsxApplyCommandTemplate,
  getTpsxFfCommandTemplate,
  getTpsxSyncCommandTemplate,
  getTpsxArchiveCommandTemplate,
  getTpsxBulkArchiveCommandTemplate,
  getTpsxVerifyCommandTemplate,
  getTpsxOnboardCommandTemplate,
  getTpsxProposeCommandTemplate,
  getTpsxArchiveKnowledgeCommandTemplate,
  type SkillTemplate,
} from '../templates/skill-templates.js';
import type { CommandContent } from '../command-generation/index.js';

const UI_PLAYWRIGHT_TEST_FALLBACK_TEMPLATE = {
  name: 'ui-playwright-test',
  description: '基于四阶段流水线（Preflight → Explore → Solidify → Regression）生成可独立执行的 pytest-playwright UI 自动化测试脚本。支持 Web 与移动 Web（device emulation）、Allure 报告、FC↔UC 双向追溯。当用户提到"UI测试""playwright""UI自动化""POM""e2e"时触发。',
  license: 'MIT',
  compatibility: 'Requires testspec CLI.',
  metadata: {
    author: 'testspec',
    version: '1.0',
  },
} satisfies Omit<SkillTemplate, 'instructions'>;

const PACKAGED_SKILL_FALLBACKS: Record<string, Omit<SkillTemplate, 'instructions'>> = {
  // Some historical 0.1.x packages shipped this large skill body without the
  // YAML header, which made `testspec update` fail before it could repair the
  // installed tool skills.
  'ui-playwright-test': UI_PLAYWRIGHT_TEST_FALLBACK_TEMPLATE,
};

/**
 * Skill template with directory name and workflow ID mapping.
 */
export interface SkillTemplateEntry {
  template: SkillTemplate;
  dirName: string;
  workflowId: string;
}

/**
 * Command template with ID mapping.
 */
export interface CommandTemplateEntry {
  template: ReturnType<typeof getTpsxExploreCommandTemplate>;
  id: string;
}

/**
 * Load a packaged skill SKILL.md file and parse it into a SkillTemplate.
 * The SKILL.md must contain a YAML frontmatter block with `name` and `description`.
 * The body after the frontmatter becomes the template's `instructions`.
 *
 * Used to keep large UI specialty skill content in standalone files
 * instead of inlining into this TS file.
 */
export function parsePackagedSkillTemplate(dirName: string, raw: string): SkillTemplate {
  const normalized = raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
  const fmMatch = normalized.match(/^---[ \t]*\n([\s\S]*?)\n---[ \t]*\n?([\s\S]*)$/);
  if (!fmMatch) {
    const fallback = PACKAGED_SKILL_FALLBACKS[dirName];
    const instructions = normalized.trim();
    if (fallback && instructions) {
      return {
        ...fallback,
        instructions,
      };
    }
    throw new Error(`Packaged skill ${dirName}/SKILL.md missing frontmatter`);
  }
  const frontmatter = fmMatch[1];
  const instructions = fmMatch[2].trim();
  const nameMatch = frontmatter.match(/^name:\s*(.+)$/m);
  const descMatch = frontmatter.match(/^description:\s*([\s\S]+?)(?=\n[a-zA-Z_-]+:|\n*$)/m);
  if (!nameMatch || !descMatch) {
    throw new Error(`Packaged skill ${dirName}/SKILL.md missing name or description`);
  }
  // Parse optional fields with defaults matching existing behavior
  const licenseMatch = frontmatter.match(/^license:\s*(.+)$/m);
  const compatMatch = frontmatter.match(/^compatibility:\s*(.+)$/m);
  const authorMatch = frontmatter.match(/^\s+author:\s*(.+)$/m);
  const versionMatch = frontmatter.match(/^\s+version:\s*["']?(.+?)["']?\s*$/m);
  return {
    name: nameMatch[1].trim(),
    description: descMatch[1].trim().replace(/\s+/g, ' '),
    instructions,
    license: licenseMatch ? licenseMatch[1].trim() : 'MIT',
    compatibility: compatMatch ? compatMatch[1].trim() : 'Requires testspec CLI.',
    metadata: {
      author: authorMatch ? authorMatch[1].trim() : 'testspec',
      version: versionMatch ? versionMatch[1].trim() : '1.0',
    },
  };
}

function loadPackagedSkillTemplate(dirName: string): SkillTemplate {
  const currentFile = fileURLToPath(import.meta.url);
  // dist/core/shared/skill-generation.js → package root is 3 levels up
  const skillPath = path.join(
    path.dirname(currentFile),
    '..',
    '..',
    '..',
    'skills',
    dirName,
    'SKILL.md'
  );
  const raw = fs.readFileSync(skillPath, 'utf-8');
  return parsePackagedSkillTemplate(dirName, raw);
}

function getUiBoundaryValidationSkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('ui-boundary-validation');
}

function getUiConcurrencyTestSkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('ui-concurrency-test');
}

function getUiExceptionHandlingSkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('ui-exception-handling');
}

function getUiPermissionValidationSkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('ui-permission-validation');
}

function getUiCompatibilityTestSkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('ui-compatibility-test');
}

function getApiTestCaseGeneratorSkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('api-test-case-generator');
}

function getApiBasicValidationSkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('api-basic-validation');
}

function getApiCompatibilitySkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('api-compatibility');
}

function getApiIdempotencySkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('api-idempotency');
}

function getUiValidationStrategySkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('ui-validation-strategy');
}

function getApiReportSkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('api-report');
}

function getKnowledgeArchiveSkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('knowledge-archive');
}

function getFunctionTestCaseGeneratorSkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('gen-req-test-cases');
}

function getCaseFormatMigrationSkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('case-format-migration');
}

function getUiPlaywrightTestSkillTemplate(): SkillTemplate {
  return loadPackagedSkillTemplate('ui-playwright-test');
}

/**
 * Gets skill templates with their directory names, optionally filtered by workflow IDs.
 *
 * @param workflowFilter - If provided, only return templates whose workflowId is in this array
 */
export function getSkillTemplates(workflowFilter?: readonly string[]): SkillTemplateEntry[] {
  const all: SkillTemplateEntry[] = [
    { template: getExploreSkillTemplate(), dirName: 'testspec-explore', workflowId: 'explore' },
    { template: getNewChangeSkillTemplate(), dirName: 'testspec-new-change', workflowId: 'new' },
    { template: getContinueChangeSkillTemplate(), dirName: 'testspec-continue-change', workflowId: 'continue' },
    { template: getApplyChangeSkillTemplate(), dirName: 'testspec-apply-change', workflowId: 'apply' },
    { template: getFfChangeSkillTemplate(), dirName: 'testspec-ff-change', workflowId: 'ff' },
    { template: getSyncSpecsSkillTemplate(), dirName: 'testspec-sync-specs', workflowId: 'sync' },
    { template: getArchiveChangeSkillTemplate(), dirName: 'testspec-archive-change', workflowId: 'archive' },
    { template: getBulkArchiveChangeSkillTemplate(), dirName: 'testspec-bulk-archive-change', workflowId: 'bulk-archive' },
    { template: getVerifyChangeSkillTemplate(), dirName: 'testspec-verify-change', workflowId: 'verify' },
    { template: getOnboardSkillTemplate(), dirName: 'testspec-onboard', workflowId: 'onboard' },
    { template: getTpsxProposeSkillTemplate(), dirName: 'testspec-propose', workflowId: 'propose' },
  ];

  if (!workflowFilter) return all;

  const filterSet = new Set(workflowFilter);
  return all.filter(entry => filterSet.has(entry.workflowId));
}

/**
 * Canonical directory names for the always-on helper skills.
 *
 * This is the single source of truth consumed by `init`, `update`, and the
 * profile-sync-drift detector so they all agree on which skill folders must
 * exist / be cleaned up. It MUST stay in sync with
 * {@link getAlwaysOnSkillTemplates}; a guard test asserts the two match.
 */
export const ALWAYS_ON_SKILL_DIR_NAMES = [
  'gen-req-test-cases',
  'ui-playwright-test',
  'ui-validation-strategy',
  'ui-boundary-validation',
  'ui-concurrency-test',
  'ui-exception-handling',
  'ui-permission-validation',
  'ui-compatibility-test',
  'api-test-case-generator',
  'api-basic-validation',
  'api-compatibility',
  'api-idempotency',
  'api-report',
  'knowledge-archive',
  'case-format-migration',
] as const;

/**
 * Gets skills that should be installed whenever skill delivery is enabled.
 */
export function getAlwaysOnSkillTemplates(): SkillTemplateEntry[] {
  return [
    {
      template: getFunctionTestCaseGeneratorSkillTemplate(),
      dirName: 'gen-req-test-cases',
      workflowId: 'gen-req-test-cases',
    },
    {
      template: getUiPlaywrightTestSkillTemplate(),
      dirName: 'ui-playwright-test',
      workflowId: 'ui-playwright-test',
    },
    {
      template: getUiValidationStrategySkillTemplate(),
      dirName: 'ui-validation-strategy',
      workflowId: 'ui-validation-strategy',
    },
    {
      template: getUiBoundaryValidationSkillTemplate(),
      dirName: 'ui-boundary-validation',
      workflowId: 'ui-boundary-validation',
    },
    {
      template: getUiConcurrencyTestSkillTemplate(),
      dirName: 'ui-concurrency-test',
      workflowId: 'ui-concurrency-test',
    },
    {
      template: getUiExceptionHandlingSkillTemplate(),
      dirName: 'ui-exception-handling',
      workflowId: 'ui-exception-handling',
    },
    {
      template: getUiPermissionValidationSkillTemplate(),
      dirName: 'ui-permission-validation',
      workflowId: 'ui-permission-validation',
    },
    {
      template: getUiCompatibilityTestSkillTemplate(),
      dirName: 'ui-compatibility-test',
      workflowId: 'ui-compatibility-test',
    },
    {
      template: getApiTestCaseGeneratorSkillTemplate(),
      dirName: 'api-test-case-generator',
      workflowId: 'api-test-case-generator',
    },
    {
      template: getApiBasicValidationSkillTemplate(),
      dirName: 'api-basic-validation',
      workflowId: 'api-basic-validation',
    },
    {
      template: getApiCompatibilitySkillTemplate(),
      dirName: 'api-compatibility',
      workflowId: 'api-compatibility',
    },
    {
      template: getApiIdempotencySkillTemplate(),
      dirName: 'api-idempotency',
      workflowId: 'api-idempotency',
    },
    {
      template: getApiReportSkillTemplate(),
      dirName: 'api-report',
      workflowId: 'api-report',
    },
    {
      template: getKnowledgeArchiveSkillTemplate(),
      dirName: 'knowledge-archive',
      workflowId: 'knowledge-archive',
    },
    {
      template: getCaseFormatMigrationSkillTemplate(),
      dirName: 'case-format-migration',
      workflowId: 'case-format-migration',
    },
  ];
}

/**
 * Gets skill templates for installation, including always-on helper skills.
 */
export function getInstallSkillTemplates(workflowFilter?: readonly string[]): SkillTemplateEntry[] {
  return [...getAlwaysOnSkillTemplates(), ...getSkillTemplates(workflowFilter)];
}

/**
 * Gets command templates with their IDs, optionally filtered by workflow IDs.
 *
 * @param workflowFilter - If provided, only return templates whose id is in this array
 */
export function getCommandTemplates(workflowFilter?: readonly string[]): CommandTemplateEntry[] {
  const all: CommandTemplateEntry[] = [
    { template: getTpsxExploreCommandTemplate(), id: 'explore' },
    { template: getTpsxNewCommandTemplate(), id: 'new' },
    { template: getTpsxContinueCommandTemplate(), id: 'continue' },
    { template: getTpsxApplyCommandTemplate(), id: 'apply' },
    { template: getTpsxFfCommandTemplate(), id: 'ff' },
    { template: getTpsxSyncCommandTemplate(), id: 'sync' },
    { template: getTpsxArchiveCommandTemplate(), id: 'archive' },
    { template: getTpsxBulkArchiveCommandTemplate(), id: 'bulk-archive' },
    { template: getTpsxVerifyCommandTemplate(), id: 'verify' },
    { template: getTpsxOnboardCommandTemplate(), id: 'onboard' },
    { template: getTpsxProposeCommandTemplate(), id: 'propose' },
    { template: getTpsxArchiveKnowledgeCommandTemplate(), id: 'archive-knowledge' },
  ];

  if (!workflowFilter) return all;

  const filterSet = new Set(workflowFilter);
  return all.filter(entry => filterSet.has(entry.id));
}

/**
 * Converts command templates to CommandContent array, optionally filtered by workflow IDs.
 *
 * @param workflowFilter - If provided, only return contents whose id is in this array
 */
export function getCommandContents(workflowFilter?: readonly string[]): CommandContent[] {
  const commandTemplates = getCommandTemplates(workflowFilter);
  return commandTemplates.map(({ template, id }) => ({
    id,
    name: template.name,
    description: template.description,
    category: template.category,
    tags: template.tags,
    body: template.content,
  }));
}

/**
 * Generates skill file content with YAML frontmatter.
 *
 * @param template - The skill template
 * @param generatedByVersion - The TestSpec version to embed in the file
 * @param transformInstructions - Optional callback to transform the instructions content
 */
export function generateSkillContent(
  template: SkillTemplate,
  generatedByVersion: string,
  transformInstructions?: (instructions: string) => string
): string {
  const instructions = transformInstructions
    ? transformInstructions(template.instructions)
    : template.instructions;

  return `---
name: ${template.name}
description: ${template.description}
license: ${template.license || 'MIT'}
compatibility: ${template.compatibility || 'Requires testspec CLI.'}
metadata:
  author: ${template.metadata?.author || 'testspec'}
  version: "${template.metadata?.version || '1.0'}"
  generatedBy: "${generatedByVersion}"
---

${instructions}
`;
}

/**
 * Extra asset files (non-SKILL.md) to copy into the generated skill directory,
 * keyed by skill dirName.
 */
export const SKILL_ASSET_FILES: Record<string, string[]> = {
  'ui-playwright-test': [
    'assets/conftest.py',
    'assets/pytest.ini',
    'assets/requirements.txt',
    'docs/playwright_locator_cheatsheet.md',
    'lib/__init__.py',
    'lib/case_parser.py',
    'lib/codegen.py',
    'lib/env_check.py',
    'lib/explorer.py',
    'lib/regression.py',
    'templates/README.md.tpl',
    'templates/conftest.py.tpl',
    'templates/pytest.ini.tpl',
    'templates/cases/__init__.py.tpl',
    'templates/cases/test_case.py.tpl',
    'templates/pages/__init__.py.tpl',
    'templates/pages/base_page.py.tpl',
    'templates/pages/page.py.tpl',
  ],
};

/**
 * Resolves the package's bundled `skills/<dirName>/` source directory.
 * Built file lives at dist/core/shared/skill-generation.js, so the package
 * root is three levels up.
 */
export function getPackageSkillAssetDir(dirName: string): string {
  const currentFile = fileURLToPath(import.meta.url);
  return path.join(path.dirname(currentFile), '..', '..', '..', 'skills', dirName);
}

/**
 * Copies bundled asset files for a skill directory into the destination skill dir.
 * No-ops if the skill has no registered assets or the source file is missing.
 */
export async function copySkillAssets(dirName: string, destSkillDir: string): Promise<void> {
  const assetFiles = SKILL_ASSET_FILES[dirName];
  if (!assetFiles || assetFiles.length === 0) return;

  const srcDir = getPackageSkillAssetDir(dirName);
  for (const fileName of assetFiles) {
    const srcPath = path.join(srcDir, fileName);
    const destPath = path.join(destSkillDir, fileName);
    if (fs.existsSync(srcPath)) {
      await fs.promises.mkdir(path.dirname(destPath), { recursive: true });
      await fs.promises.copyFile(srcPath, destPath);
    }
  }
}
