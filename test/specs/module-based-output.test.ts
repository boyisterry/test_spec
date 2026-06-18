import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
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
const apiReportSkill = read('skills/api-report/SKILL.md');
const caseFormatMigrationSkill = read('skills/case-format-migration/SKILL.md');
const knowledgeArchiveSkill = read('skills/knowledge-archive/SKILL.md');
const uiValidationStrategySkill = read('skills/ui-validation-strategy/SKILL.md');
const commandSchema = read('src/commands/schema.ts');
const knowledgeSkeleton = read('src/core/shared/knowledge-skeleton.ts');
const archiveKnowledgeWorkflow = read('src/core/templates/workflows/archive-knowledge.ts');
const codegenPy = read('skills/ui-playwright-test/lib/codegen.py');
const regressionPy = read('skills/ui-playwright-test/lib/regression.py');
const caseParserPy = read('skills/ui-playwright-test/lib/case_parser.py');
const uiReadmeTpl = read('skills/ui-playwright-test/templates/README.md.tpl');
const skillNames = [
  'api-basic-validation',
  'api-compatibility',
  'api-idempotency',
  'api-report',
  'api-test-case-generator',
  'case-format-migration',
  'gen-req-test-cases',
  'knowledge-archive',
  'ui-boundary-validation',
  'ui-compatibility-test',
  'ui-concurrency-test',
  'ui-exception-handling',
  'ui-permission-validation',
  'ui-playwright-test',
  'ui-validation-strategy',
];
const textFileExtensions = new Set([
  '.md',
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.yaml',
  '.yml',
  '.json',
  '.tpl',
]);
const ignoredDirs = new Set(['.git', 'dist', 'node_modules', 'coverage']);

function collectTextFiles(dir: string): string[] {
  const entries = readdirSync(dir);
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      if (!ignoredDirs.has(entry)) {
        files.push(...collectTextFiles(fullPath));
      }
      continue;
    }
    if (textFileExtensions.has(path.extname(entry))) {
      files.push(fullPath);
    }
  }
  return files;
}

