import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '..', '..');
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf-8');

const schema = read('schemas/testspec/schema.yaml');
const fnTpl = read('schemas/testspec/templates/function_case.md');
const apiTpl = read('schemas/testspec/templates/api_case.md');
const uiTpl = read('schemas/testspec/templates/ui_case.md');
const analysisTpl = read('schemas/testspec/templates/analysis.md');
const fnSkill = read('skills/gen-req-test-cases/SKILL.md');
const apiSkill = read('skills/api-test-case-generator/SKILL.md');
const uiSkill = read('skills/ui-playwright-test/SKILL.md');
const commandSchema = read('src/commands/schema.ts');
const codegenPy = read('skills/ui-playwright-test/lib/codegen.py');
const regressionPy = read('skills/ui-playwright-test/lib/regression.py');
const caseParserPy = read('skills/ui-playwright-test/lib/case_parser.py');
const uiReadmeTpl = read('skills/ui-playwright-test/templates/README.md.tpl');

describe('module-based case output contract', () => {
  it('functional cases output to function_case/<module>/<submodule>.md', () => {
    expect(schema).toContain('function_case/<一级模块>/<二级子模块>.md');
    expect(commandSchema).toContain('function_case/<一级模块>/<二级子模块>.md');
    expect(fnTpl).toContain('function_case/<一级模块>/<二级子模块>.md');
    expect(fnSkill).toContain('function_case/<一级模块>/<二级子模块>.md');
  });

  it('functional case skill requires explicit steps and expected-result verification blocks', () => {
    expect(fnSkill).toContain('步骤描述：');
    expect(fnSkill).toContain('预期结果（验证点）：');
    expect(fnSkill).toContain('每条用例的 `步骤描述` 必须从 `【1】` 开始');
    expect(fnSkill).toContain('禁止跳号、重号或承接上一条用例编号');
    expect(fnSkill).toContain('每条用例都显式包含 `步骤描述` 和 `预期结果（验证点）` 字段');
    expect(fnSkill.replace(/\r\n/g, '\n')).not.toContain('  - 前置条件：<前置条件>\n   - 【1】<操作步骤一>');
  });

  it('API cases output to api_case/<module>/<submodule>.md and keep the 4-layer code design', () => {
    expect(schema).toContain('api_case/<一级模块>/<二级子模块>.md');
    expect(commandSchema).toContain('api_case/<一级模块>/<二级子模块>.md');
    expect(apiTpl).toContain('api_case/<一级模块>/<二级子模块>.md');
    expect(apiSkill).toContain('api_case/<一级模块>/<二级子模块>.md');
    // Code layering preserved (existing section uses <模块名>).
    expect(apiSkill).toContain('core/<模块名>/');
    expect(apiSkill).toContain('flow/<模块名>/');
    expect(apiSkill).toContain('case/<模块名>/');
    expect(apiSkill).toContain('data_layer/<模块名>/');
  });

  it('UI case docs output to ui_case/<module>/<submodule>.md; UI code is module-top-level under ui_cases/', () => {
    expect(schema).toContain('ui_case/<一级模块>/<二级子模块>.md');
    expect(commandSchema).toContain('ui_case/<一级模块>/<二级子模块>.md');
    expect(uiTpl).toContain('ui_case/<一级模块>/<二级子模块>.md');
    expect(uiSkill).toContain('ui_case/<一级模块>/<二级子模块>.md');
    expect(uiSkill).toContain('ui_cases/<一级模块>/');
    expect(codegenPy).toContain('--module <一级模块>');
    expect(regressionPy).toContain('ui_cases/<一级模块>');
    expect(caseParserPy).toContain('### <一级模块>');
    expect(caseParserPy).toContain('#### <二级子模块>');
    expect(uiReadmeTpl).toContain('{{module_name}}');
  });

  it('uses a single global project-root .case-index.json (no per-requirement index)', () => {
    expect(fnSkill).toContain('项目根目录单一全局索引 `.case-index.json`');
    expect(fnSkill).not.toContain('function_case/<需求名称>/.case-index.json');
    expect(apiSkill).not.toContain('function_case/<需求名称>/.case-index.json');
  });

  it('removes the old requirement-name organizing layer from generation outputs', () => {
    expect(schema).not.toContain('function_case/<需求名称>/<需求名称>功能测试用例脑图.md');
    expect(schema).not.toContain('api_case/<需求名称>/。');
    expect(fnTpl).not.toContain('<需求名称>功能测试用例脑图.md');
  });

  it('analysis impact analysis maps changes to execution-level modules', () => {
    expect(analysisTpl).toContain('需执行模块');
  });

  it('contains no stale <需求名> output/index path tokens in skills or templates', () => {
    const staleTokens = [
      'function_case/<需求名称>/.case-index.json',
      'function_case/<需求名称>/<需求名称>功能测试用例脑图.md',
      'function_case/<需求名>/<需求名>功能测试用例脑图.md',
      'api_case/<需求名称>/',
      'ui_cases/<需求名>/',
      'ui_cases/<需求>/',
    ];
    const docs: Array<[string, string]> = [
      ['schema', schema], ['fnTpl', fnTpl], ['apiTpl', apiTpl], ['uiTpl', uiTpl],
      ['analysisTpl', analysisTpl], ['fnSkill', fnSkill], ['apiSkill', apiSkill], ['uiSkill', uiSkill],
      ['commandSchema', commandSchema], ['codegenPy', codegenPy], ['regressionPy', regressionPy],
      ['caseParserPy', caseParserPy], ['uiReadmeTpl', uiReadmeTpl],
    ];
    const hits: string[] = [];
    for (const [name, body] of docs) {
      for (const tok of staleTokens) {
        if (body.includes(tok)) hits.push(`${name} contains "${tok}"`);
      }
    }
    expect(hits).toEqual([]);
  });

  it('UI skill points the case index at the single global root, not per-requirement', () => {
    expect(uiSkill).not.toContain('function_case/<需求名称>/.case-index.json');
  });
});
