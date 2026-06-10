import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import { resolveSchema } from '../../../src/core/artifact-graph/resolver.js';
import { ArtifactGraph } from '../../../src/core/artifact-graph/graph.js';
import { detectCompleted } from '../../../src/core/artifact-graph/state.js';
import type { BlockedArtifacts } from '../../../src/core/artifact-graph/types.js';

/**
 * Normalize BlockedArtifacts for comparison by sorting dependency arrays.
 * The order of unmet dependencies is not guaranteed, so we sort for stable assertions.
 */
function normalizeBlocked(blocked: BlockedArtifacts): BlockedArtifacts {
  const normalized: BlockedArtifacts = {};
  for (const [key, deps] of Object.entries(blocked)) {
    normalized[key] = [...deps].sort();
  }
  return normalized;
}

/**
 * Creates an artifact's generated output file under the change directory,
 * creating any intermediate directories as needed.
 */
function writeArtifact(changeDir: string, generates: string, content: string): void {
  const fullPath = path.join(changeDir, generates);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, content);
}

describe('artifact-graph workflow integration', () => {
  let tempDir: string;

  beforeEach(() => {
    // Use a unique temp directory for each test
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'testspec-workflow-test-'));
  });

  afterEach(() => {
    // Clean up temp directory after each test
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  describe('testspec workflow', () => {
    it('should progress through complete workflow', () => {
      // 1. Resolve the real built-in schema
      const schema = resolveSchema('testspec');
      const graph = ArtifactGraph.fromSchema(schema);

      // Verify schema structure
      expect(graph.getName()).toBe('testspec');
      expect(graph.getAllArtifacts()).toHaveLength(5);

      // 2. Initial state - nothing complete, only analysis is ready
      let completed = detectCompleted(graph, tempDir);
      expect(completed.size).toBe(0);
      expect(graph.getNextArtifacts(completed)).toEqual(['analysis']);
      expect(graph.isComplete(completed)).toBe(false);
      // ui_case requires both analysis and function_case; tasks requires everything
      expect(normalizeBlocked(graph.getBlocked(completed))).toEqual({
        function_case: ['analysis'],
        ui_case: ['analysis', 'function_case'],
        api_case: ['analysis'],
        tasks: ['analysis', 'api_case', 'function_case', 'ui_case'],
      });

      // 3. Create analysis.md - function_case and api_case become ready
      // (ui_case still blocked: it also requires function_case)
      writeArtifact(tempDir, 'analysis.md', '# Analysis\n\nInitial analysis content.');
      completed = detectCompleted(graph, tempDir);
      expect(completed).toEqual(new Set(['analysis']));
      expect(graph.getNextArtifacts(completed).sort()).toEqual([
        'api_case',
        'function_case',
      ]);
      expect(normalizeBlocked(graph.getBlocked(completed))).toEqual({
        ui_case: ['function_case'],
        tasks: ['api_case', 'function_case', 'ui_case'],
      });

      // 4. Create function_case spec - ui_case now ready; tasks needs ui_case + api_case
      writeArtifact(tempDir, 'specs/function_case/spec.md', '# Function cases');
      completed = detectCompleted(graph, tempDir);
      expect(completed).toEqual(new Set(['analysis', 'function_case']));
      expect(graph.getNextArtifacts(completed).sort()).toEqual(['api_case', 'ui_case']);
      expect(normalizeBlocked(graph.getBlocked(completed))).toEqual({
        tasks: ['api_case', 'ui_case'],
      });

      // 5. Create ui_case spec - tasks still needs api_case
      writeArtifact(tempDir, 'specs/ui_case/spec.md', '# UI cases');
      completed = detectCompleted(graph, tempDir);
      expect(completed).toEqual(new Set(['analysis', 'function_case', 'ui_case']));
      expect(graph.getNextArtifacts(completed)).toEqual(['api_case']);
      expect(graph.getBlocked(completed)).toEqual({
        tasks: ['api_case'],
      });

      // 6. Create api_case spec - tasks becomes ready
      writeArtifact(tempDir, 'specs/api_case/spec.md', '# API cases');
      completed = detectCompleted(graph, tempDir);
      expect(completed).toEqual(
        new Set(['analysis', 'function_case', 'ui_case', 'api_case'])
      );
      expect(graph.getNextArtifacts(completed)).toEqual(['tasks']);
      expect(graph.getBlocked(completed)).toEqual({});

      // 7. Create tasks.md - workflow complete
      writeArtifact(tempDir, 'tasks.md', '# Tasks\n\n- [ ] Execute cases');
      completed = detectCompleted(graph, tempDir);
      expect(completed).toEqual(
        new Set(['analysis', 'function_case', 'ui_case', 'api_case', 'tasks'])
      );
      expect(graph.getNextArtifacts(completed)).toEqual([]);
      expect(graph.isComplete(completed)).toBe(true);
      expect(graph.getBlocked(completed)).toEqual({});
    });

    it('should handle out-of-order file creation', () => {
      const schema = resolveSchema('testspec');
      const graph = ArtifactGraph.fromSchema(schema);

      // Create files in wrong order - function_case before analysis
      writeArtifact(tempDir, 'specs/function_case/spec.md', '# Function cases');

      let completed = detectCompleted(graph, tempDir);
      // function_case file exists so it's marked complete (filesystem-based)
      expect(completed).toEqual(new Set(['function_case']));
      // analysis is still the only "ready" artifact since it has no deps
      expect(graph.getNextArtifacts(completed)).toEqual(['analysis']);

      // Now create analysis
      writeArtifact(tempDir, 'analysis.md', '# Analysis');
      completed = detectCompleted(graph, tempDir);
      expect(completed).toEqual(new Set(['analysis', 'function_case']));
      // ui_case and api_case are ready now (function_case already done)
      expect(graph.getNextArtifacts(completed).sort()).toEqual(['api_case', 'ui_case']);
    });

    it('should detect each case artifact by its own spec file', () => {
      const schema = resolveSchema('testspec');
      const graph = ArtifactGraph.fromSchema(schema);

      // Complete prerequisite
      writeArtifact(tempDir, 'analysis.md', '# Analysis');

      // Create all three case spec files
      writeArtifact(tempDir, 'specs/function_case/spec.md', '# Function');
      writeArtifact(tempDir, 'specs/ui_case/spec.md', '# UI');
      writeArtifact(tempDir, 'specs/api_case/spec.md', '# API');

      const completed = detectCompleted(graph, tempDir);
      expect(completed.has('function_case')).toBe(true);
      expect(completed.has('ui_case')).toBe(true);
      expect(completed.has('api_case')).toBe(true);
    });
  });

  describe('build order consistency', () => {
    it('should return consistent build order across multiple calls', () => {
      const schema = resolveSchema('testspec');
      const graph = ArtifactGraph.fromSchema(schema);

      const order1 = graph.getBuildOrder();
      const order2 = graph.getBuildOrder();
      const order3 = graph.getBuildOrder();

      expect(order1).toEqual(order2);
      expect(order2).toEqual(order3);
    });
  });

  describe('empty and edge cases', () => {
    it('should handle empty change directory gracefully', () => {
      const schema = resolveSchema('testspec');
      const graph = ArtifactGraph.fromSchema(schema);

      // Directory exists but is empty
      const completed = detectCompleted(graph, tempDir);
      expect(completed.size).toBe(0);
      expect(graph.getNextArtifacts(completed)).toEqual(['analysis']);
    });

    it('should handle non-existent change directory', () => {
      const schema = resolveSchema('testspec');
      const graph = ArtifactGraph.fromSchema(schema);

      const nonExistentDir = path.join(tempDir, 'does-not-exist');
      const completed = detectCompleted(graph, nonExistentDir);
      expect(completed.size).toBe(0);
    });

    it('should not count a case artifact when its spec file is absent', () => {
      const schema = resolveSchema('testspec');
      const graph = ArtifactGraph.fromSchema(schema);

      // Create the function_case directory but with wrong file types/names
      const fnDir = path.join(tempDir, 'specs', 'function_case');
      fs.mkdirSync(fnDir, { recursive: true });
      fs.writeFileSync(path.join(fnDir, 'notes.txt'), 'not the spec file');
      fs.writeFileSync(path.join(fnDir, 'data.json'), '{}');

      const completed = detectCompleted(graph, tempDir);
      expect(completed.has('function_case')).toBe(false);
    });
  });
});