function indexOfRequired(content: string, needle: string): number {
  const index = content.indexOf(needle);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

describe('module-based case output contract', () => {
  it('functional cases output to function_case/<module>/<submodule>.md', () => {
    expect(schema).toContain('function_case/<一级模块>/<二级子模块>.md');
    expect(commandSchema).toContain('function_case/<一级模块>/<二级子模块>.md');
    expect(fnTpl).toContain('function_case/<一级模块>/<二级子模块>.md');
    expect(fnSkill).toContain('function_case/<一级模块>/<二级子模块>.md');
  });

  it('functional case skill requires explicit steps and expected-result verification blocks', () => {
    expect(fnSkill).toContain('步骤描述：');
    expect(fnSkill).toContain('预期结果：');
    expect(fnSkill).toContain('每条用例的 `步骤描述` 必须从 `【1】` 开始');
    expect(fnSkill).toContain('禁止跳号、重号或承接上一条用例编号');
    expect(fnSkill).toContain('每条用例都显式包含 `步骤描述` 和 `预期结果` 字段');
    expect(fnSkill).toContain('一级模块使用 `### <一级模块>`，二级功能点使用 `#### <二级功能点>`');
    expect(fnSkill).not.toContain('预期结果（验证点）');
    expect(fnSkill).not.toContain('## 一、<一级模块>');
    expect(fnSkill).not.toContain('### 1.1 <二级功能点>');
    expect(fnSkill.replace(/\r\n/g, '\n')).not.toContain('  - 前置条件：<前置条件>\n   - 【1】<操作步骤一>');
  });

  it('generation skills run knowledge graph precheck before other preflight gates', () => {
    for (const skill of [fnSkill, apiSkill]) {
      expect(skill).toContain('## 知识图谱预查（【硬门禁｜必须做】）');
      expect(skill).not.toContain('## 1. 知识图谱预查');
      expect(skill).not.toContain('## 0. 知识图谱预查');
      expect(skill).not.toContain('## 0. ');
      expect(indexOfRequired(skill, '## 知识图谱预查')).toBeLessThan(
        indexOfRequired(skill, '## 格式预检')
      );
      expect(indexOfRequired(skill, '## 知识图谱预查')).toBeLessThan(
        indexOfRequired(skill, '## 专项标签预查')
      );
      expect(indexOfRequired(skill, '## 知识图谱预查')).toBeLessThan(
        indexOfRequired(skill, '## 前置信息核查')
      );
    }
  });

  it('skill sources use text hard-gate markers instead of emoji markers', () => {
    const emojiPattern = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu;
    const offenders = collectTextFiles(path.join(ROOT, 'skills'))
      .flatMap((file) => {
        const content = readFileSync(file, 'utf-8');
        return [...content.matchAll(emojiPattern)].map((match) => {
          return `${path.relative(ROOT, file)}: ${match[0]}`;
        });
      });

    expect(offenders).toEqual([]);
    for (const [name, content] of [
      ['src/core/shared/knowledge-skeleton.ts', knowledgeSkeleton],
      ['src/core/templates/workflows/archive-knowledge.ts', archiveKnowledgeWorkflow],
    ] as const) {
      expect([...content.matchAll(emojiPattern)].map((match) => `${name}: ${match[0]}`)).toEqual([]);
    }

    expect(fnSkill).toContain('【硬门禁｜必须做】必须先扫描 `knowledge/`');
    expect(apiSkill).toContain('【硬门禁｜必须做】必须先扫描 `knowledge/`');
    expect(uiSkill).toContain('【硬门禁｜必须做】必须先扫描 `knowledge/`');
    expect(fnSkill).toContain('【硬门禁｜禁止做】不得跳过格式预检');
    expect(apiSkill).toContain('【硬门禁｜禁止做】不得跳过格式预检');
    expect(uiSkill).toContain('【硬门禁｜禁止做】不得跳过格式预检');
    expect(caseFormatMigrationSkill).toContain('## 1. 旧格式检测（【硬门禁｜必须做】）');
    expect(knowledgeArchiveSkill).toContain('## 知识图谱目录结构（10 类节点）');
    expect(knowledgeArchiveSkill).not.toContain('## 0. 知识图谱目录结构');
    expect(knowledgeArchiveSkill).toContain('【硬门禁｜必须做】强制人工确认');
    expect(knowledgeArchiveSkill).toContain('【硬门禁｜禁止做】禁止静默写入');
    expect(commandSchema).not.toContain('\u{2705}');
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

  it('API report skill is reachable from the main generation chain', () => {
    expect(apiSkill).toContain('`api-report` skill');
    expect(apiSkill).toContain('读取 `api-report` skill');
    expect(fnSkill).toContain('`api-report` skill');
  });

  it('keeps Allure HTML report commands in api-report as the single source of truth', () => {
    expect(apiReportSkill).toContain('allure generate ./allure-results -o ./allure-report --clean');
    expect(apiReportSkill).toContain('allure.cmd generate ./allure-results -o ./allure-report --clean');
    expect(apiReportSkill).toContain('allure open ./allure-report -p 8080');
    expect(apiReportSkill).toContain('allure.cmd open ./allure-report -p 8080');
    expect(apiReportSkill).not.toContain('-p 8088');

    expect(uiSkill).toContain('读取 `api-report` skill');
    expect(uiSkill).not.toContain('allure generate ./allure-results');
    expect(uiSkill).not.toContain('allure open ./allure-report');
    expect(uiSkill).not.toContain('-p 8088');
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

  it('UI Playwright skill defines the <skill_dir> placeholder before command examples', () => {
    const definitionIndex = indexOfRequired(
      uiSkill,
      '`<skill_dir>` = 当前 `ui-playwright-test` skill 根目录'
    );
    expect(definitionIndex).toBeLessThan(
      indexOfRequired(uiSkill, 'python <skill_dir>/lib/env_check.py')
    );
  });

  it('UI validation strategy avoids nonexistent Playwright expect matchers', () => {
    expect(uiValidationStrategySkill).not.toContain('to_have_count_greater_than');
    expect(uiValidationStrategySkill).toContain('assert rows.count() > 0');
  });

  it('UI validation strategy delegates specialist domains to specialist skills', () => {
    expect(uiValidationStrategySkill).toContain(
      '表单输入限制 / 边界值策略以 `ui-boundary-validation` skill 为唯一事实源'
    );
    expect(uiValidationStrategySkill).toContain(
      '异常响应路由：4xx/5xx、断网、超时、空状态、降级渲染统一转入 `ui-exception-handling` skill'
    );
    expect(uiValidationStrategySkill).toContain(
      '响应式布局、多视口、跨浏览器、DPR、字体、移动端触屏和视觉回归策略以 `ui-compatibility-test` skill 为唯一事实源'
    );
    expect(uiValidationStrategySkill).not.toContain('test_textarea_length_limit');
    expect(uiValidationStrategySkill).not.toContain('test_500_shows_friendly_error');
    expect(uiValidationStrategySkill).not.toContain('test_responsive_navigation');
    expect(uiSkill).not.toContain('`ui-validation-strategy` skill 全文');
  });

  it('routes UI resource creation and mobile compatibility to specialist skills', () => {
    const oldResourceCreationRoute = [
      '功能为**资源创建**（提交、新建、下单） | 接口侧 `api-idempotency` skill 流水幂等 + UI 侧 ',
      '`ui-validation-strategy` skill 第六节',
    ].join('');
    const oldResponsiveRoute = [
      '功能含**响应式 / 多视口要求** | ',
      '`ui-validation-strategy` skill 第七节',
    ].join('');

    expect(fnSkill).toContain(
      '功能为**资源创建**（提交、新建、下单） | 接口侧 `api-idempotency` skill 流水幂等 + UI 侧 `ui-concurrency-test` skill 第一节（防双击防重，请求计数=1）'
    );
    expect(fnSkill).toContain(
      '功能涉及**状态流转**（审批、订单、流程） | 接口侧 `api-idempotency` skill 状态幂等 + UI 侧 `ui-concurrency-test` skill 第一节（快速点击防重）'
    );
    expect(fnSkill).toContain(
      '功能含**响应式 / 多视口要求** | `ui-compatibility-test` skill 全文'
    );
    expect(fnSkill).not.toContain(oldResourceCreationRoute);
    expect(fnSkill).not.toContain(oldResponsiveRoute);

    expect(uiSkill).toContain('## §14. 移动 Web 执行接线');
    expect(uiSkill).toContain(
      '移动端触屏、横竖屏、软键盘、DPR、浏览器矩阵和视觉断言策略以 `ui-compatibility-test` skill 为唯一事实源'
    );
    expect(uiSkill).not.toContain('## §14. 移动 Web 配置');
  });

  it('UI Playwright skill section numbering is continuous', () => {
    const sectionNumbers = [...uiSkill.matchAll(/^## §(\d+)\./gm)].map((match) => Number(match[1]));
    expect(sectionNumbers).toEqual(Array.from({ length: sectionNumbers.length }, (_, index) => index + 1));

    const subsectionNumbersBySection = new Map<number, number[]>();
    for (const match of uiSkill.matchAll(/^### (\d+)\.(\d+)\s/gm)) {
      const section = Number(match[1]);
      const subsection = Number(match[2]);
      subsectionNumbersBySection.set(section, [
        ...(subsectionNumbersBySection.get(section) ?? []),
        subsection,
      ]);
    }

    for (const [section, subsectionNumbers] of subsectionNumbersBySection) {
      expect(sectionNumbers).toContain(section);
      expect(subsectionNumbers).toEqual(
        Array.from({ length: subsectionNumbers.length }, (_, index) => index + 1)
      );
    }
  });

  it('does not present skill names as slash commands', () => {
    const pseudoSlashSkill = new RegExp(
      `(?<![A-Za-z0-9_.-])/(?:${skillNames.join('|')})\\b`,
      'g'
    );
    const offenders = collectTextFiles(ROOT)
      .flatMap((file) => {
        const content = readFileSync(file, 'utf-8');
        const matches = [...content.matchAll(pseudoSlashSkill)].map((match) => match[0]);
        return matches.map((match) => `${path.relative(ROOT, file)}: ${match}`);
      });

    expect(offenders).toEqual([]);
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
