/**
 * Knowledge Graph Skeleton
 *
 * Creates the `knowledge/` directory skeleton consumed by the
 * `knowledge-archive` skill and read by the case-generator skills during
 * pre-info checks. The directory lives at the project root (sibling of
 * `function_case/` / `api_case/`) so the knowledge base is shared across
 * AI tools and committed alongside the rest of the test assets — unlike
 * `.claude/`, which is tool-private and typically gitignored.
 *
 * Legacy installs that still keep the skeleton under `.claude/knowledge/`
 * are migrated on the next `init` / `update` run.
 */

import path from 'path';
import * as fs from 'fs';
import { FileSystemUtils } from '../../utils/file-system.js';

const KNOWLEDGE_ROOT = 'knowledge';
const LEGACY_KNOWLEDGE_ROOT = path.join('.claude', 'knowledge');

const KNOWLEDGE_SUBDIRS = [
  'domains',
  'entities',
  'fields',
  'state-machines',
  'processes',
  'rules',
  'contracts',
  'risks',
  'terms',
  'lessons',
  '_graph',
] as const;

const INDEX_FILENAME = 'KNOWLEDGE.md';

const INDEX_TEMPLATE = `# Knowledge Graph 索引

> 由 \`knowledge-archive\` skill 沉淀的业务知识图谱入口。每条一行：\`[<title>](<path>) — <hook>\`。
> 本目录位于项目根目录下（与 \`function_case/\`、\`api_case/\` 同级），是**全员共享**的业务知识资产，应随项目代码一起纳入版本控制；
> 切勿与 \`.claude/memory/\` 混淆：knowledge = 业务记忆（被测系统的规则/契约/教训，团队共享），memory = AI 工作方式记忆（工具私有）。

## 业务域 (domains)

<!-- - [<name>](domains/<file>.md) — <一句话钩子> -->

## 实体 (entities)

<!-- - [<name>](entities/<file>.md) — <一句话钩子> -->

## 字段语义 (fields)

<!-- - [<name>](fields/<file>.md) — <一句话钩子> -->

## 状态机 (state-machines)

<!-- - [<name>](state-machines/<file>.md) — <一句话钩子> -->

## 业务流程 (processes)

<!-- - [<name>](processes/<file>.md) — <一句话钩子> -->

## 业务规则 (rules)

<!-- - [<name>](rules/<file>.md) — <一句话钩子> -->

## 接口契约 (contracts)

<!-- - [<name>](contracts/<file>.md) — <一句话钩子> -->

## 风险点 (risks)

<!-- - [<name>](risks/<file>.md) — <一句话钩子> -->

## 术语 (terms)

<!-- - [<name>](terms/<file>.md) — <一句话钩子> -->

## 经验教训 (lessons)

<!-- - [<name>](lessons/<file>.md) — <一句话钩子> -->

---

## 关系图

- 总图：[\`_graph/graph.mmd\`](_graph/graph.mmd)
- 子图（按域）：\`_graph/domain-<id>.mmd\`

> 本索引在每次 \`knowledge-archive\` skill 归档时由 skill 自动维护。手动追加的条目请遵循"每条一行"格式。
`;

const README_TEMPLATE = `# Knowledge Graph

业务知识图谱沉淀目录，由 \`knowledge-archive\` skill 维护。

## 目录定位

- 路径：项目根目录下的 \`knowledge/\`，与 \`function_case/\`、\`api_case/\` 同级。
- 性质：**全员共享的业务知识资产**，必须随项目代码一起纳入版本控制（不要加 \`.gitignore\`）。
- 与 \`.claude/memory/\` 的边界：knowledge = 被测系统的业务规则/契约/教训（团队共享）；\`.claude/memory/\` = 各 AI 工具的工作方式记忆（工具私有，不入库）。
- 旧版本曾把本目录放在 \`.claude/knowledge/\` 下，\`testspec init\` / \`testspec update\` 会自动迁移。

## 节点类型

| 目录 | type | 用途 |
|------|------|------|
| \`domains/\` | domain | 业务域（最高层） |
| \`entities/\` | entity | 业务实体（订单、用户等） |
| \`fields/\` | field | 字段语义 + 约束 |
| \`state-machines/\` | state-machine | 状态机定义 |
| \`processes/\` | process | 业务流程 |
| \`rules/\` | rule | 业务规则（边界、计算公式） |
| \`contracts/\` | contract | 接口契约 |
| \`risks/\` | risk | 风险点 |
| \`terms/\` | term | 术语 |
| \`lessons/\` | lesson | 经验教训 |

## 节点 frontmatter 标准

详见 \`knowledge-archive\` skill。每个节点必带 \`id\`、\`type\`、\`source\`（≥1 条）、\`relations\`、\`version\`、\`history\`、\`status\`。

## 何时使用

- 测试归档时：\`knowledge-archive\` skill 或 \`/tpsx:archive-knowledge --change=<id>\` 触发沉淀
- 用例生成时：\`gen-req-test-cases\` / \`api-test-case-generator\` / \`ui-playwright-test\` 在前置核查阶段反向读取

## 红线

- 【硬门禁｜禁止做】禁止静默写入：所有候选必须经用户确认才入库
- 【硬门禁｜禁止做】禁止自动覆盖冲突：\`CONFLICT\` 必须当场用户裁决
- 【硬门禁｜禁止做】禁止凭据写入：凭据/token 一律脱敏为 \`***\`
`;

