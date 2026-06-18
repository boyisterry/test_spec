/**
 * /tpsx:archive-knowledge slash command
 *
 * Manually triggers the `knowledge-archive` skill to extract business
 * knowledge from completed (or user-selected) changes into the project-root
 * `knowledge/` graph. The slash command is a thin orchestration shell — the
 * actual 5-step workflow (输入归集 → 候选抽取 → 比对去重 → 强制人工确认 →
 * 写入索引图谱) lives in the `knowledge-archive` SKILL.md.
 */
import type { CommandTemplate } from '../types.js';

const ARCHIVE_KNOWLEDGE_INSTRUCTIONS = `从已完成的（或用户指定的）TestSpec change 产物中抽取业务知识，沉淀到项目根目录的 \`knowledge/\` 知识图谱。

执行时**必须委托给 \`knowledge-archive\` skill**，严格遵循其 5 步流程；本命令只负责解析参数、定位归档范围。

---

## 输入参数

支持以下三种调用形式（若用户输入不带参数，先列范围让其选）：

| 形式 | 含义 |
|------|------|
| \`/tpsx:archive-knowledge\` | 不带参数 → 列出 \`testspec/changes/\` 下所有 change 及其状态，让用户选择归档范围 |
| \`/tpsx:archive-knowledge --change=<id>\` | 仅归档该 change |
| \`/tpsx:archive-knowledge --change=<id1> --change=<id2>\` | 显式列举多个 change（按创建时间顺序逐一归档） |
| \`/tpsx:archive-knowledge --completed-only\` | 归档所有 \`testspec/changes/<id>/\` 中状态为 \`archived\` 或 \`applied\` 的 change |

> 同义触发：用户用中文说"归档知识 / 沉淀业务 / 总结业务到知识库 / 把这次测试沉淀进知识图谱"也走本命令。

---

## 执行步骤

1. **解析归档范围**

   - 不带参数 → 运行 \`testspec list --json\`（或读取 \`testspec/changes/\` 目录），输出 change 清单与状态，等用户回复要归档哪些 / 全部已完成 / 取消。
   - \`--change=<id>\` → 验证该 change 目录存在；不存在则报错并退出。
   - \`--completed-only\` → 列出当前所有满足 archived/applied 的 change，先输出归档摘要让用户确认再继续。

2. **委托给 \`knowledge-archive\` skill**

   把已确定的归档范围作为输入，调用 \`knowledge-archive\` skill。该 skill 会按以下 5 步执行：

   \`\`\`
   [1] 输入归集 → [2] 候选抽取 → [3] 比对去重 → [4] 【硬门禁｜必须做】强制人工确认 → [5] 写入 + 索引 + 图谱
   \`\`\`

   关键安全阀（来自 SKILL.md，必须严格遵守）：

   - **【硬门禁｜禁止做】禁止静默写入**：所有 NEW/UPDATE/CONFLICT 候选必须经用户逐项确认/修改/跳过才入库。
   - **【硬门禁｜必须做】冲突当场裁决**：CONFLICT 用户必须选 [A]/[B]/[C]/[D] 任一，否则**整体终止**本次归档（不写入任何条目）。
   - **多 change 顺序归档**：用户指定多个 change 时，按创建时间顺序逐一归档，每个 change 独立走 5 步流程。
   - **凭据脱敏**：归档过程中遇到的凭据 / token 一律脱敏为 \`***\`。

3. **写入位置**

   所有节点写入项目根目录下的 \`knowledge/\` 子目录（与 \`function_case/\` / \`api_case/\` 同级）：

   \`\`\`
   knowledge/
     KNOWLEDGE.md          # 入口索引（按 type 分组，每条一行）
     domains/              # 业务域
     entities/             # 业务实体
     fields/               # 字段语义
     state-machines/       # 状态机
     processes/            # 业务流程
     rules/                # 业务规则
     contracts/            # 接口契约
     risks/                # 风险点
     terms/                # 术语
     lessons/              # 经验教训
     _graph/graph.mmd      # 关系总图
   \`\`\`

   > 旧版本曾把本目录放在 \`.claude/knowledge/\`，\`testspec init\` / \`testspec update\` 已自动迁移。

4. **输出归档报告**

   归档结束后输出：本次范围、新增 X 条、更新 Y 条、冲突裁决 Z 条、用户跳过 W 条、总节点数、命中本次的 change-id 清单。

---

## 与其他流程的衔接

- **change 完成后建议触发**：\`/tpsx:apply\` / \`/tpsx:archive\` 完成后，本命令是天然的下一步，把本次产物提炼为可复用知识。
- **用例生成时反向消费**：后续 \`gen-req-test-cases\` / \`api-test-case-generator\` / \`ui-playwright-test\` 在前置信息核查阶段会**反向读取** \`knowledge/\`，自动填入已沉淀的业务规则 / 字段约束 / 教训 / 风险，避免重复向用户确认。

---

## 守则

- **不要绕开 \`knowledge-archive\` skill 直接写文件**：所有节点必须走 skill 的 5 步流程，特别是第 4 步用户确认门禁。
- **不要扩大归档范围**：只沉淀本次范围内 change 真正使用 / 违反 / 出 bug 的部分；想"补全图谱"请用户单独发起 change。
- **不要混淆 \`.claude/memory/\`**：knowledge = 业务记忆（团队共享，入 git）；\`.claude/memory/\` = AI 工作方式记忆（工具私有）。
- **不要静默处理冲突**：任何 \`status: conflict\` 必须当场让用户裁决，禁止自动选 [A]/[B]/[C]/[D]。
`;

export function getTpsxArchiveKnowledgeCommandTemplate(): CommandTemplate {
  return {
    name: 'TPSX: Archive Knowledge',
    description: '将已完成 change 的业务知识沉淀到项目根目录 knowledge/ 图谱（委托 knowledge-archive skill）',
    category: 'Knowledge',
    tags: ['workflow', 'knowledge', 'archive'],
    content: ARCHIVE_KNOWLEDGE_INSTRUCTIONS,
  };
}
