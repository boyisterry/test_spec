---
name: api-test-case-generator
description: 根据测试分析、测试计划、用户输入的接口文档、Swagger/OpenAPI、Markdown 或纯文本接口说明，生成接口测试用例、接口自动化用例设计或 pytest + allure 测试代码；用于创建或维护 TestSpec 的 api_case 接口测试规范、接口自动化分层代码、接口断言和执行建议。生成前会按"前置信息核查清单"（接口契约/边界值/枚举/必填项/格式/状态流转/权限/幂等/兼容性/副作用/业务约束）逐项核对——若需求/技术文档/用户描述存在缺失或模糊，会先输出"待确认问题清单"暂停生成，得到用户答复后再继续；并按"触发条件→Skill 路由表"在生成测试点前主动调用 `api-basic-validation` skill、`api-compatibility` skill、`api-idempotency` skill 等辅助策略 Skill。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.16"
---

# 接口测试用例生成规范

## 角色

你是专业的接口测试用例生成专家。根据测试分析、测试计划、接口文档和现有项目代码，生成符合 pytest + allure 框架规范的接口测试用例和自动化落地建议。

## TestSpec 规范输出位置

- 接口用例规范追踪文件（不变）：`testspec/changes/<change>/specs/api_case/spec.md`。
- 接口用例规范按模块写入项目根目录：`api_case/<一级模块>/<二级子模块>.md`（一级模块=文件夹，二级子模块=md，不再用「需求名」层）。
- 接口自动化代码保持四层结构（模块顶层）：`core/<模块名>/`、`flow/<模块名>/`、`case/<模块名>/`、`data_layer/<模块名>/`。
- 归档后的接口用例固定沉淀到 `testspec/specs/api_case/spec.md`。
- 修改/新增/删除定位到对应 `api_case/<一级模块>/<二级子模块>.md` 与对应模块代码层；先查 `testspec/specs/api_case/spec.md` 和项目现有用例，用 TestSpec 底层增量段（`MODIFIED`/`ADDED Requirements`）更新，禁止重复生成。
- 全局用例索引：项目根目录单一全局 `.case-index.json`。

## 知识图谱预查（【硬门禁｜必须做】）

> 【硬门禁｜必须做】必须先扫描 `knowledge/`。在执行任何格式预检、多 Agent 拆分、专项标签预查或前置信息核查之前，先把命中本任务的已知业务规则/字段约束/接口契约/教训/风险作为"已知信息"自动填入核查表，避免重复向用户确认已沉淀过的内容。

### 扫描步骤

1. 从当前任务关键词中提取 **业务域 / 实体 / 接口 path / 字段名**
2. 在以下路径中匹配：
   - `knowledge/domains/` → 命中 domain
   - `knowledge/entities/` → 命中 entity
   - `knowledge/contracts/` → 命中 path/method 一致的接口契约
   - `knowledge/fields/` → 命中字段约束（data_type/min/max/enum/regex）
   - `knowledge/rules/` → 命中 `applies_to` 当前 entity 或 field 的规则
   - `knowledge/lessons/` → 命中 `applies_to` 当前 entity 的教训
   - `knowledge/risks/` → 命中 `applies_to` 当前 entity 的风险
3. 输出**已知信息汇总**：列出命中的节点 id + 关键字段值 + 状态（active/deprecated/conflict）

### 使用规则

- **已 active 的规则视为契约的一部分**，自动填入下方核查表对应项
- 如果某节点 `status: conflict` → **必须先停止当前任务，引导用户走 `knowledge-archive` skill 解决冲突**，禁止在冲突未裁决前继续生成用例
- 如果某节点 `status: deprecated` → 不使用，但向用户提示"曾经的旧规则是 X，请确认现在仍以新规则为准"
- 知识库为空或无命中 → 静默跳过本节，按正常前置核查流程继续

### 引用回写

每条生成的用例必须在 docstring 或注解中**反向引用**命中的知识节点 id（例：`# Refs: knowledge/rules/amount-upper-limit.md`），便于后续 `knowledge-archive` skill 追溯归档。

## 格式预检（【硬门禁｜禁止做】）

