import { promises as fs } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { describe, it, expect } from 'vitest';
import { MarkdownParser } from '../../src/core/parsers/markdown-parser.js';
import {
  findMainSpecStructureIssues,
  stripFencedCodeBlocksPreservingLines,
} from '../../src/core/parsers/spec-structure.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..', '..');

// Source-of-truth (main) specs live under any `testspec/specs/<name>/spec.md`.
// The TestSpec CLI repo does not dogfood its own `testspec/specs/` workspace
// (those are created in user projects by `init`/`sync`), so the only main specs
// committed to this repo are the test fixtures. We discover every main spec under
// any `testspec/specs/` workspace in the repo (repo root included, if one is ever
// added) and enforce the source-of-truth normalization rules on each.
const specsWorkspaceRoots = [
  path.join(projectRoot, 'testspec', 'specs'),
  path.join(projectRoot, 'test', 'fixtures', 'tmp-init', 'testspec', 'specs'),
];

const PURPOSE_PLACEHOLDER_PATTERN = /TBD - created by archiving change .*?\. Update Purpose after archive\./;
const REQUIREMENT_HEADER_PATTERN = /^###\s+Requirement:/gm;

async function getSpecFilesFromRoot(specsRoot: string): Promise<string[]> {
  let entries;
  try {
    entries = await fs.readdir(specsRoot, { withFileTypes: true });
  } catch {
    // Workspace root does not exist (e.g. repo root has no dogfooded specs).
    return [];
  }

  const files: string[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const specFile = path.join(specsRoot, entry.name, 'spec.md');
    try {
      await fs.access(specFile);
      files.push(specFile);
    } catch {
      // Ignore directories without spec.md
    }
  }

  return files;
}

async function getSpecFiles(): Promise<string[]> {
  const collected = await Promise.all(specsWorkspaceRoots.map(getSpecFilesFromRoot));
  return collected.flat().sort();
}

describe('source-of-truth specs normalization', () => {
  it('enforces required sections and bans hidden requirements, placeholders, and delta headers', async () => {
    const files = await getSpecFiles();
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const content = await fs.readFile(file, 'utf8');
      const relativeFile = path.relative(projectRoot, file);
      const structureIssues = findMainSpecStructureIssues(content);
      const parser = new MarkdownParser(content);
      const spec = parser.parseSpec(path.basename(path.dirname(file)));
      const rawRequirementCount =
        stripFencedCodeBlocksPreservingLines(content).match(REQUIREMENT_HEADER_PATTERN)?.length ?? 0;

      expect(content, `${relativeFile} must include ## Purpose`).toMatch(/^## Purpose$/m);
      expect(content, `${relativeFile} must include ## Requirements`).toMatch(/^## Requirements$/m);
      expect(content, `${relativeFile} must not include archive placeholder purpose text`).not.toMatch(
        PURPOSE_PLACEHOLDER_PATTERN
      );
      expect(structureIssues, `${relativeFile} must not contain hidden requirements or delta headers`).toHaveLength(0);
      expect(
        spec.requirements.length,
        `${relativeFile} parsed requirement count must match visible requirement headers`
      ).toBe(rawRequirementCount);
    }
  });
});
