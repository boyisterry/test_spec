import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';

import {
  type SkillTemplate,
  getApplyChangeSkillTemplate,
  getArchiveChangeSkillTemplate,
  getBulkArchiveChangeSkillTemplate,
  getContinueChangeSkillTemplate,
  getExploreSkillTemplate,
  getFeedbackSkillTemplate,
  getFfChangeSkillTemplate,
  getNewChangeSkillTemplate,
  getOnboardSkillTemplate,
  getTpsxApplyCommandTemplate,
  getTpsxArchiveCommandTemplate,
  getTpsxBulkArchiveCommandTemplate,
  getTpsxContinueCommandTemplate,
  getTpsxExploreCommandTemplate,
  getTpsxFfCommandTemplate,
  getTpsxNewCommandTemplate,
  getTpsxOnboardCommandTemplate,
  getTpsxSyncCommandTemplate,
  getTpsxProposeCommandTemplate,
  getTpsxProposeSkillTemplate,
  getTpsxVerifyCommandTemplate,
  getSyncSpecsSkillTemplate,
  getVerifyChangeSkillTemplate,
} from '../../../src/core/templates/skill-templates.js';
import { generateSkillContent } from '../../../src/core/shared/skill-generation.js';

// Hashes updated 2026-07-03 after switching UI/API execution cases to the
// data-preparation / operation-steps / verification-points structure and
// removing persistent UI/API execution script and code-structure generation
// from the templates.
const EXPECTED_FUNCTION_HASHES: Record<string, string> = {
  getExploreSkillTemplate: 'dff82bb06c6ba9b3bf3843287955e753f5ab8b9db1b0a111b7fd335e5a23e2cc',
  getNewChangeSkillTemplate: 'bcab20cb53ec20742c15f5eb39e31ac0cabf0aa4904f3b4d8c1a08e26b07c0aa',
  getContinueChangeSkillTemplate: '48a0ae071d7517890a0f3b0f98fcd8437f4e91697080f21b7fb8ce46ab649b3e',
  getApplyChangeSkillTemplate: '63997ef0a2fa99cbdc33acfe9d8e4393b4dc142615cc8ab8bc9d93326689514d',
  getFfChangeSkillTemplate: 'b6f272a77d85f13d49916828e68177960585128e80f97c474b25c137d89bcb75',
  getSyncSpecsSkillTemplate: '796438c43aff611b69468fbbb68fd31ea3fb921d31e5088f9e80f2365ea27825',
  getOnboardSkillTemplate: '0518b9e32b95b5ade815fb049c5d2118ba8138c9e6a6adab571cc566e4279807',
  getTpsxExploreCommandTemplate: 'c6ea5a69d8e9125e076b9666ffeab1e4250c54792865caf370bf5f3842701b92',
  getTpsxNewCommandTemplate: '49d59e45a1f291f8612a8ea3f604eef302a31477660703671d46a16ef3d227f4',
  getTpsxContinueCommandTemplate: '08c3fb372f131adc37ff79eff8a2e27e26193f40d62eace7d80de19e70e69cb8',
  getTpsxApplyCommandTemplate: 'a3f7569da82ee42a23d75a2c360a935809214d0e3ca7715803c993d807d4a647',
  getTpsxFfCommandTemplate: 'abf52a7037e64cf02d9f34fdb8397d9e3a8bc27f3c3d9bd83b6c58ea869557f1',
  getArchiveChangeSkillTemplate: 'd333ef044c0e768188018c16d9f1b431b6e02a16a1135dac503da442c0805d4f',
  getBulkArchiveChangeSkillTemplate: '315bfc88ced2d53c0474a2c5756653e8437cd742dcaf35082db3b4098242de9a',
  getTpsxSyncCommandTemplate: 'e05fc66ac4cd31846bbd577b5763a7a046654d86b4eb1139d1c9c0536a236c5c',
  getVerifyChangeSkillTemplate: '3e4c421e3ce2d76dd8860f1ba464927408f13dff51ab63d6db218e578fe4b3d5',
  getTpsxArchiveCommandTemplate: '0439e96c63cf8fc25f9aca5ddd858c0897208a0377bba2ec726c8a3c61ccb9d7',
  getTpsxOnboardCommandTemplate: 'df58e2077004cfea5476fd940cdb047fce78576a93b1ad63cb71c70fdf3ba38a',
  getTpsxBulkArchiveCommandTemplate: '45a9afcc81b6547653f7cb48d60e25cdc8bb51408ca451a21fd957b22f52b60f',
  getTpsxVerifyCommandTemplate: '184ef3726453adc3e679cfe1771528135aa8fe8d9568b15ffdf4af58e068ab82',
  getTpsxProposeSkillTemplate: '27de7e1a117beafa20d2867ffe1a4299b83d93d427faea59dfbc4febf8490634',
  getTpsxProposeCommandTemplate: 'e769a858bc5a2e9b236c45abfadd4e38a276c74e87ae764a2ba7f0fb655d3603',
  getFeedbackSkillTemplate: '2adaac08917dc1e806d0b4fac3c1d7645cde7a8a1abc62fdac19d63f44036d56',
};