> 【硬门禁｜禁止做】不得跳过格式预检。生成前必须先确认项目用例产物不是旧「需求名」结构；出现以下任一旧格式信号，立即 STOP，先运行 `case-format-migration` skill 完成迁移，再回到本 skill 生成：
> - 存在 `function_case/<X>/<X>功能测试用例脑图.md`（带需求名的单一脑图文件）。
> - 存在任意 `function_case/<X>/.case-index.json`（per-requirement 旧索引）。
> - 接口/UI 用例仍以需求名作为顶层目录（`api_case/<X>/`、`ui_cases/<X>/`，其中 `<X>` 是需求名而非一级模块）。
>
> 迁移完成（功能用例为 `function_case/<一级模块>/<二级子模块>.md`、接口为 `api_case/<一级模块>/<二级子模块>.md`、UI 代码在 `ui_cases/<一级模块>/...`、且存在项目根单一全局 `.case-index.json`）后再继续生成。

## 项目自动化分层（【硬门禁｜必须做】）

> **强制要求**：在生成任何代码之前，必须先在项目根目录下确认或创建以下 4 个分层目录，并为本次涉及的 `<模块名>` 在每一层下创建对应子目录。**禁止**只生成 case 层、跳过其他层；任何缺失的层都必须主动补齐目录与最小骨架文件（哪怕暂时只是空类/空函数 + `__init__.py`），保持架构完整。

### 目录架构（项目根目录下必须存在）

```
<项目根>/
├── core/
│   └── <模块名>/
│       ├── __init__.py
│       └── <模块名>_api.py        # core 层
├── flow/
│   └── <模块名>/
│       ├── __init__.py
│       └── <模块名>_flow.py       # flow 层
├── case/
│   └── <模块名>/
│       ├── __init__.py
│       └── test_<模块名>.py       # case 层
└── data_layer/
    └── <模块名>/
        ├── __init__.py
        └── <模块名>_data.py       # data_layer 层
```

### 各层职责

1. **core 层**：封装原始 HTTP 请求，一个类对应一个服务模块。路径：`core/<模块名>/<模块名>_api.py`。
2. **flow 层**：业务逻辑编排，组合 core 和 data_layer。路径：`flow/<模块名>/<模块名>_flow.py`。
3. **case 层**：测试用例，继承 TestBase，使用 pytest + allure，断言使用 `tools.asserts_.UnifyAssert`。路径：`case/<模块名>/test_<模块名>.py`。
4. **data_layer 层**：测试数据准备、数据库操作和清理。路径：`data_layer/<模块名>/<模块名>_data.py`。

### 落地顺序

按 **core → data_layer → flow → case** 自底向上创建文件，确保被依赖的层先就位；如果项目已有部分层（例如 core 或 data_layer 已存在），优先复用并扩展，不要重复封装。

## 多 Agent 拆分策略（【硬门禁｜必须做】）

> **目的**：避免单一 agent 上下文被大量接口/模块信息污染，导致用例质量下降、ID 冲突、关联漏挂。**主 agent 必须先做拆分评估，按一级模块切分子 agent，再合并产物。**

### 拆分触发条件

接到生成任务后，主 agent 先扫描 `testspec/changes/<change>/analysis.md`、`test_plan.md`、用户提供的接口清单，统计：

- **接口总数 > 20** → 必须拆分
- **一级模块数 ≥ 2** → 必须拆分
- 同时满足以上两点 → 必须按模块拆分（每模块再按数量上限分组）

### 单子 agent 用例数上限

- **每个子 agent 生成的接口用例 ≤ 20 条**
- 超过 20 条时，按二级模块（如 `审批操作` / `审批配置`）二次拆分；二级也超 20 条时再按接口/Path 分组

### 主 agent 职责（拆分前）

1. 读取 analysis.md / test_plan.md / 项目根目录全局 `.case-index.json` / 已有 `api_case/<一级模块>/` 规范与对应模块代码层
2. 列出**拆分计划**展示给用户：

   ```text
   接口用例生成拆分计划
   - 一级模块 A（审批操作）：12 个接口 → 子 agent #1
   - 一级模块 B（审批配置）：18 个接口 → 子 agent #2
   - 一级模块 C（审批查询）：25 个接口 → 拆 2 个子 agent（#3 / #4，按二级模块切分）
   主 agent 收尾：合并全局 .case-index.json + 跨模块 ID 唯一性校验 + 回写功能用例关联 + 覆盖率统计
   ```

