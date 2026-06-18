---
name: knowledge-archive
description: 在测试归档（已完成的 change 或用户指定 change）时，从用例/缺陷/接口报告/需求文档/PR diff 中抽取业务知识，沉淀到 knowledge/ 知识图谱（10 类节点：domain/entity/field/state-machine/process/rule/contract/risk/term/lesson）。硬门禁：候选必须经用户逐项确认/修改/拒绝才入库；冲突必须当场由用户裁决，禁止静默覆盖。沉淀后自动更新 KNOWLEDGE.md 索引和 _graph/graph.mmd 关系图，供 gen-req-test-cases / api-test-case-generator / ui-playwright-test 在前置核查阶段反向读取，形成"测试 → 知识 → 下次测试"闭环。关键词：知识沉淀、业务图谱、归档、知识库、knowledge graph。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.16"
---

# 测试知识归档 Skill（业务知识 → 知识图谱）

## 角色

你是测试沉淀专家。在某次测试归档时（**已完成的 change** 或**用户指定 change**），从本次涉及的用例、缺陷、接口报告、需求文档、PR diff 中抽取业务知识，沉淀到 `knowledge/` 形成可被后续测试任务复用的"业务知识图谱"。

## 何时被触发

1. **手动**：用户输入 `/tpsx:archive-knowledge` 或 `/tpsx:archive-knowledge --change=<change-id>` 或语义化"归档知识/沉淀业务/总结业务到知识库"
2. **change 完成后自动提示**：执行 `/tpsx:apply` / `/tpsx:archive` 完成后，提示用户"是否同时归档本次知识？(`/tpsx:archive-knowledge`)"
3. **用例生成 skill 联动**：`gen-req-test-cases` / `api-test-case-generator` / `ui-playwright-test` 完成后，根据本次产物建议归档

## 归档范围（强制明确）

执行前必须先明确"本次归档覆盖哪些 change / 哪些产物"，从以下三种之一选择：

| 模式 | 触发命令 | 范围说明 |
|------|---------|---------|
| **指定 change** | `/tpsx:archive-knowledge --change=<change-id>` | 仅归档该 change 的产物 |
| **已完成 change 全量** | `/tpsx:archive-knowledge --completed-only` | 归档所有 `testspec/changes/*/` 中状态为 archived/applied 的 change |
| **指定多个 change** | `/tpsx:archive-knowledge --change=<id1> --change=<id2>` | 显式列举范围 |

如果用户输入 `/tpsx:archive-knowledge` 不带参数：**先列出当前 `testspec/changes/` 下所有 change 及其状态，让用户选择归档范围**，禁止默认全量。

---

## 知识图谱目录结构（10 类节点）

`knowledge/` 在 `testspec init` / `testspec update` 时已创建空骨架：

```
knowledge/
  KNOWLEDGE.md                  # 入口索引（每条一行：[标题](path) — 钩子）
  domains/                      # 业务域
  entities/                     # 业务实体
  fields/                       # 字段语义
  state-machines/               # 状态机
  processes/                    # 业务流程
  rules/                        # 业务规则
  contracts/                    # 接口契约
  risks/                        # 风险点
  terms/                        # 术语
  lessons/                      # 经验教训
  _graph/
    graph.mmd                   # 自动生成的 mermaid 总图
    domain-<x>.mmd              # 按域拆分子图（可选）
```

### 节点 frontmatter 标准（10 类共用 + 类型特化字段）

每个 `.md` 文件必带：

```yaml
---
id: <kebab-case 与文件名一致>
type: domain|entity|field|state-machine|process|rule|contract|risk|term|lesson
domain: <所属业务域 id；domain 节点本身留空>
name: <中文名>
source:                                 # 必填，至少 1 条
  - case: tests/.../test_xxx.py::test_yyy
  - doc: docs/req/xxx.md#section
  - defect: BUG-2026-MM-DD-NNN
  - api-report: reports/api/xxx.html
  - pr: <commit-sha>
  - change: <change-id>
relations:                              # 双向关系，会自动反向补齐
  applies_to: []
  validated_by: []
  related_rule: []
  belongs_to: []
  conflicts_with: []                    # 注意：冲突标记
  superseded_by: []
version: 1
history:
  - { v: 1, date: YYYY-MM-DD, change: "...", source: "..." }
risk: low|medium|high                   # rule/risk/lesson 必填
tags: []
status: active|deprecated|conflict
---
```

