/**
 * Agent Skill Templates
 *
 * Compatibility facade that re-exports split workflow template modules.
 */

export type { SkillTemplate, CommandTemplate } from './types.js';

export { getExploreSkillTemplate, getTpsxExploreCommandTemplate } from './workflows/explore.js';
export { getNewChangeSkillTemplate, getTpsxNewCommandTemplate } from './workflows/new-change.js';
export { getContinueChangeSkillTemplate, getTpsxContinueCommandTemplate } from './workflows/continue-change.js';
export { getApplyChangeSkillTemplate, getTpsxApplyCommandTemplate } from './workflows/apply-change.js';
export { getFfChangeSkillTemplate, getTpsxFfCommandTemplate } from './workflows/ff-change.js';
export { getSyncSpecsSkillTemplate, getTpsxSyncCommandTemplate } from './workflows/sync-specs.js';
export { getArchiveChangeSkillTemplate, getTpsxArchiveCommandTemplate } from './workflows/archive-change.js';
export { getBulkArchiveChangeSkillTemplate, getTpsxBulkArchiveCommandTemplate } from './workflows/bulk-archive-change.js';
export { getVerifyChangeSkillTemplate, getTpsxVerifyCommandTemplate } from './workflows/verify-change.js';
export { getOnboardSkillTemplate, getTpsxOnboardCommandTemplate } from './workflows/onboard.js';
export { getTpsxProposeSkillTemplate, getTpsxProposeCommandTemplate } from './workflows/propose.js';
export { getTpsxArchiveKnowledgeCommandTemplate } from './workflows/archive-knowledge.js';
export { getFeedbackSkillTemplate } from './workflows/feedback.js';
