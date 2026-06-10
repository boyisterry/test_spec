/**
 * Profile System
 *
 * Defines workflow profiles that control which workflows are installed.
 * Profiles determine WHICH workflows; delivery (in global config) determines HOW.
 */

import type { Profile } from './global-config.js';

/**
 * Core workflows included in the 'core' profile.
 * These provide the streamlined experience for new users.
 *
 * `archive-knowledge` is in core because business-knowledge archival is part
 * of the standard close-out flow — once a change is applied/archived, users
 * should be one slash command away from `/tpsx:archive-knowledge` to sink
 * the lessons into `knowledge/`.
 */
export const CORE_WORKFLOWS = ['propose', 'explore', 'apply', 'sync', 'archive', 'archive-knowledge'] as const;

/**
 * All available workflows in the system.
 *
 * Note: `archive-knowledge` is a slash command that wraps the always-on
 * `knowledge-archive` skill — the skill ships regardless of profile; the
 * command makes it explicitly invokable as `/tpsx:archive-knowledge`.
 */
export const ALL_WORKFLOWS = [
  'propose',
  'explore',
  'new',
  'continue',
  'apply',
  'ff',
  'sync',
  'archive',
  'bulk-archive',
  'verify',
  'onboard',
  'archive-knowledge',
] as const;

export type WorkflowId = (typeof ALL_WORKFLOWS)[number];
export type CoreWorkflowId = (typeof CORE_WORKFLOWS)[number];

/**
 * Resolves which workflows should be active for a given profile configuration.
 *
 * - 'core' profile always returns CORE_WORKFLOWS
 * - 'custom' profile returns the provided customWorkflows, or empty array if not provided
 */
export function getProfileWorkflows(
  profile: Profile,
  customWorkflows?: string[]
): readonly string[] {
  if (profile === 'custom') {
    return customWorkflows ?? [];
  }
  return CORE_WORKFLOWS;
}