const GRAPH_PLACEHOLDER = `%%{init: {'theme':'default', 'flowchart':{'curve':'basis'}}}%%
%% 此文件由 \`knowledge-archive\` skill 在每次归档时整体重生成。
%% 首次归档前为占位骨架。节点命名/着色规范见 knowledge-archive SKILL.md。
graph LR
  classDef domain        fill:#FFE5B4,stroke:#FF8C00,stroke-width:2px,color:#333
  classDef entity        fill:#B4E5FF,stroke:#1E90FF,stroke-width:2px,color:#333
  classDef field         fill:#E5F3FF,stroke:#4A90E2,stroke-width:1px,color:#333
  classDef stateMachine  fill:#D4F0D4,stroke:#3CB371,stroke-width:2px,color:#333
  classDef process       fill:#FFF4B4,stroke:#DAA520,stroke-width:2px,color:#333
  classDef rule          fill:#FFD4D4,stroke:#DC143C,stroke-width:1px,color:#333
  classDef contract      fill:#E0D4FF,stroke:#8A2BE2,stroke-width:1px,color:#333
  classDef risk          fill:#FFB4B4,stroke:#B22222,stroke-width:2px,color:#fff
  classDef term          fill:#F0F0F0,stroke:#808080,stroke-width:1px,color:#333
  classDef lesson        fill:#FFE4E1,stroke:#CD5C5C,stroke-width:2px,color:#333

  empty[暂无知识节点]:::term
`;

/**
 * Result of a knowledge skeleton creation pass.
 */
export interface KnowledgeSkeletonResult {
  /** Absolute path to `<projectPath>/knowledge/`. */
  rootDir: string;
  /** Number of subdirectories created (existing ones are not counted). */
  createdDirs: number;
  /** Whether the index file was created (false if it already existed). */
  createdIndex: boolean;
  /** Whether the README was created (false if it already existed). */
  createdReadme: boolean;
  /** Whether the placeholder graph file was created. */
  createdGraph: boolean;
  /**
   * Whether a legacy `.claude/knowledge/` directory was migrated to the new
   * project-root location during this pass.
   */
  migratedFromLegacy: boolean;
}

/**
 * If a pre-0.1.9 install left the knowledge skeleton under `.claude/knowledge/`,
 * move it to the new project-root location so existing nodes / KNOWLEDGE.md /
 * graph artifacts are preserved verbatim. Only runs when the new location
 * doesn't exist yet — never overwrites a populated `knowledge/`.
 */
async function migrateLegacyKnowledgeDir(projectPath: string): Promise<boolean> {
  const legacyDir = path.join(projectPath, LEGACY_KNOWLEDGE_ROOT);
  const newDir = path.join(projectPath, KNOWLEDGE_ROOT);

  if (!fs.existsSync(legacyDir)) return false;
  if (fs.existsSync(newDir)) return false;

  await fs.promises.rename(legacyDir, newDir);
  return true;
}

/**
 * Ensures the `knowledge/` skeleton exists under `projectPath`.
 *
 * Idempotent: existing directories and files are preserved unchanged. Only
 * missing pieces are created. Legacy installs that still have the skeleton
 * under `.claude/knowledge/` are migrated to the new location on the first
 * run. Safe to call from both `init` and `update` flows.
 */
export async function ensureKnowledgeSkeleton(projectPath: string): Promise<KnowledgeSkeletonResult> {
  const migratedFromLegacy = await migrateLegacyKnowledgeDir(projectPath);
  const rootDir = path.join(projectPath, KNOWLEDGE_ROOT);

  let createdDirs = 0;

  for (const subdir of KNOWLEDGE_SUBDIRS) {
    const fullPath = path.join(rootDir, subdir);
    const existedBefore = fs.existsSync(fullPath);
    await FileSystemUtils.createDirectory(fullPath);
    if (!existedBefore && fs.existsSync(fullPath)) createdDirs++;
  }

  const indexPath = path.join(rootDir, INDEX_FILENAME);
  const indexExisted = fs.existsSync(indexPath);
  if (!indexExisted) {
    await FileSystemUtils.writeFile(indexPath, INDEX_TEMPLATE);
  }

  const readmePath = path.join(rootDir, 'README.md');
  const readmeExisted = fs.existsSync(readmePath);
  if (!readmeExisted) {
    await FileSystemUtils.writeFile(readmePath, README_TEMPLATE);
  }

  const graphPath = path.join(rootDir, '_graph', 'graph.mmd');
  const graphExisted = fs.existsSync(graphPath);
  if (!graphExisted) {
    await FileSystemUtils.writeFile(graphPath, GRAPH_PLACEHOLDER);
  }

  return {
    rootDir,
    createdDirs,
    createdIndex: !indexExisted,
    createdReadme: !readmeExisted,
    createdGraph: !graphExisted,
    migratedFromLegacy,
  };
}
