import { describe, it, expect } from 'vitest';
import { transformToHyphenCommands } from '../../src/utils/command-references.js';

describe('transformToHyphenCommands', () => {
  describe('basic transformations', () => {
    it('should transform single command reference', () => {
      expect(transformToHyphenCommands('/tpsx:new')).toBe('/tpsx-new');
    });

    it('should transform multiple command references', () => {
      const input = '/tpsx:new and /tpsx:apply';
      const expected = '/tpsx-new and /tpsx-apply';
      expect(transformToHyphenCommands(input)).toBe(expected);
    });

    it('should transform command reference in context', () => {
      const input = 'Use /tpsx:apply to implement tasks';
      const expected = 'Use /tpsx-apply to implement tasks';
      expect(transformToHyphenCommands(input)).toBe(expected);
    });

    it('should handle backtick-quoted commands', () => {
      const input = 'Run `/tpsx:continue` to proceed';
      const expected = 'Run `/tpsx-continue` to proceed';
      expect(transformToHyphenCommands(input)).toBe(expected);
    });
  });

  describe('edge cases', () => {
    it('should return unchanged text with no command references', () => {
      const input = 'This is plain text without commands';
      expect(transformToHyphenCommands(input)).toBe(input);
    });

    it('should return empty string unchanged', () => {
      expect(transformToHyphenCommands('')).toBe('');
    });

    it('should not transform similar but non-matching patterns', () => {
      const input = '/ops:new tpsx: /other:command';
      expect(transformToHyphenCommands(input)).toBe(input);
    });

    it('should handle multiple occurrences on same line', () => {
      const input = '/tpsx:new /tpsx:continue /tpsx:apply';
      const expected = '/tpsx-new /tpsx-continue /tpsx-apply';
      expect(transformToHyphenCommands(input)).toBe(expected);
    });
  });

  describe('multiline content', () => {
    it('should transform references across multiple lines', () => {
      const input = `Use /tpsx:new to start
Then /tpsx:continue to proceed
Finally /tpsx:apply to implement`;
      const expected = `Use /tpsx-new to start
Then /tpsx-continue to proceed
Finally /tpsx-apply to implement`;
      expect(transformToHyphenCommands(input)).toBe(expected);
    });
  });

  describe('all known commands', () => {
    const commands = [
      'new',
      'continue',
      'apply',
      'ff',
      'sync',
      'archive',
      'bulk-archive',
      'verify',
      'explore',
      'onboard',
    ];

    for (const cmd of commands) {
      it(`should transform /tpsx:${cmd}`, () => {
        expect(transformToHyphenCommands(`/tpsx:${cmd}`)).toBe(`/tpsx-${cmd}`);
      });
    }
  });
});