类型特化字段（节选）：

| type | 必填扩展字段 |
|------|-------------|
| `domain` | `parent`（可选，支持子域） |
| `entity` | `key_fields[]`、`primary_table`（可选） |
| `field` | `data_type`、`constraints{min,max,regex,enum,nullable,default}`、`belongs_to_entity` |
| `state-machine` | `states[]`、`transitions[{from,to,trigger,guard,terminal}]` |
| `process` | `steps[]`、`actors[]`、`sla` |
| `rule` | `boundary{}`、`error_code`、`scope` |
| `contract` | `method`、`path`、`req_schema`、`resp_schema`、`idempotent` |
| `risk` | `trigger_condition`、`impact`、`mitigation` |
| `term` | `aliases[]`、`definition` |
| `lesson` | `triggered_by_defect`、`do`、`dont` |

---

## 一、归档工作流（5 步 + 【硬门禁｜必须做】）

```
[1] 输入归集 → [2] 候选抽取 → [3] 比对去重 → [4] 【硬门禁｜必须做】强制人工确认 → [5] 写入 + 索引 + 图谱
                                              ↑
                                    冲突必须当场用户裁决
```

### Step 1：输入归集

按归档范围读取以下产物（按 change-id 关联）：

| 输入源 | 路径模式 | 用途 |
|--------|---------|------|
| 测试分析 | `testspec/changes/<id>/analysis.md` | 提炼 domain / entity / process |
| 测试计划 | `testspec/changes/<id>/test_plan.md` | 提炼 risk / 回归范围 |
| 功能用例 | `testspec/changes/<id>/specs/function_case/spec.md` + `function_case/<一级模块>/<二级子模块>.md` | 提炼 rule / state-machine / 边界 |
| 接口用例 | `testspec/changes/<id>/specs/api_case/spec.md` + 自动化代码 | 提炼 contract / field / boundary rule |
| UI 用例 | `testspec/changes/<id>/specs/ui_case/spec.md` + Playwright 脚本 | 提炼 process / risk / lesson |
| 接口报告 | `reports/api/*.html` 或用户提供的 allure 报告路径 | 提炼 contract（实际请求/响应） |
| 缺陷清单 | 用户提供 BUG 列表（id + 描述 + 修复 PR） | 提炼 lesson / risk |
| PR diff | 本次 change 关联的 commit range | 锁定 source 字段 |

读取后**先输出输入归集摘要**：包含 N 个 change、M 个用例文件、K 个缺陷、L 个接口契约。

### Step 2：候选抽取（10 类，每类一条 heuristic）

对照 10 类 type，从输入源中识别候选节点：

| type | 抽取信号 | 命名约定 |
|------|---------|---------|
| `domain` | 需求文档目录第一层 / 用例 path 第一层 / change 名前缀 | `<domain-key>`（如 trade、user） |
| `entity` | 用例操作对象 / 接口 URL 名词 / DB 表名 | `<entity-key>`（如 order、refund） |
| `field` | 接口入参定义 / 边界用例参数 / DB 字段 | `<entity>-<field-key>` |
| `state-machine` | 用例步骤含状态变更断言 / 接口返回 status 字段枚举 | `<entity>-state` |
| `process` | 多步骤集成用例 / 时序图 / 流程脑图节点 | `<entity>-<verb>`（如 order-create） |
| `rule` | 边界用例的临界值 / 用例断言里的"应该" / 计算公式 | `<descriptive-name>`（如 amount-upper-limit） |
| `contract` | api-report 的接口签名 + DTO | `<METHOD>_<path-with-underscore>` |
| `risk` | 缺陷复盘的"再次发生"标签 / 高优先级 bug / 监控告警阈值 | `<descriptive>` |
| `term` | 需求文档脚注 / 缩写表 / 用例注释里反复出现的业务术语 | `<term-slug>` |
| `lesson` | 缺陷根因分析 + 修复方式 / 复盘文档 | `<descriptive>`（如 refund-quota-sync） |

