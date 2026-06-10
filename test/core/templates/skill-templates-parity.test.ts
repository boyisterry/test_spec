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

// Hashes updated 2026-06-10 after switching final case outputs to the
// module-folder/submodule-md layout and removing the old requirement layer
// from workflow, command, and generated skill templates.
const EXPECTED_FUNCTION_HASHES: Record<string, string> = {
  getExploreSkillTemplate: '35795cc049fbe4854135b3661e48859d53f1fd0c8b585614c0c73fbe2185c8b0',
  getNewChangeSkillTemplate: 'bcab20cb53ec20742c15f5eb39e31ac0cabf0aa4904f3b4d8c1a08e26b07c0aa',
  getContinueChangeSkillTemplate: 'b05d83e2d221558dcfda894e5e032f28ca31e8ea88eb578ab49a6aa908350ff3',
  getApplyChangeSkillTemplate: '98fe5df7b744dc9f9bb982f47d42e9f2b2c13841a166ccbccef6ef4b446d6d1f',
  getFfChangeSkillTemplate: 'b6f272a77d85f13d49916828e68177960585128e80f97c474b25c137d89bcb75',
  getSyncSpecsSkillTemplate: 'b9317d525f1f191a0a412ddebd51bbca880ad12d4b106a58ec3fd58996ab5673',
  getOnboardSkillTemplate: '6f5caf605ee7fd3f218c817180ae4366f632df582345ee660b7f9909007d4ab0',
  getTpsxExploreCommandTemplate: '3bf6193761a0d8c954d17a0afeca8d47e2abdec032abae9a2645109bbda58d8f',
  getTpsxNewCommandTemplate: '49d59e45a1f291f8612a8ea3f604eef302a31477660703671d46a16ef3d227f4',
  getTpsxContinueCommandTemplate: '7aed99580305a6599bc45266ed161e1512b8f093156ab14b8e56433790b8e787',
  getTpsxApplyCommandTemplate: 'b4ccd340ed76f58624bc8bee2065389a754703e50a39fd314a2720e945242224',
  getTpsxFfCommandTemplate: 'abf52a7037e64cf02d9f34fdb8397d9e3a8bc27f3c3d9bd83b6c58ea869557f1',
  getArchiveChangeSkillTemplate: 'b1ac6f9bc40f849ff94b29d3236b161170b5344f7eec2c1026c3266077506813',
  getBulkArchiveChangeSkillTemplate: '315bfc88ced2d53c0474a2c5756653e8437cd742dcaf35082db3b4098242de9a',
  getTpsxSyncCommandTemplate: '87dcc3db0c2e0205469ab8c9c73e7d0c64edd15c0df69b9a93a6869cb74fd51e',
  getVerifyChangeSkillTemplate: 'eeb8244c3a779e5acbd41c035ed235f67e9f8cfed1769005cbec840d010f173c',
  getTpsxArchiveCommandTemplate: '090ac17cd8d9b5286fe0f2c8ffd7f75ca56aca1b667080a5e3f83d41f5502d7f',
  getTpsxOnboardCommandTemplate: 'd8a07e0021d48af8b5eb71cd582389ff94f798762caccdadca2b717f26a2f87c',
  getTpsxBulkArchiveCommandTemplate: '45a9afcc81b6547653f7cb48d60e25cdc8bb51408ca451a21fd957b22f52b60f',
  getTpsxVerifyCommandTemplate: '5e53faf8acaff592f21d3e3c3f57aeafaaac40d34d3c92fcf30143448d546aad',
  getTpsxProposeSkillTemplate: '10e4c3aef56b50e823027d186fb8a307ae005a3262a190a73c183d0bf42ade48',
  getTpsxProposeCommandTemplate: 'ff6e8852bd6e6bcd1b73031c77ca0073df81eb45bab8b6b3ab4e3b8becbb58d7',
  getFeedbackSkillTemplate: '2adaac08917dc1e806d0b4fac3c1d7645cde7a8a1abc62fdac19d63f44036d56',
};

const EXPECTED_GENERATED_SKILL_CONTENT_HASHES: Record<string, string> = {
  'testspec-explore': 'b9853901f7eaeaa9d0dca2f902e4c0caf5c439d09af3a0138b94339919d0e659',
  'testspec-new-change': 'ceeb2565d8b63452f9654c2ed67979b21629c1630484ebc7b0beaaa0a4bbd3f9',
  'testspec-continue-change': '6d4eae00377875a7262682320f9bc04cd2c7e06797b0ce5060efadf91c9b90cc',
  'testspec-apply-change': 'e0c2e29fa6a58f1c4b6036b4b1c87ae94341f7ac4a0f852b2bccaf6420fd4337',
  'testspec-ff-change': '7b8377ab6f70b071c138f4995f8460c50c33149ab7bc1ad66ee09f1634218d52',
  'testspec-sync-specs': 'f3d8c9dedf37d21938b3b6842fb0983263aaf6f68e8f5350bcc1ed76b07d9de3',
  'testspec-archive-change': '15106508a004c4d109c3cfb956a2876b84896fd882181b429f2ece61dc50b3e0',
  'testspec-bulk-archive-change': 'a8dfc4aa16d9706a9b6d8d2b37d2b6d01babf72289351d211d1c5a9a4dc05381',
  'testspec-verify-change': 'febcb51e32f609004d5c9872a523e3bb23ed69b10ed906dcdde6c5842fcab78a',
  'testspec-onboard': '142b42f5b235f582fc5d584ceb935424280610e01c9c5a419a18e8e8a763be69',
  'testspec-propose': '53c72f5e165d92c5931d4f31f76d8d02882a171023fe9b5b3c13055a6f10909b',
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
