import { z } from 'zod';
import { VALIDATION_MESSAGES } from '../validation/constants.js';

export const ScenarioSchema = z.object({
  rawText: z.string().min(1, VALIDATION_MESSAGES.SCENARIO_EMPTY),
});

/**
 * Matches the requirement keywords SHALL/MUST on word boundaries so substrings
 * like "MARSHALL" or "MUSTER" don't count. Kept in sync with the delta
 * validator's containsShallOrMust check.
 */
export const SHALL_OR_MUST_PATTERN = /\b(SHALL|MUST)\b/;

export const RequirementSchema = z.object({
  text: z.string()
    .min(1, VALIDATION_MESSAGES.REQUIREMENT_EMPTY)
    .refine(
      (text) => SHALL_OR_MUST_PATTERN.test(text),
      VALIDATION_MESSAGES.REQUIREMENT_NO_SHALL
    ),
  scenarios: z.array(ScenarioSchema)
    .min(1, VALIDATION_MESSAGES.REQUIREMENT_NO_SCENARIOS),
});

export type Scenario = z.infer<typeof ScenarioSchema>;
export type Requirement = z.infer<typeof RequirementSchema>;