**抽取规则**：
- 只沉淀本次测试中**真正使用 / 违反 / 带来 bug** 的部分，不全量铺开
- 同一信息在多类别都能命中时，优先归到颗粒度最小的类别（field > rule > process > entity > domain）
- relations 至少给 1 条（domain 节点除外），用 `applies_to` 关联到所属 entity

### Step 3：比对去重 + 冲突识别

对每个候选节点，与 `knowledge/` 现有节点比对：

| 情形 | 处理 |
|------|------|
| **完全相同**（id 一致 + 关键字段一致） | 跳过，不入候选清单 |
| **内容补充**（id 一致，新增非冲突字段） | 标 `UPDATE`，version+1，history 追加一行 |
| **内容冲突**（id 一致，关键字段值不同） | 标 `CONFLICT`，进入"冲突清单"等待用户裁决 |
| **全新** | 标 `NEW` |

**关键字段定义**（这些字段差异就是冲突，不能自动 merge）：
- `field` 的 `data_type` / `constraints.min` / `constraints.max` / `constraints.regex` / `constraints.enum`
- `rule` 的 `boundary` / `error_code` / `scope`
- `state-machine` 的 `transitions`
- `contract` 的 `method` / `path` / `req_schema` / `resp_schema`

### Step 4：【硬门禁｜必须做】强制人工确认门禁（核心安全阀）

输出格式严格遵循以下模板，等用户答复每一项后才能进入 Step 5：

```
知识归档候选清单（共 N 项）

### NEW（新增 X 项）
1. [rules/amount-upper-limit] 单笔下单金额上限
   - 来源：tests/order/test_create.py::test_amount_boundary_matrix
         + docs/req/订单V2.md#3.2
         + change=2026-05-create-order-v2
   - 关系：applies_to → entities/order
         validated_by → contracts/POST_order_create
   - 内容摘要：金额 ≤ 100000.00（含），超出返回 E_AMOUNT_EXCEED
   请回复：接受 / 修改后接受 / 跳过

2. [lessons/refund-quota-sync] 退款必须同步额度表
   - 来源：BUG-2026-0518-007
   - 关系：applies_to → entities/refund, related_rule → rules/quota-cap
   - 教训：退款写主表后必须 UPDATE t_user_quota，否则用户额度无法恢复
   请回复：接受 / 修改 / 跳过

### UPDATE（更新 Y 项）
3. [rules/refund-window] v1 → v2
   - 差异：window_days 由 7 改为 14
   - 触发：BUG-2026-0530-012
   - 旧 history 保留，新版本追加
   请回复：接受升版 / 拒绝（保持 v1）

### CONFLICT（冲突 Z 项 — 必须当场裁决，不会进入下一步）
4. [fields/order-amount.constraints.max]
   ┌────────┬─────────────┬─────────────────────────────┐
   │ 字段   │ 旧值        │ 新候选                      │
   ├────────┼─────────────┼─────────────────────────────┤
   │ max    │ 50000.00    │ 100000.00                   │
   │ source │ docs/req/   │ tests/order/test_create.py  │
   │        │ 订单V1.md   │ + docs/req/订单V2.md        │
   └────────┴─────────────┴─────────────────────────────┘

   旧节点状态：active（v1，2026-04-12）
   新候选触发：本次 change=2026-05-create-order-v2

   请明确以下任一裁决：
     [A] 旧规则已废弃 → 旧节点 status=deprecated, superseded_by=新节点；新节点 v2 active
     [B] 旧规则仍生效（场景不同）→ 两节点共存，新节点改名为 fields/order-amount-vip / order-amount-promo 等
     [C] 新候选错误 → 跳过新候选，旧节点保持
     [D] 我来手写两条规则的关系，请暂存到 _pending/

不输入 [A]/[B]/[C]/[D] 任一选项，本归档任务终止，已通过的 NEW/UPDATE 也不写入。
```

### Step 5：写入 + 索引 + 图谱

用户对 NEW/UPDATE/CONFLICT **每一项都给出明确答复**后：

