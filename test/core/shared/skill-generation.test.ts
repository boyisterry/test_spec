import { describe, it, expect } from 'vitest';
import {
  getSkillTemplates,
  getAlwaysOnSkillTemplates,
  ALWAYS_ON_SKILL_DIR_NAMES,
  getCommandTemplates,
  getCommandContents,
  generateSkillContent,
  parsePackagedSkillTemplate,
} from '../../../src/core/shared/skill-generation.js';

describe('skill-generation', () => {
  describe('parsePackagedSkillTemplate', () => {
    it('should parse packaged skills with UTF-8 BOM and CRLF line endings', () => {
      const template = parsePackagedSkillTemplate('example-skill', '\uFEFF---\r\nname: example-skill\r\ndescription: Example description\r\nlicense: MIT\r\ncompatibility: Requires testspec CLI.\r\nmetadata:\r\n  author: testspec\r\n  version: "1.0"\r\n---\r\n\r\n# Example\r\n\r\nBody content\r\n');

      expect(template.name).toBe('example-skill');
      expect(template.description).toBe('Example description');
      expect(template.instructions).toBe('# Example\n\nBody content');
      expect(template.metadata?.author).toBe('testspec');
      expect(template.metadata?.version).toBe('1.0');
    });

    it('should fall back for legacy ui-playwright-test packages without frontmatter', () => {
      const template = parsePackagedSkillTemplate('ui-playwright-test', '# UI 自动化用例生成 Skill\n\nLegacy body');

      expect(template.name).toBe('ui-playwright-test');
      expect(template.description).toContain('pytest-playwright');
      expect(template.instructions).toBe('# UI 自动化用例生成 Skill\n\nLegacy body');
      expect(template.metadata?.author).toBe('testspec');
    });

    it('should still reject unknown packaged skills without frontmatter', () => {
      expect(() => parsePackagedSkillTemplate('unknown-skill', '# Body only'))
        .toThrow('Packaged skill unknown-skill/SKILL.md missing frontmatter');
    });
  });

  describe('ALWAYS_ON_SKILL_DIR_NAMES', () => {
    // Guard: init/update/profile-sync-drift consume this constant. If the
    // always-on template set changes but the constant doesn't (or vice versa),
    // drift detection and commands-only cleanup silently skip the new skills.
    it('matches the dirNames of getAlwaysOnSkillTemplates exactly and in order', () => {
      const fromTemplates = getAlwaysOnSkillTemplates().map((entry) => entry.dirName);
      expect([...ALWAYS_ON_SKILL_DIR_NAMES]).toEqual(fromTemplates);
    });
  });

  describe('getSkillTemplates', () => {
    it('should return all 11 skill templates', () => {
      const templates = getSkillTemplates();
      expect(templates).toHaveLength(11);
    });

    it('should have unique directory names', () => {
      const templates = getSkillTemplates();
      const dirNames = templates.map(t => t.dirName);
      const uniqueDirNames = new Set(dirNames);
      expect(uniqueDirNames.size).toBe(templates.length);
    });

    it('should include all expected skills', () => {
      const templates = getSkillTemplates();
      const dirNames = templates.map(t => t.dirName);

      expect(dirNames).toContain('testspec-explore');
      expect(dirNames).toContain('testspec-new-change');
      expect(dirNames).toContain('testspec-continue-change');
      expect(dirNames).toContain('testspec-apply-change');
      expect(dirNames).toContain('testspec-ff-change');
      expect(dirNames).toContain('testspec-sync-specs');
      expect(dirNames).toContain('testspec-archive-change');
      expect(dirNames).toContain('testspec-bulk-archive-change');
      expect(dirNames).toContain('testspec-verify-change');
      expect(dirNames).toContain('testspec-onboard');
      expect(dirNames).toContain('testspec-propose');
    });

    it('should have valid template structure', () => {
      const templates = getSkillTemplates();

      for (const { template, dirName, workflowId } of templates) {
        expect(template.name).toBeTruthy();
        expect(template.description).toBeTruthy();
        expect(template.instructions).toBeTruthy();
        expect(dirName).toBeTruthy();
        expect(workflowId).toBeTruthy();
      }
    });

    it('should have unique workflow IDs', () => {
      const templates = getSkillTemplates();
      const ids = templates.map(t => t.workflowId);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(templates.length);
    });

    it('should filter by workflow IDs when provided', () => {
      const filtered = getSkillTemplates(['propose', 'explore', 'apply', 'archive']);
      expect(filtered).toHaveLength(4);
      const ids = filtered.map(t => t.workflowId);
      expect(ids).toContain('propose');
      expect(ids).toContain('explore');
      expect(ids).toContain('apply');
      expect(ids).toContain('archive');
      expect(ids).not.toContain('new');
      expect(ids).not.toContain('ff');
    });

    it('should return all templates when filter is undefined', () => {
      const all = getSkillTemplates();
      const noFilter = getSkillTemplates(undefined);
      expect(noFilter).toHaveLength(all.length);
    });

    it('should return empty array when filter matches nothing', () => {
      const filtered = getSkillTemplates(['nonexistent']);
      expect(filtered).toHaveLength(0);
    });

    it('should return single template when filter has one workflow', () => {
      const filtered = getSkillTemplates(['propose']);
      expect(filtered).toHaveLength(1);
      expect(filtered[0].workflowId).toBe('propose');
      expect(filtered[0].dirName).toBe('testspec-propose');
    });
  });

  describe('getCommandTemplates', () => {
    it('should return all 12 command templates', () => {
      const templates = getCommandTemplates();
      expect(templates).toHaveLength(12);
    });

    it('should have unique IDs', () => {
      const templates = getCommandTemplates();
      const ids = templates.map(t => t.id);
      const uniqueIds = new Set(ids);
      expect(uniqueIds.size).toBe(templates.length);
    });

    it('should include all expected commands', () => {
      const templates = getCommandTemplates();
      const ids = templates.map(t => t.id);

      expect(ids).toContain('explore');
      expect(ids).toContain('new');
      expect(ids).toContain('continue');
      expect(ids).toContain('apply');
      expect(ids).toContain('ff');
      expect(ids).toContain('sync');
      expect(ids).toContain('archive');
      expect(ids).toContain('bulk-archive');
      expect(ids).toContain('verify');
      expect(ids).toContain('onboard');
      expect(ids).toContain('propose');
    });

    it('should filter by workflow IDs when provided', () => {
      const filtered = getCommandTemplates(['propose', 'explore', 'apply', 'archive']);
      expect(filtered).toHaveLength(4);
      const ids = filtered.map(t => t.id);
      expect(ids).toContain('propose');
      expect(ids).toContain('explore');
      expect(ids).toContain('apply');
      expect(ids).toContain('archive');
      expect(ids).not.toContain('new');
      expect(ids).not.toContain('ff');
    });

    it('should return all templates when filter is undefined', () => {
      const all = getCommandTemplates();
      const noFilter = getCommandTemplates(undefined);
      expect(noFilter).toHaveLength(all.length);
    });

    it('should return empty array when filter matches nothing', () => {
      const filtered = getCommandTemplates(['nonexistent']);
      expect(filtered).toHaveLength(0);
    });
  });

  describe('getCommandContents', () => {
    it('should return all 12 command contents', () => {
      const contents = getCommandContents();
      expect(contents).toHaveLength(12);
    });

    it('should have valid content structure', () => {
      const contents = getCommandContents();

      for (const content of contents) {
        expect(content.id).toBeTruthy();
        expect(content.name).toBeTruthy();
        expect(content.description).toBeTruthy();
        expect(content.body).toBeTruthy();
      }
    });

    it('should have matching IDs with command templates', () => {
      const templates = getCommandTemplates();
      const contents = getCommandContents();

      const templateIds = templates.map(t => t.id).sort();
      const contentIds = contents.map(c => c.id).sort();

      expect(contentIds).toEqual(templateIds);
    });

    it('should filter by workflow IDs when provided', () => {
      const filtered = getCommandContents(['propose', 'explore']);
      expect(filtered).toHaveLength(2);
      const ids = filtered.map(c => c.id);
      expect(ids).toContain('propose');
      expect(ids).toContain('explore');
      expect(ids).not.toContain('new');
    });

    it('should return all contents when filter is undefined', () => {
      const all = getCommandContents();
      const noFilter = getCommandContents(undefined);
      expect(noFilter).toHaveLength(all.length);
    });
  });

  describe('generateSkillContent', () => {
    it('should generate valid YAML frontmatter', () => {
      const template = {
        name: 'test-skill',
        description: 'Test description',
        instructions: 'Test instructions',
        license: 'MIT',
        compatibility: 'Test compatibility',
        metadata: {
          author: 'test-author',
          version: '2.0',
        },
      };

      const content = generateSkillContent(template, '0.23.0');

      expect(content).toMatch(/^---\n/);
      expect(content).toContain('name: test-skill');
      expect(content).toContain('description: Test description');
      expect(content).toContain('license: MIT');
      expect(content).toContain('compatibility: Test compatibility');
      expect(content).toContain('author: test-author');
      expect(content).toContain('version: "2.0"');
      expect(content).toContain('generatedBy: "0.23.0"');
      expect(content).toContain('Test instructions');
    });

    it('should use default values for optional fields', () => {
      const template = {
        name: 'minimal-skill',
        description: 'Minimal description',
        instructions: 'Minimal instructions',
      };

      const content = generateSkillContent(template, '0.24.0');

      expect(content).toContain('license: MIT');
      expect(content).toContain('compatibility: Requires testspec CLI.');
      expect(content).toContain('author: testspec');
      expect(content).toContain('version: "1.0"');
      expect(content).toContain('generatedBy: "0.24.0"');
    });

    it('should embed the provided version in generatedBy field', () => {
      const template = {
        name: 'version-test',
        description: 'Test version embedding',
        instructions: 'Instructions',
      };

      const content1 = generateSkillContent(template, '0.23.0');
      expect(content1).toContain('generatedBy: "0.23.0"');

      const content2 = generateSkillContent(template, '1.0.0');
      expect(content2).toContain('generatedBy: "1.0.0"');

      const content3 = generateSkillContent(template, '0.24.0-beta.1');
      expect(content3).toContain('generatedBy: "0.24.0-beta.1"');
    });

    it('should end frontmatter with separator and blank line', () => {
      const template = {
        name: 'test',
        description: 'Test',
        instructions: 'Body content',
      };

      const content = generateSkillContent(template, '0.23.0');

      expect(content).toMatch(/---\n\nBody content\n$/);
    });

    it('should apply transformInstructions callback when provided', () => {
      const template = {
        name: 'transform-test',
        description: 'Test transform callback',
        instructions: 'Use /tpsx:new to start and /tpsx:apply to implement.',
      };

      const transformer = (text: string) => text.replace(/\/tpsx:/g, '/tpsx-');
      const content = generateSkillContent(template, '0.23.0', transformer);

      expect(content).toContain('/tpsx-new');
      expect(content).toContain('/tpsx-apply');
      expect(content).not.toContain('/tpsx:new');
      expect(content).not.toContain('/tpsx:apply');
    });

    it('should not transform instructions when callback is undefined', () => {
      const template = {
        name: 'no-transform-test',
        description: 'Test without transform',
        instructions: 'Use /tpsx:new to start.',
      };

      const content = generateSkillContent(template, '0.23.0', undefined);

      expect(content).toContain('/tpsx:new');
    });

    it('should support custom transformInstructions logic', () => {
      const template = {
        name: 'custom-transform',
        description: 'Test custom transform',
        instructions: 'Some PLACEHOLDER text here.',
      };

      const customTransformer = (text: string) => text.replace('PLACEHOLDER', 'REPLACED');
      const content = generateSkillContent(template, '0.23.0', customTransformer);

      expect(content).toContain('Some REPLACED text here.');
      expect(content).not.toContain('PLACEHOLDER');
    });
  });
});