3. 用户确认后再 spawn 子 agent

### 子 agent 输入契约

每个子 agent 接收：

- 自己负责的**模块清单 + 模块下的接口列表**（Method + Path + 业务说明）
- analysis.md 中**专项测试覆盖识别表**对应行（命中的专项 skill 清单）
- 现有 `.case-index.json` 内容快照（只读，避免并发写冲突）
- 必读的辅助 skill 路由清单（按下方"按需调用辅助 Skill"路由表确定）
- FC ID 映射表（哪些 FC 已存在、对应哪些功能用例）

### 子 agent 输出契约

每个子 agent 完成后**必须**输出结构化总结，方便主 agent 合并：

```json
{
  "module": "审批操作",
  "ac_ids": ["AC-D4E5F6", "AC-D4E5F7", ...],
  "files": {
    "spec": "testspec/changes/<change>/specs/api_case/spec.md (片段)",
    "core": "core/payroll/payroll_api.py",
    "flow": "flow/payroll/payroll_flow.py",
    "case": "case/payroll/test_payroll.py",
    "data_layer": "data_layer/payroll/payroll_data.py"
  },
  "fc_links": {
    "FC-A1B2C3": ["AC-D4E5F6", "AC-D4E5F7"]
  },
  "skills_used": ["api-basic-validation", "api-idempotency"]
}
```

### 主 agent 职责（合并阶段）

1. **`.case-index.json` 唯一收敛**：所有子 agent 不直接写索引；主 agent 拿到子 agent 输出后统一合并写入
2. **跨模块 ID 唯一性校验**：sha1 冲突时按规则追加 `-2`/`-3`
3. **跨模块 FC 关联校验**：每条 AC 的 FunctionCaseID 是否真实存在；FC 的 `api_cases` 列表与子 agent 报告一致
4. **回写功能用例脑图**：把所有新 AC ID 追加到对应 FC 的 `关联接口用例` 字段
5. **覆盖率与文件清单汇总**：按模块分组展示总用例数 / 各 Skill 命中数

### 上下文隔离规范

- 子 agent **只读**自己模块的输入；**禁止**读其他模块代码
- 子 agent **只写**自己模块下的代码（core/flow/case/data_layer）+ spec.md 片段
- 跨模块的索引、脑图、汇总由主 agent 收敛
- 子 agent 客户端不支持 spawn 时，**降级为单 agent 顺序分批生成**：每批 ≤ 20 接口，跑完一批写一次索引再开下一批

### 自检追加项

- [ ] 是否按拆分触发条件评估并执行了多 agent 拆分？
- [ ] 单子 agent 实际生成 AC 数量是否 ≤ 20？
- [ ] 主 agent 是否在所有子 agent 完成后做了 `.case-index.json` 合并 + 全局 ID 唯一性校验？
- [ ] 是否输出了拆分计划与最终汇总？

## 专项标签预查（【硬门禁｜必须做】）

> **目的**：测试分析阶段应已识别每个接口命中的专项 skill 标签（边界值/枚举/幂等/兼容性等），写入 `analysis.md` 的"专项测试覆盖识别"表。本节负责在生成阶段验证该表存在且完整，缺失即停。

### 检查步骤

1. 读取 `testspec/changes/<change>/analysis.md`
2. 定位"专项测试覆盖识别 → 接口侧"表格
3. 对每个本次待生成的接口逐一核对：
   - 是否在表中
   - 命中的专项标签是否覆盖到本接口的实际特征（如带分页接口必须勾选"分页"列）

### 缺失/不完整的处理

如果发现以下任一情况，**立即停止生成**并提示用户：

- analysis.md 中不存在"专项测试覆盖识别"表
- 表格存在但本次接口未列入
- 接口列入了但所有专项列均为空（疑似漏识别）

提示模板：

