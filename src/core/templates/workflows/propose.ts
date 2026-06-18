/**
 * Skill Template Workflow Modules
 */
import type { SkillTemplate, CommandTemplate } from '../types.js';

const PROPOSE_INSTRUCTIONS = `创建新的 TestSpec 测试变更，并一次性生成测试分析、测试计划、功能用例、UI 自动化用例关联、接口自动化用例和执行任务。

将生成以下产物：
- \`analysis.md\`：测试分析，基于用户输入和文档拆解测试范围、风险、测试点和优先级。
- \`test_plan.md\`：测试计划，列出本次测试需要涉及的系统、模块、页面、接口、环境、数据和完成标准。
- \`specs/function_case/spec.md\`：功能用例追踪规范；最终 Markdown 脑图同步写入 \`function_case/<一级模块>/<二级子模块>.md\`。
- \`specs/ui_case/spec.md\`：UI 自动化用例映射；UI 用例在 UI 平台或项目 UI 自动化工具中创建，并把 UI 用例 ID 回写到功能用例。
- \`specs/api_case/spec.md\`：接口自动化用例追踪规范；接口自动化用例或设计同步写入 \`api_case/<一级模块>/<二级子模块>.md\`。
- \`tasks.md\`：接口自动化和 UI 自动化执行、结果分析、调试、复测和检查任务。

完成后使用 \`/tpsx:apply\` 执行接口自动化和 UI 自动化并分析结果。

---

**输入**：变更名称（kebab-case）或需要测试/分析/验证的业务说明或测试目标。

**步骤**

1. **确认测试目标**

   如果输入不清晰，询问：
   > "需要为哪个项目、功能、接口或变更生成测试分析、测试计划和自动化用例？"

   根据描述生成 kebab-case 名称，例如 "订单支付回调用例" -> \`order-payment-callback-test\`。

2. **创建变更目录**

   \`\`\`bash
   testspec new change "<name>"
   \`\`\`

   目录位于 \`testspec/changes/<name>/\`，默认 schema 为 \`testspec\`。

3. **读取产物顺序**

   \`\`\`bash
   testspec status --change "<name>" --json
   \`\`\`

   默认依赖顺序是：
   \`analysis -> function_case/api_case -> ui_case -> tasks\`。

   注意：
   - 所有步骤都依赖第一步测试分析。
   - UI 用例生成依赖功能用例生成。

3.5 **专项测试识别（强制）**

   在生成 \`analysis.md\` 时必须完成"专项测试覆盖识别"双表：
   - **接口侧**：为每个本次涉及的接口打勾（边界值/格式/空值/枚举/安全/组合/分页/兼容性/幂等），来源 \`api-test-case-generator\` skill 路由表。
   - **UI 侧**：为每个本次涉及的页面/组件打勾（边界/并发/异常/权限/兼容/通用），来源 \`ui-playwright-test\` skill 路由表。

   未完成此双表 → 后续 \`gen-req-test-cases\` skill / \`api-test-case-generator\` skill / \`ui-playwright-test\` skill 在生成阶段会触发"专项标签预查"硬门禁，停止生成。

4. **按顺序生成产物**

   对每个 \`ready\` 的 artifact 执行：

   \`\`\`bash
   testspec instructions <artifact-id> --change "<name>" --json
   \`\`\`

   按返回的 \`template\`、\`instruction\`、\`outputPath\` 写入文件。

   生成用例时必须先查：
   - 项目已有功能用例、接口自动化用例、UI 自动化用例和测试文档
   - \`function_case/<一级模块>/<二级子模块>.md\`
   - \`api_case/<一级模块>/<二级子模块>.md\`
   - \`ui_case/<一级模块>/<二级子模块>.md\`
   - 项目根单一全局 \`.case-index.json\`
   - \`testspec/specs/function_case/spec.md\`
   - \`testspec/specs/ui_case/spec.md\`
   - \`testspec/specs/api_case/spec.md\`

   有匹配用例时在原有基础上修改/新增；没有时再新增。

5. **展示最终状态**

   \`\`\`bash
   testspec status --change "<name>"
   \`\`\`

**输出**

完成后简要说明：
- 变更名称和目录
- 测试分析和测试计划写入的位置
- 功能用例 Markdown 脑图位置
- UI 自动化用例映射和功能用例回写情况
- 接口自动化用例位置
- 下一步：运行 \`/tpsx:apply\` 执行接口自动化、UI 自动化并分析结果

**约束**

- 不跳过测试分析；所有后续步骤必须以 \`analysis.md\` 和 \`test_plan.md\` 为依据。
- \`analysis.md\` 必须包含"专项测试覆盖识别"双表（接口侧 + UI 侧），否则后续用例生成会被门禁阻断。
- 用例生成时若总数超过单 agent 上限（接口 >20 / UI >10 / 功能 >30 或一级模块 ≥2），主 agent 必须按一级模块拆分子 agent，参见对应 skill 的"多 Agent 拆分策略"章节。
- 功能用例只根据测试分析和测试计划生成，不创建额外分析文件。
- 功能用例不生成 CSV，只生成 Markdown 脑图。
- UI 用例必须关联功能用例，并回写 UI 用例 ID；没有平台权限或工具不可用时不得伪造 ID。
- 接口自动化用例根据测试分析和用户提供的接口文档生成。
- 测试分析归档时只归档测试分析和测试计划。
- 功能用例遵循 \`gen-req-test-cases\` 技能规范。
- UI 用例遵循 \`ui-playwright-test\` 技能规范。
- 接口用例遵循 \`api-test-case-generator\` 技能规范。
- 不把 \`<context>\`、\`<rules>\`、\`<project_context>\` 原样写入产物。`;

export function getTpsxProposeSkillTemplate(): SkillTemplate {
  return {
    name: 'testspec-propose',
    description: '创建 TestSpec 测试变更，并一次性生成测试分析、测试计划、功能用例、UI 自动化关联、接口自动化用例和执行任务。',
    instructions: PROPOSE_INSTRUCTIONS,
    license: 'MIT',
    compatibility: 'Requires testspec CLI.',
    metadata: { author: 'testspec', version: '1.0' },
  };
}

export function getTpsxProposeCommandTemplate(): CommandTemplate {
  return {
    name: 'TPSX: Propose',
    description: '生成测试分析、测试计划、功能用例、UI自动化关联、接口自动化用例和执行任务',
    category: 'Workflow',
    tags: ['workflow', 'artifacts', 'testing'],
    content: PROPOSE_INSTRUCTIONS.replace(
      '**输入**：变更名称（kebab-case）或需要测试/分析/验证的业务说明或测试目标。',
      '**输入**：`/tpsx:propose` 后面的参数是变更名称（kebab-case）或需要测试/分析/验证的业务说明或测试目标。'
    ),
  };
}