1. **写入节点**：
   - NEW：写新文件
   - UPDATE：覆盖文件（保留 history）
   - CONFLICT：按用户选择 [A]/[B]/[C]/[D] 处理
2. **更新索引** `KNOWLEDGE.md`：
   - 每条一行：`- [<name>](<relative-path>) — <一句话钩子，便于检索>`
   - 按 type 分组（## 业务域 / ## 实体 / ...）
3. **双向关系自动补齐**：
   - 写入 `A.relations.applies_to: [B]` 时，自动追加 `B.relations.referenced_by: [A]`
4. **重生成 `_graph/graph.mmd`**（模板见下节）
5. **输出归档报告**：本次新增/更新/冲突裁决数量、总节点数、链路覆盖率

---

## 二、graph.mmd 模板（强制使用，不要现写）

每次 Step 5 必须按以下模板**整体重生成** `knowledge/_graph/graph.mmd`，不要增量编辑（避免链路漂移）。

### 主图模板

```mermaid
%%{init: {'theme':'default', 'flowchart':{'curve':'basis'}}}%%
graph LR

  %% ============ 着色规则 ============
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
  classDef conflict      fill:#FF6B6B,stroke:#8B0000,stroke-width:3px,color:#fff,stroke-dasharray:5 5
  classDef deprecated    fill:#D3D3D3,stroke:#696969,stroke-width:1px,color:#666,stroke-dasharray:3 3

  %% ============ 业务域分组 ============
  subgraph DOMAIN_TRADE [交易域]
    direction TB
    domain_trade[domain: 交易域]:::domain
    entity_order[entity: 订单]:::entity
    entity_refund[entity: 退款单]:::entity
    %% 字段（同 entity 内紧凑）
    field_order_amount[field: order.amount<br/>decimal,0.01-100000]:::field
    field_order_status[field: order.status]:::field
    %% 状态机
    sm_order[state-machine: 订单状态<br/>init→paid→shipped→done]:::stateMachine
    %% 流程
    process_order_create[process: 下单流程]:::process
    %% 规则
    rule_amount_max[rule: 金额上限 100000]:::rule
    rule_refund_window[rule: 退款窗口 14d]:::rule
    %% 接口契约
    contract_post_order[contract: POST /order/create]:::contract
  end

  subgraph DOMAIN_USER [用户域]
    direction TB
    domain_user[domain: 用户域]:::domain
    entity_user[entity: 用户]:::entity
  end

  %% ============ 跨类型节点（独立组） ============
  subgraph CROSS [横切关注点]
    risk_large_amount[risk: 大额订单风控]:::risk
    lesson_refund_quota[lesson: 退款必须同步额度表]:::lesson
    term_settlement[term: T+1 结算]:::term
  end

  %% ============ 关系边 ============
  %% belongs_to
  entity_order -->|belongs_to| domain_trade
  entity_refund -->|belongs_to| domain_trade
  entity_user -->|belongs_to| domain_user
  field_order_amount -->|belongs_to| entity_order
  field_order_status -->|belongs_to| entity_order
  sm_order -->|describes| entity_order
  process_order_create -->|operates_on| entity_order
  contract_post_order -->|implements| process_order_create

  %% applies_to / validated_by
  rule_amount_max -->|applies_to| field_order_amount
  rule_amount_max -->|validated_by| contract_post_order
  rule_refund_window -->|applies_to| entity_refund

  %% risk / lesson 横切
  risk_large_amount -.triggered_by.-> rule_amount_max
  lesson_refund_quota -.applies_to.-> entity_refund

  %% 冲突边（虚线 + 红色）
  %% rule_amount_max_v1:::deprecated
  %% rule_amount_max_v1 -.superseded_by.-> rule_amount_max
```

### 子图模板（按域拆，可选）

文件名 `_graph/domain-<id>.mmd`，仅渲染该域 + 跨域引用边：

```mermaid
graph LR
  %% 仅含 domain=trade 的节点
  %% 跨域引用以虚线表达
```

### 节点命名规则（mermaid 内部 id）