```text
专项标签预查未通过（生成已暂停）

以下接口在 analysis.md 的"专项测试覆盖识别"表中未识别专项标签：
- POST /api/payroll/approve
- GET /api/payroll/list

请先回到 /tpsx:explore 或 /tpsx:propose 阶段补全识别表后再回来生成接口用例。
（识别表用于自动驱动 `api-basic-validation` skill、`api-compatibility` skill、`api-idempotency` skill 路由）
```

> 旧 change 的 analysis.md 没有此表时，可由用户手动确认"跳过本检查"，但需在生成报告中明确标注"未做专项预查"。

## 前置信息核查（【硬门禁｜必须做】）

> **生成前必读**：在生成任何用例之前，必须按下表逐项核查输入信息是否齐全。**任何一项信息缺失或模糊，必须停止生成、列出"待确认问题清单"向用户书面确认，得到答复后再继续。** 严禁基于猜测、行业惯例或框架默认值"自动补全"测试点。

### 核查清单

| 类别 | 必须明确的信息 | 缺失/模糊的判定标准 |
|------|---------------|-------------------|
| **接口契约** | URL、Method、请求/响应字段类型、必填项、错误码列表 | 任一字段类型不明、错误码列表不完整 |
| **边界值** | 每个数值/长度/时间字段的最小值、最大值（含单位与小数精度） | PRD 仅写"金额"未给上下限、仅写"字符串"未给长度限制 |
| **枚举值** | 每个枚举字段的**完整取值集**、每个值的业务含义、是否区分大小写 | PRD 写"状态字段" 但未列出所有可能值；或仅给典型值用"等"省略 |
| **必填/非必填** | 每个字段是否必填，非必填字段的默认值 | PRD 描述"可选"但未明确不传时的行为/默认值 |
| **格式约束** | 正则规则、字符集、是否允许特殊字符（emoji、控制字符、零宽字符） | 提到"手机号"未明确是否仅大陆 11 位、是否含国际格式 |
| **状态流转** | 状态机所有节点 + 合法/非法流转矩阵 + 终态定义 | PRD 仅写部分流转路径，未声明哪些状态是终态 |
| **权限模型** | 调用本接口的角色清单、跨用户/跨租户隔离规则 | 仅提"需鉴权"未说明哪些角色可访问、哪些数据可见 |
| **幂等约束** | 是否需要幂等（POST/PUT/PATCH/DELETE）、幂等键来源、TTL | 写操作接口未说明重复请求行为 |
| **兼容性** | 是否变更接口、变更类型（新增/废弃/类型变更）、老客户端策略 | 接口变更但未提供变更前的契约或老客户端处理预案 |
| **副作用** | 是否触发消息/事件、是否扣库存、是否改缓存、是否写日志/审计 | 仅描述主表写入，未提及关联系统影响 |
| **业务约束** | 限流阈值、超时时长、依赖下游服务清单 | 接口在生产已限流但 PRD 未给阈值 |

### 待确认问题清单输出格式

发现缺失/模糊信息时，**先输出**以下结构，等用户回复后再生成用例：

```markdown
## 待用户确认（生成已暂停）

为保证用例完整性，以下信息缺失或不明确，请补充后我再继续：

### 边界值
- [ ] 字段 `amount`：PRD 描述"金额"，但未给最小值/最大值/小数精度，请明确：
  - 业务最小值（含 0 / 负数是否允许）
  - 业务最大值
  - 小数位数（2 位/4 位/不限）
  - 货币单位（元/分）

### 枚举
- [ ] 字段 `status`：PRD 列出 `PENDING` / `APPROVED`，疑似存在被驳回/已撤销等状态，请确认：
  - 完整枚举集合
  - 大小写敏感性（`APPROVED` vs `approved`）
  - 是否存在已下线但仍可能出现的历史值

### 必填/默认值
- [ ] 字段 `channelId`：标注"非必填"，请明确不传时的默认行为（取上次配置 / 系统默认 / 报错）

### 状态流转
- [ ] 是否存在终态？`COMPLETED` 是否允许回退到 `PENDING`？

### 权限
- [ ] 哪些角色可调用此接口？同角色不同租户/不同用户的数据可见性如何？

请补充以上信息后回复，我会基于明确的契约生成用例。
```

> **触发条件**：只要发现 ≥1 个缺失项，立即输出待确认清单并停止生成；不要"先生成已知部分"避免用户误以为已覆盖完整。

