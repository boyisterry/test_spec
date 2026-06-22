import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ALWAYS_ON_SKILL_DIR_NAMES } from '../../src/core/shared/index.js';

const ROOT = path.resolve(__dirname, '..', '..');
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf-8');

describe('case-format-migration skill', () => {
  it('ships a SKILL.md with valid frontmatter (name + description)', () => {
    const p = path.join(ROOT, 'skills/case-format-migration/SKILL.md');
    expect(existsSync(p)).toBe(true);
    const raw = readFileSync(p, 'utf-8');
    const fm = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n/);
    expect(fm, 'frontmatter block present').not.toBeNull();
    expect(fm![1]).toMatch(/^name:\s*case-format-migration\s*$/m);
    expect(fm![1]).toMatch(/^description:\s*.+/m);
    expect(fm![1]).toMatch(/^\s+generatedBy:\s*"0\.1\.16"\s*$/m);
  });

  it('is registered as an always-on skill', () => {
    expect([...ALWAYS_ON_SKILL_DIR_NAMES]).toContain('case-format-migration');
  });

  it('documents the detection signals', () => {
    const s = read('skills/case-format-migration/SKILL.md');
    expect(s).toContain('功能测试用例脑图.md');
    expect(s).toContain('.case-index.json');
    expect(s).toContain('旧格式检测');
  });

  it('documents the target module-based mapping and global index', () => {
    const s = read('skills/case-format-migration/SKILL.md');
    expect(s).toContain('function_case/<一级模块>/<二级子模块>.md');
    expect(s).toContain('api_case/<一级模块>/<二级子模块>.md');
    expect(s).toContain('ui_case/<一级模块>/<二级子模块>.md');
    expect(s).toContain('项目根单一全局 `.case-index.json`');
  });

  it('documents the safe plan -> confirm -> execute flow with backup and rollback', () => {
    const s = read('skills/case-format-migration/SKILL.md');
    expect(s).toContain('迁移计划');
    expect(s).toContain('确认');
    expect(s).toContain('备份');
    expect(s).toContain('回滚');
  });

  it('the three generator skills gate on a 格式预检 that references this skill', () => {
    for (const f of [
      'skills/gen-req-test-cases/SKILL.md',
      'skills/api-test-case-generator/SKILL.md',
      'skills/ui-playwright-test/SKILL.md',
    ]) {
      const s = read(f);
      expect(s, `${f} has 格式预检`).toContain('格式预检');
      expect(s, `${f} references case-format-migration`).toContain('case-format-migration');
    }
  });
});