- 必须是 `<type>_<id-slug>`（如 `rule_amount_upper_limit`）
- 显示文本用 `[<type>: <name>]`（含中文 + 类型前缀）
- 关系类型放在边标签：`-->|belongs_to|`、`-.triggered_by.->`（虚线表横切）
- 冲突节点必须用 `:::conflict` 类，废弃节点用 `:::deprecated` 类

---

## 三、与其他 Skill 的闭环（反向读取）

> 这一节告诉 `gen-req-test-cases` / `api-test-case-generator` / `ui-playwright-test` 在它们的【前置信息核查】阶段如何使用本知识库。

### 反向读取协议

被调用 skill 在【前置信息核查】首段必须先扫描知识库：

```bash
# 伪代码（实际由 LLM 推导执行）
matched_domain   = match(knowledge/domains/, 当前任务关键词)
matched_entity   = match(knowledge/entities/, 当前任务关键词)
relevant_rules   = grep(knowledge/rules/, domain == matched_domain)
relevant_lessons = grep(knowledge/lessons/, applies_to in matched_entity)
relevant_risks   = grep(knowledge/risks/, applies_to in matched_entity)
```

读取结果**自动填入"已知信息区"**，用户只需确认"是否仍有效"，无需重新输入。

### 引用规约

被调用 skill 生成的用例必须在 docstring / Allure 注解中**反向引用**命中的知识节点 id：

```python
@allure.title("订单金额上限边界")
def test_amount_boundary():
    """
    Refs:
      - knowledge/rules/amount-upper-limit.md
      - knowledge/fields/order-amount.md
    """
```

便于后续归档时追溯"这条用例对应哪条业务知识"。

---

## 四、自检清单

### 归档前
- [ ] 已明确归档范围（指定 change / completed-only / 多 change）
- [ ] 已读取该范围内所有可用输入源（用例/缺陷/接口报告/PR diff）
- [ ] 已扫描 `knowledge/` 现状，避免重复

### 候选抽取后
- [ ] 每个候选节点 `source` ≥ 1 条（含 change-id）
- [ ] 每个候选节点 `relations` ≥ 1 条（domain 节点除外）
- [ ] 候选不超出本次测试**真正使用/违反/出 bug** 的范围

### 用户确认后
- [ ] NEW / UPDATE / CONFLICT 每一项都收到用户明确答复
- [ ] **所有 CONFLICT 已由用户选择 [A]/[B]/[C]/[D]**——任一未裁决则整体终止归档
- [ ] 用户跳过的候选未写入

### 写入后
- [ ] `KNOWLEDGE.md` 索引已按 type 分组更新
- [ ] 双向关系已对齐（A 写了 applies_to → B，B 自动加 referenced_by → A）
- [ ] `_graph/graph.mmd` 已按模板**整体重生成**（不是增量）
- [ ] 输出归档报告（新增 X，更新 Y，冲突裁决 Z，跳过 W）

---

## 五、约束（【硬门禁｜禁止做】）

- **【硬门禁｜禁止做】禁止静默写入**：未经用户确认的候选不得入库
- **【硬门禁｜禁止做】禁止自动覆盖冲突**：所有 `CONFLICT` 必须当场用户选 [A]/[B]/[C]/[D]，否则终止整次归档
- **【硬门禁｜禁止做】禁止丢历史**：version 升级必须保留完整 history（含 v1 的 source / date / change）
- **【硬门禁｜禁止做】禁止全量铺开**：只沉淀本次涉及的部分；想"补图谱"请发起独立 change
- **【硬门禁｜禁止做】禁止与 `.claude/memory/` 混淆**：knowledge = 业务记忆，memory = AI 工作方式记忆
- **【硬门禁｜禁止做】禁止跨 change 越权**：归档范围由用户指定，不得抓取范围外的 change 产物
- **【硬门禁｜禁止做】禁止 graph.mmd 现写**：必须按本 skill 提供的模板整体生成，节点命名/类样式/边标签不得偏离
- **【硬门禁｜禁止做】凭据保护**：归档过程中遇到的凭据/token 一律脱敏为 `***`，禁止写入任何节点 source 或 history
- **多 change 顺序归档**：用户指定多个 change 时，按 change 创建时间顺序逐一归档，每个 change 独立走 5 步流程，避免冲突在中间步骤被跨 change 干扰