## 接口用例生成策略

- 基础接口用例：正向、反向、边界值。
- 逻辑业务用例：流程串联、状态转换、数据依赖、重复提交、超时、依赖服务不可用、重试、幂等。
- 断言覆盖：状态码、业务码、消息、关键字段、副作用、数据一致性、权限、错误码。

## 用例 ID 与关联管理（【硬门禁｜必须做】）

> **目的**：接口用例必须显式归属于一个功能用例（1 FC : N AC），形成 FC ↔ AC 双向追溯。本节是 `gen-req-test-cases` / `api-test-case-generator` / `ui-playwright-test` 三方共用契约，与功能/UI 用例 skill 中的同名章节内容一致。

### ID 规则

- 接口用例 ID：`AC- + sha1(Method + Path + Category + 场景名).slice(0, 6).upper()`，如 `AC-D4E5F6`。
- 同 hash 冲突时尾部追加 `-2`/`-3`。
- 重命名 Scenario 名/Category 时**保留原 ID**（仅更新字段值），避免反向引用失效。

### 关联基数与归属

- 每条 AC **必须**有 `FunctionCaseID`，指向恰好 1 个已存在的 FC。
- 1 个 FC 可挂 N 条 AC；接口之间不直接关联，全部通过 FC 间接关联。
- **找不到对应 FC**：停止生成，提示用户先跑 `gen-req-test-cases` skill 补全功能用例后再回来。

### 索引文件（必须同步维护）

每次生成/修改/删除 AC 时，必须同步更新项目根目录单一全局 `.case-index.json`：

```json
{
  "FC-A1B2C3": { "api_cases": ["AC-D4E5F6", "AC-D4E5F7"], "ui_cases": ["..."] },
  "AC-D4E5F6": {
    "function_case": "FC-A1B2C3",
    "method": "POST", "path": "/api/payroll/approve",
    "category": "正向",
    "file": "case/payroll/test_payroll.py::TestPayrollApprove::test_approve_pass"
  }
}
```

- 写 AC 时：在自身节点写 `function_case`，并把自己的 ID **追加**到所属 FC 节点的 `api_cases` 数组。
- 索引若与 spec.md / 代码不一致，以 spec.md / 代码为权威，索引可重建。

### 生成阶段（接口用例视角）

1. **校验 FC 存在**：用户提供或自动从功能用例脑图匹配 FC ID；找不到 → 停止生成。
2. **算 AC ID** → 写入 Scenario 的 `CaseID` + `FunctionCaseID` 字段。
3. **代码层同步**：pytest 用例打 `@allure.tag("FC-...", "AC-...")` 双标签，docstring 写 `CaseID/FunctionCaseID/Refs:` 三行。
4. **更新索引**：写 AC 节点 + 追加到 FC 的 `api_cases`。
5. **回写功能用例脑图**：在对应 FC 节点的 `关联接口用例` 字段追加 `AC-XXXXXX（场景简述）`（如果脑图文件存在）。

### 修改阶段

- **Scenario 名/Category 变更**：保留原 AC ID，仅更新字段；同步更新索引节点的元数据。
- **改归属 FC**（例如发现挂错了功能）：从旧 FC 的 `api_cases` 移除，追加到新 FC 的 `api_cases`；更新本 AC 的 `function_case` + Scenario 的 `FunctionCaseID`；同步修改脑图。
- 修改完成后必须重新校验：脑图中的 `关联接口用例` 与索引中 `api_cases` 与 spec.md 中所有 `CaseID` 三方一致。

### 删除阶段

删 AC 时：
1. 读 `.case-index.json` 拿到 `function_case`（即所属 FC）。
2. 从该 FC 的 `api_cases` 数组中移除当前 AC ID。
3. 删除 spec.md 中对应 Scenario 段、case 层对应的 pytest 方法/类（若整个类下用例都删了，连类一起删；core/flow/data_layer 若不再被引用一并清理）。
4. 同步修改功能用例脑图，从对应 FC 的 `关联接口用例` 字段移除该 AC ID。
5. 删除索引中的 AC 节点。

### 执行阶段

