/**
 * Skill Template Workflow Modules
 */
import type { SkillTemplate, CommandTemplate } from '../types.js';

const APPLY_INSTRUCTIONS = `执行 TestSpec 变更中的接口用例和 UI 用例，并分析执行结果。

**输入**：可选变更名称。未提供时，只有在上下文明确或仅有一个 active change 时才自动选择；否则让用户选择。

**步骤**

1. **选择变更**

   有名称则直接使用；没有名称时运行：

   \`\`\`bash
   testspec list --json
   \`\`\`

   让用户选择要执行的变更。开始前说明："使用变更：<name>"。

2. **检查状态**

   \`\`\`bash
   testspec status --change "<name>" --json
   \`\`\`

   确认 \`analysis\`、\`function_case\`、\`ui_case\`、\`api_case\`、\`tasks\` 是否齐全。

3. **读取执行指令**

   \`\`\`bash
   testspec instructions apply --change "<name>" --json
   \`\`\`

   读取 \`contextFiles\`、任务进度和动态执行说明。

   - 如果 \`state: "blocked"\`，说明缺失产物并建议 \`/tpsx:continue\`。
   - 如果 \`state: "all_done"\`，说明可复核后归档。
   - 其他情况继续执行。

4. **读取上下文文件**

   默认 schema 下重点读取：
   - \`analysis.md\`
   - \`test_plan.md\`
   - \`specs/function_case/spec.md\`
   - \`specs/ui_case/spec.md\`
   - \`specs/api_case/spec.md\`
   - \`tasks.md\`
   - \`function_case/<一级模块>/<二级子模块>.md\` 功能用例脑图
   - \`ui_case/<一级模块>/<二级子模块>.md\` UI 用例规范文档
   - \`api_case/<一级模块>/<二级子模块>.md\` 接口执行用例

5. **逐项执行任务**

   对每个未完成任务：
   - 说明正在执行的任务。
   - 接口用例由模型临时编写接口调用或使用现有 HTTP 调试工具执行。
   - UI 用例由模型调用 Playwright 工具即时操作浏览器执行。
   - 分析执行结果，区分临时执行问题、环境问题、数据问题、产品缺陷和待确认问题。
   - 记录关键证据：请求响应、日志、数据库验证结论、UI 页面、元素、截图、缺陷信息。
   - 如果发现已有项目用例需要更新，更新原文件，禁止重复新增。
   - 完成后把 \`tasks.md\` 中对应项从 \`- [ ]\` 改为 \`- [x]\`。

6. **暂停条件**

   遇到以下情况暂停并说明缺口：
   - 缺少环境、角色权限、数据、依赖服务、接口访问方式、页面路径或 Playwright 工具能力。
   - 用例失败且需要产品/研发确认。
   - 任务描述不清。
   - 缺陷或阻塞导致无法可靠验证。

**输出**

结束时说明：
- 本轮完成的任务
- 总进度
- 接口用例执行结论
- UI 用例执行结论
- 失败用例、缺陷、阻塞或待确认项
- 全部完成时提示可复核并用 \`/tpsx:archive\` 归档

**约束**

- 先读测试分析、测试计划、功能用例、UI 用例和接口用例，再执行。
- 执行、结果分析、调试、复测、检查都要有依据。
- 不把未执行的用例标记为完成。
- 功能用例不生成 CSV；如发现 CSV 输出要求，以当前 TestSpec 规范为准忽略。
- 功能用例相关内容遵循 \`gen-req-test-cases\` 技能规范。
- UI 用例相关内容遵循 \`ui-playwright-test\` 技能规范。
- 接口用例相关内容遵循 \`api-test-case-generator\` 技能规范。
- 不生成、不更新、不沉淀 UI/API 执行脚本。`;

export function getApplyChangeSkillTemplate(): SkillTemplate {
  return {
    name: 'testspec-apply-change',
    description: '执行接口用例和 UI 用例，分析结果、调试、复测和检查 TestSpec 测试任务。',
    instructions: APPLY_INSTRUCTIONS,
    license: 'MIT',
    compatibility: 'Requires testspec CLI.',
    metadata: { author: 'testspec', version: '1.0' },
  };
}

export function getTpsxApplyCommandTemplate(): CommandTemplate {
  return {
    name: 'TPSX: Apply',
    description: '执行接口用例和UI用例，并分析结果',
    category: 'Workflow',
    tags: ['workflow', 'artifacts', 'testing'],
    content: APPLY_INSTRUCTIONS.replace(
      '**输入**：可选变更名称。未提供时，只有在上下文明确或仅有一个 active change 时才自动选择；否则让用户选择。',
      '**输入**：`/tpsx:apply` 后面可跟变更名称，例如 `/tpsx:apply payment-callback-test`。未提供时，只有在上下文明确或仅有一个 active change 时才自动选择；否则让用户选择。'
    ),
  };
}