const EXPECTED_GENERATED_SKILL_CONTENT_HASHES: Record<string, string> = {
  'testspec-explore': '913aba04b3612a4553a303c51c08d313522e601ef95333fd4654b8791c487b12',
  'testspec-new-change': 'ceeb2565d8b63452f9654c2ed67979b21629c1630484ebc7b0beaaa0a4bbd3f9',
  'testspec-continue-change': '731d045a1d9c8fa858a1d22c72be21454c8a7259e1f22de7c77a7b98af647bc2',
  'testspec-apply-change': '5a898e8b0db0b5a9b7bcee79081af846b54e942b08ee6fb1a8ba5d146ffb380f',
  'testspec-ff-change': '7b8377ab6f70b071c138f4995f8460c50c33149ab7bc1ad66ee09f1634218d52',
  'testspec-sync-specs': '411be2065fae0a3227799ab7adeadf049a6568fd2e3a4e2b82159ccef4396b5e',
  'testspec-archive-change': '2520e3c73e1ad93d40c89895562170a48a6f79929c2d833d17d530c2f3df702a',
  'testspec-bulk-archive-change': 'a8dfc4aa16d9706a9b6d8d2b37d2b6d01babf72289351d211d1c5a9a4dc05381',
  'testspec-verify-change': 'e30b8c7ac3d2511c5ca8b91e171e97444b6dfe6b8ce6f8a040a9ee07cf109a20',
  'testspec-onboard': 'e406eb7485dcc7ea4e2dda5a97109835f70c3e0eb0d004b2b4b06f0d49af2c5b',
  'testspec-propose': 'a33dc0c84b12fcc6397c78770ae958cf8d6af744d6325d30716f7c215166dee0',
};

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }

  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`);

    return `{${entries.join(',')}}`;
  }

  return JSON.stringify(value);
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

describe('skill templates split parity', () => {
  it('preserves all template function payloads exactly', () => {
    const functionFactories: Record<string, () => unknown> = {
      getExploreSkillTemplate,
      getNewChangeSkillTemplate,
      getContinueChangeSkillTemplate,
      getApplyChangeSkillTemplate,
      getFfChangeSkillTemplate,
      getSyncSpecsSkillTemplate,
      getOnboardSkillTemplate,
      getTpsxExploreCommandTemplate,
      getTpsxNewCommandTemplate,
      getTpsxContinueCommandTemplate,
      getTpsxApplyCommandTemplate,
      getTpsxFfCommandTemplate,
      getArchiveChangeSkillTemplate,
      getBulkArchiveChangeSkillTemplate,
      getTpsxSyncCommandTemplate,
      getVerifyChangeSkillTemplate,
      getTpsxArchiveCommandTemplate,
      getTpsxOnboardCommandTemplate,
      getTpsxBulkArchiveCommandTemplate,
      getTpsxVerifyCommandTemplate,
      getTpsxProposeSkillTemplate,
      getTpsxProposeCommandTemplate,
      getFeedbackSkillTemplate,
    };

    const actualHashes = Object.fromEntries(
      Object.entries(functionFactories).map(([name, fn]) => [name, hash(stableStringify(fn()))])
    );

    expect(actualHashes).toEqual(EXPECTED_FUNCTION_HASHES);
  });

  it('preserves generated skill file content exactly', () => {
    // Intentionally excludes getFeedbackSkillTemplate: skillFactories only models templates
    // deployed via generateSkillContent, while feedback is covered in function payload parity.
    const skillFactories: Array<[string, () => SkillTemplate]> = [
      ['testspec-explore', getExploreSkillTemplate],
      ['testspec-new-change', getNewChangeSkillTemplate],
      ['testspec-continue-change', getContinueChangeSkillTemplate],
      ['testspec-apply-change', getApplyChangeSkillTemplate],
      ['testspec-ff-change', getFfChangeSkillTemplate],
      ['testspec-sync-specs', getSyncSpecsSkillTemplate],
      ['testspec-archive-change', getArchiveChangeSkillTemplate],
      ['testspec-bulk-archive-change', getBulkArchiveChangeSkillTemplate],
      ['testspec-verify-change', getVerifyChangeSkillTemplate],
      ['testspec-onboard', getOnboardSkillTemplate],
      ['testspec-propose', getTpsxProposeSkillTemplate],
    ];

    const actualHashes = Object.fromEntries(
      skillFactories.map(([dirName, createTemplate]) => [
        dirName,
        hash(generateSkillContent(createTemplate(), 'PARITY-BASELINE')),
      ])
    );

    expect(actualHashes).toEqual(EXPECTED_GENERATED_SKILL_CONTENT_HASHES);
  });
});