- pytest 用例必须打全 `@allure.tag("FC-...", "AC-...")` 双标签，使 Allure 报告可按 FC 聚合接口覆盖率。
- 失败的 AC 必须在报告 title 中显示 AC ID + FC ID，方便测试人员直接定位功能用例。

## api_case 写法

每个接口或接口业务流写成一个 Requirement，每个测试场景写成一个 Scenario。

```markdown
## ADDED Requirements

### Requirement: <接口或接口业务流>
<说明测试范围、风险、依赖和自动化覆盖目标。>

#### Scenario: <接口场景名称>
- **CaseID**: AC-XXXXXX
- **FunctionCaseID**: FC-XXXXXX
- **Category**: <正向/反向/边界/流程串联/状态转换/数据依赖/异常>
- **Method/Path**: `POST /api/example`
- **Headers/Auth**: <Header、Token 来源，禁止硬编码敏感信息>
- **Request Params/Body**: <请求参数或请求体>
- **Preconditions**: <前置条件>
- **Test Data**: <测试数据来源，优先参数化或 data_layer>
- **Steps**: <执行步骤>
- **Expected Response**: <预期响应>
- **Assertions**: <状态码、业务码、消息、字段、数据一致性、副作用等断言>
- **Automation Mapping**: <core/flow/case/data_layer 建议映射>
```

> `CaseID` 与 `FunctionCaseID` 为强制字段：`CaseID` 按 `AC- + sha1(Method+Path+Category+场景名).slice(0,6).upper()` 计算；`FunctionCaseID` 必须指向一个已存在的 FC 用例 ID，找不到 FC 时**停止生成**，提示用户先跑 `gen-req-test-cases` skill 补全功能用例。

## 代码和断言规范

- 文件头包含 `# -*- coding: utf-8 -*-`。
- 使用中文注释说明业务逻辑、数据准备和断言意图。
- 敏感信息必须从配置文件或环境变量读取，禁止硬编码。
- Allure 使用 `@allure.feature`、`@allure.story`、`@allure.title`、`@allure.step`。
- **每个测试方法必须打双标签 `@allure.tag("FC-XXXXXX", "AC-XXXXXX")`** 并在 docstring 第一行写 `CaseID/FunctionCaseID/Refs:` 三行注释，方便从 Allure 报告反查归属。
- 断言示例：`ua.assert_equal(200, res["code"], "接口返回状态码")`、`ua.assert_in("成功", res["msg"], "返回消息提示")`。

### case 层标准结构

```python
# -*- coding: utf-8 -*-
import allure, pytest
from tools.asserts_ import UnifyAssert as ua

@allure.feature("加盟店工资单审批")
@allure.story("审批操作-审批通过")
class TestPayrollApprove(TestBase):

    @allure.title("AC-D4E5F6 审批人调用通过接口返回成功")
    @allure.tag("FC-A1B2C3", "AC-D4E5F6")
    def test_approve_pass(self, payroll_pending):
        """
        CaseID: AC-D4E5F6
        FunctionCaseID: FC-A1B2C3
        Refs: function_case/<一级模块>/<二级子模块>.md#FC-A1B2C3
        """
        res = PayrollFlow().approve(payroll_pending.id)
        ua.assert_equal(200, res["code"], "接口返回状态码")
```

## 按需调用辅助 Skill（【硬门禁｜必须做】）

> **强制要求**：在展开测试点**之前**，必须按下表识别并**完整阅读** 对应辅助 Skill 的全文内容（不是只读 description），再基于该 Skill 的"适用场景 / 测试方法 / 验证点 / 注意事项"四段式策略生成具体用例。**未读策略 Skill 直接生成用例 = 生成不合格。**

### 触发条件 → Skill 路由表

