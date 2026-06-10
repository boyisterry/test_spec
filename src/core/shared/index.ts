/**
 * Shared Utilities
 *
 * Common code shared between init and update commands.
 */

export {
  SKILL_NAMES,
  type SkillName,
  COMMAND_IDS,
  type CommandId,
  type ToolSkillStatus,
  type ToolVersionStatus,
  getToolsWithSkillsDir,
  getToolSkillStatus,
  getToolStates,
  extractGeneratedByVersion,
  getToolVersionStatus,
  getConfiguredTools,
  getAllToolVersionStatus,
} from './tool-detection.js';

export {
  type SkillTemplateEntry,
  type CommandTemplateEntry,
  getSkillTemplates,
  getAlwaysOnSkillTemplates,
  ALWAYS_ON_SKILL_DIR_NAMES,
  getInstallSkillTemplates,
  getCommandTemplates,
  getCommandContents,
  generateSkillContent,
  copySkillAssets,
} from './skill-generation.js';

export {
  type KnowledgeSkeletonResult,
  ensureKnowledgeSkeleton,
} from './knowledge-skeleton.js';