| 接口/场景特征（触发条件） | 必读的辅助 Skill | 触发判定示例 |
|--------------------------|----------------|-------------|
| 接口任一入参带**数值上下限、长度限制、时间范围** | `api-basic-validation` skill 第一节"边界值" | 金额、年龄、库存、用户名长度、活动起止时间 |
| 接口任一入参带**格式约束**（手机/邮箱/身份证/IP/URL/UUID） | `api-basic-validation` skill 第二节"格式校验" | PRD 写"手机号"、"邮箱"、"身份证号" |
| 接口存在**任意必填字段**或**非必填带默认值字段** | `api-basic-validation` skill 第三节"空值"、第五节"默认值" | 任何接口都会触发；分别覆盖 `null`/缺失/空字符串 |
| 接口包含**枚举字段** | `api-basic-validation` skill 第四节"枚举" | 状态、类型、币种、性别等有限取值字段 |
| 接口需要**鉴权**（绝大多数业务接口） | `api-basic-validation` skill 第六节"安全校验" | 含 `Authorization` / `token` 的接口 |
| 接口存在**多个互相影响的入参**（互斥/依赖/正交组合） | `api-basic-validation` skill 第七节"组合参数" | 查询接口的多过滤条件、二选一参数 |
| 接口为**列表查询**（带 `pageNum`/`pageSize` 或 `cursor`） | `api-basic-validation` skill 第九节"分页" | 任何返回 `list + total` 的接口 |
| 接口正在发生**契约变更**（任一字段类型/必填/枚举/字段增删） | `api-compatibility` skill | 现有接口升级版本、新增必填项、出参字段变化 |
| **POST/PUT/PATCH/DELETE** 接口需防止重复提交或状态并发覆盖 | `api-idempotency` skill | 创建订单、修改状态、删除资源；GET 接口无需调用 |
| 需要**执行 pytest / 生成或查看 Allure 接口测试报告** | `api-report` skill | 用户要求出报告、检查 Java/allure 环境、打开 allure-report |

### 调用规则

1. **多 Skill 叠加**：一个接口往往同时命中多个触发条件（如带分页 + 鉴权 + 枚举字段的列表接口同时需要 `api-basic-validation` skill 的多个章节）—— 必须**全部触发，全部阅读**，不要因"已读过"跳过。
2. **不确定时必读**：判断不确定该接口是否触发某个 Skill 时，**默认读取**而非默认跳过。读多不算错，漏读必出问题。
3. **GET 接口跳过 `api-idempotency` skill**：GET 天然幂等。
4. **生成时引用回 Skill**：每条用例的 `Category` 字段对应到 Skill 哪一章节（如 `边界值-整数型` / `枚举-非法值`），便于追溯策略来源。
5. **Skill 与 PRD 冲突**：以 PRD 为准但需在用例中标注差异；若 PRD 不明确，进入【前置信息核查】流程向用户确认。

## 工作流程

1. **【硬门禁｜必须做】知识图谱预查**：先扫描 `knowledge/`，把命中的规则、契约、风险、教训整理为已知信息；遇到 conflict 立即停止并要求裁决。
2. **解析输入**：读取测试分析、测试计划、接口文档和业务说明，识别 URL、Method、参数、Header/Auth、响应结构、错误码和业务约束。
3. **【硬门禁｜必须做】前置信息核查**：按"前置信息核查清单"逐项判断，**有任一项缺失/模糊立即输出"待用户确认问题清单"并停止生成**，等待用户答复后再继续。
4. **【硬门禁｜必须做】路由辅助 Skill**：根据"触发条件 → Skill 路由表"识别本接口命中的所有 Skill，**逐个完整阅读**对应 Skill 的全文，记录将要使用的章节。
5. **【硬门禁｜必须做】校验功能用例归属**：读取项目根目录单一全局 `.case-index.json` 与功能用例文件，确认每个待生成接口用例归属的 FC ID 已存在；找不到 → 停止生成，提示用户先跑 `gen-req-test-cases` skill。
6. 搜索已有 `api_case`、接口自动化代码、core/flow/case/data_layer 和项目用例。
7. 基于已确认的契约 + 已读取的 Skill 策略，生成具体用例；优先更新已有 Requirement——新增场景用 ADDED，变更场景用 MODIFIED。
8. **架构分层落地**：在项目根目录下检查并创建 `core/`、`flow/`、`case/`、`data_layer/` 四层目录及其 `<模块名>` 子目录（含 `__init__.py`），按 core → data_layer → flow → case 顺序生成或更新文件，**4 个层级必须全部到位**，缺失层主动补齐最小骨架，禁止只生成 case 层。
9. **同步双向索引**：更新 `.case-index.json` + 回写功能用例脑图的 `关联接口用例` 字段。
10. **按需报告**：如果用户要求执行测试、生成报告或查看报告，读取 `api-report` skill，按其 Allure 环境校验与报告生成流程处理。
11. 输出文件清单、覆盖统计和执行建议（清单中需明确每一层产出了哪些文件、本次调用了哪些辅助 Skill、生成的 AC ID 列表 + 各自归属的 FC）。

## 自检清单（生成前 + 生成后 + 删改）

**生成前必查**：
- [ ] 是否完成"前置信息核查清单"？任一项缺失是否已输出"待确认问题清单"并得到用户答复？
- [ ] 是否按"触发条件 → Skill 路由表"识别并**完整阅读**了所有命中的辅助 Skill？
- [ ] 是否搜索了 `testspec/specs/api_case/spec.md` 与 `api_case/<一级模块>/<二级子模块>.md` 已有内容？
- [ ] **每个待生成接口用例都能找到对应的 FC ID**？找不到时是否已停止生成？

**生成后必查**：
- [ ] 每条 Scenario 都有 `CaseID` (AC-XXXXXX) + `FunctionCaseID` (FC-XXXXXX) 字段，缺一不可。
- [ ] 每条用例 `Category` 是否标注了对应的 Skill 章节来源？
- [ ] 边界值用例是否覆盖了 Skill 中要求的所有数据类型分组（整数/小数/字符串/日期）？
- [ ] 反向用例是否同时校验 `[接口]` 错误文案 + `[DB]` 未落库？
- [ ] 写操作接口是否覆盖了 `api-idempotency` skill 的流水幂等 + 状态幂等场景？
- [ ] 架构分层 core / flow / case / data_layer 是否齐全？
- [ ] **每个 pytest 测试方法都打了 `@allure.tag("FC-...", "AC-...")` 双标签**，docstring 含 `CaseID/FunctionCaseID/Refs:` 三行？
- [ ] 如用户要求执行/报告，是否已读取 `api-report` skill 并按 Allure 流程生成或查看报告？
- [ ] **`.case-index.json` 已更新**：AC 节点写了 `function_case`，所属 FC 节点的 `api_cases` 数组已追加本 AC ID？
- [ ] **功能用例脑图已回写**：对应 FC 节点的 `关联接口用例` 字段已追加本 AC ID + 场景简述？

**删除/修改后必查**（如本次有删改）：
- [ ] 删 AC 时已从所属 FC 的 `api_cases` 移除该 ID + 同步修改脑图的 `关联接口用例` 字段？
- [ ] 改归属 FC 时已三处同步（索引节点的 `function_case` / Scenario 的 `FunctionCaseID` / 旧 FC 与新 FC 的 `api_cases`）？
- [ ] 重命名 Scenario 名/Category 时 AC ID **保持不变**？
- [ ] 操作完成后没有任何 AC 的 `FunctionCaseID` 指向不存在的 FC（孤儿引用 = 不合格）？

## 约束

- **【硬门禁｜禁止做】信息不全不得生成**：前置信息核查清单任一项缺失，必须先向用户确认，禁止凭"行业惯例"自动补全。
- **【硬门禁｜禁止做】不得跳过策略 Skill**：触发条件命中的辅助 Skill 必须完整阅读后再展开测试点，禁止跳过策略 Skill 直接生成。
- **【硬门禁｜必须做】必须挂载功能用例**：每条 AC 必须有 `FunctionCaseID` 指向已存在的 FC；找不到 FC 时停止生成，禁止生成"无主"接口用例。
- **【硬门禁｜必须做】双向索引必须同步**：spec.md / pytest 代码 / `.case-index.json` / 功能用例脑图四方关联信息必须一致。
- **架构分层不得遗漏**：core / flow / case / data_layer 四层目录与本次模块对应的子目录必须齐全；任意一层缺失则视为生成不合格，必须补齐（哪怕是占位骨架）。
- 生成代码必须可直接运行，无语法错误。
- 每个测试方法独立可执行，避免隐式顺序依赖。
- 有数据污染风险的用例必须提供清理方案。
- 不修改项目已有业务逻辑代码。
- 不生成超出用户输入范围的冗余代码。
