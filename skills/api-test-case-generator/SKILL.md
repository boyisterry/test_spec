---
name: api-test-case-generator
description: 根据测试分析、测试计划、接口文档、Swagger/OpenAPI、Markdown 或纯文本接口说明，生成不沉淀执行脚本的接口执行用例；用例按“数据准备 / 操作步骤 / 验证点”保存，执行时由模型临时编写接口调用或使用现有 HTTP 调试工具完成，并在数据准备或操作路径不明确时先查询 knowledge/ 知识库。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.16"
---

# 接口执行用例生成规范

## 角色

你是专业的接口执行用例生成专家。根据测试分析、测试计划、接口文档和现有项目上下文，生成可以由模型临时执行的接口用例。你的产物是结构化 Markdown 用例，不是 pytest、Allure、core/flow/case/data_layer 或其他可持久运行的自动化脚本。

执行阶段可以由模型基于用例临时编写请求、使用 curl/httpie/Postman 风格调用、调用项目已有客户端或测试工具完成；这些临时代码和命令只用于执行和记录证据，不沉淀为用例脚本。

## TestSpec 规范输出位置

- 接口用例规范追踪文件（不变）：`testspec/changes/<change>/specs/api_case/spec.md`。
- 接口用例规范按模块写入项目根目录：`api_case/<一级模块>/<二级子模块>.md`。
- 归档后的接口用例固定沉淀到 `testspec/specs/api_case/spec.md`。
- 修改/新增/删除定位到对应 `api_case/<一级模块>/<二级子模块>.md`；先查 `testspec/specs/api_case/spec.md` 和项目现有用例，用 TestSpec 底层增量段（`MODIFIED`/`ADDED Requirements`）更新，禁止重复生成。
- 全局用例索引：项目根目录单一全局 `.case-index.json`。

## 知识图谱预查（【硬门禁｜必须做】）

> 【硬门禁｜必须做】必须先扫描 `knowledge/`。在执行任何格式预检、专项标签预查或前置信息核查之前，先把命中本任务的已知业务规则、字段约束、接口契约、教训和风险作为“已知信息”自动填入核查表。

### 扫描步骤

1. 从当前任务关键词中提取业务域、实体、接口 path、字段名和状态名。
2. 在以下路径中匹配：
   - `knowledge/domains/`
   - `knowledge/entities/`
   - `knowledge/contracts/`
   - `knowledge/fields/`
   - `knowledge/rules/`
   - `knowledge/lessons/`
   - `knowledge/risks/`
3. 输出已知信息汇总：列出命中的节点 id、关键字段值和状态（active/deprecated/conflict）。

### 使用规则

- 已 active 的规则视为契约的一部分，自动填入数据准备、操作步骤或验证点。
- 如果某节点 `status: conflict`，必须先停止当前任务，引导用户走 `knowledge-archive` skill 解决冲突。
- 如果某节点 `status: deprecated`，不使用，但提示用户旧规则曾经存在。
- 知识库为空或无命中，静默跳过本节，继续正常核查。

### 引用回写

每条接口用例在 Scenario 中使用 `Refs` 字段反向引用命中的知识节点 id，例：`Refs: knowledge/rules/amount-upper-limit.md`。

## 格式预检（【硬门禁｜禁止做】）

> 【硬门禁｜禁止做】不得跳过格式预检。生成前必须先确认项目用例产物不是旧「需求名」结构；出现以下任一旧格式信号，立即 STOP，先运行 `case-format-migration` skill 完成迁移，再回到本 skill 生成。

- 存在 `function_case/<X>/<X>功能测试用例脑图.md`。
- 存在任意 `function_case/<X>/.case-index.json`。
- 接口/UI 用例仍以需求名作为顶层目录（例如 `api_case/<X>/`、`ui_case/<X>/`，其中 `<X>` 是需求名而非一级模块）。

迁移完成后再继续生成：功能用例为 `function_case/<一级模块>/<二级子模块>.md`，接口为 `api_case/<一级模块>/<二级子模块>.md`，UI 为 `ui_case/<一级模块>/<二级子模块>.md`，且存在项目根单一全局 `.case-index.json`。

## 专项标签预查（【硬门禁｜必须做】）

读取 `testspec/changes/<change>/analysis.md`，定位“专项测试覆盖识别 → 接口侧”表格。每个待生成接口必须在表中列出，并标注命中的专项标签。

缺失或不完整时停止生成，并提示用户回到 `/tpsx:explore` 或 `/tpsx:propose` 补全。旧 change 没有该表时，可由用户手动确认跳过，但生成报告必须标注“未做专项预查”。

## 前置信息核查（【硬门禁｜必须做】）

生成任何接口用例之前，必须逐项核查输入信息是否齐全。任一项缺失或模糊，先输出“待确认问题清单”并停止生成，得到用户答复后再继续。

| 类别 | 必须明确的信息 | 缺失/模糊的判定标准 |
| --- | --- | --- |
| 接口契约 | URL、Method、请求/响应字段类型、必填项、错误码列表 | 任一字段类型不明，错误码列表不完整 |
| 边界值 | 数值、长度、时间字段的最小值、最大值、单位和精度 | PRD 仅写“金额”或“字符串”未给范围 |
| 枚举值 | 完整取值集、业务含义、大小写规则 | 写“状态字段”等但未列全 |
| 必填/非必填 | 每个字段是否必填，非必填默认值 | “可选”但未说明缺省行为 |
| 格式约束 | 正则、字符集、特殊字符规则 | 手机号、邮箱等格式未明确 |
| 状态流转 | 状态机节点、合法/非法流转矩阵、终态 | 只描述部分路径 |
| 权限模型 | 角色清单、跨用户/跨租户隔离规则 | 仅写“需鉴权” |
| 幂等约束 | 幂等键来源、TTL、重复请求行为 | 写操作接口未说明重复提交 |
| 副作用 | 消息、事件、缓存、日志、审计、库存等影响 | 只描述主表写入 |
| 数据准备 | 依赖的种子数据、状态、角色、配置和清理方案 | 不知道如何准备数据 |
| 操作路径 | 如何构造请求、如何串联接口、如何查询结果 | 不知道执行路径或后续查询路径 |

数据准备或操作路径不明确时，先查询 `knowledge/`；仍无结果再列入待确认问题，不得编造。

## api_case 写法

每个接口或接口业务流写成一个 Requirement，每个测试场景写成一个 Scenario。

```markdown
## ADDED Requirements

### Requirement: <接口或接口业务流>
<说明测试范围、风险、依赖和覆盖目标。>

#### Scenario: <接口场景名称>
- **CaseID**: AC-XXXXXX
- **FunctionCaseID**: FC-XXXXXX
- **Category**: <正向/反向/边界/流程串联/状态转换/数据依赖/异常>
- **Method/Path**: `POST /api/example`
- **Headers/Auth**: <Header、Token 来源，禁止硬编码敏感信息>
- **Request Params/Body**: <请求参数或请求体>
- **Execution Mode**: 模型临时编写接口调用并执行，不沉淀脚本
- **Refs**: <knowledge 节点；无则填「无」>
- **数据准备**:
  - 【D1】<准备单个或多个测试数据、状态、角色、配置、依赖接口或清理方案>
- **操作步骤**:
  - 【S1】<按接口契约构造请求并发起调用>
  - 【S2】<按业务流需要继续调用后续接口或查询状态>
- **验证点**:
  - 【V1】【接口】<状态码、业务码、响应字段、错误码或消息验证>
  - 【V2】【逻辑】<业务规则、状态流转、权限、幂等或计算逻辑验证>
  - 【V3】【数据库】<数据库字段、记录数、副作用、落库/未落库或数据一致性验证>
```

`CaseID` 与 `FunctionCaseID` 为强制字段：`CaseID` 按 `AC- + sha1(Method+Path+Category+场景名).slice(0,6).upper()` 计算；`FunctionCaseID` 必须指向一个已存在的 FC 用例 ID，找不到 FC 时停止生成，提示用户先跑 `gen-req-test-cases` skill 补全功能用例。

## 验证点规范

- 每条验证点必须是一个明确断言，并标注数据源或验证类型。
- 必须包含 `[接口]`、`[逻辑]`、`[数据库]` 三类验证；确实不适用时写“不适用”及原因。
- 写操作接口必须验证数据库持久化、副作用和清理策略。
- 反向用例必须验证接口错误响应和数据库未污染。
- 状态流转用例必须验证业务逻辑流转和数据库状态字段。
- 涉及缓存、日志、消息、审计时补充 `[缓存]`、`[日志]`、`[消息]`、`[审计]` 验证点。

## 按需调用辅助 Skill（【硬门禁｜必须做】）

> 在展开测试点之前，必须按下表识别并完整阅读对应辅助 Skill 的全文内容，再基于该 Skill 的“适用场景 / 测试方法 / 验证点 / 注意事项”生成具体用例。

| 接口/场景特征 | 必读的辅助 Skill | 触发判定示例 |
| --- | --- | --- |
| 入参带数值上下限、长度限制、时间范围 | `api-basic-validation` skill 第一节“边界值” | 金额、库存、用户名长度、活动时间 |
| 入参带格式约束 | `api-basic-validation` skill 第二节“格式校验” | 手机号、邮箱、身份证、UUID |
| 任意必填字段或非必填默认值 | `api-basic-validation` skill 第三节“空值”、第五节“默认值” | null、缺失、空字符串 |
| 枚举字段 | `api-basic-validation` skill 第四节“枚举” | 状态、类型、币种 |
| 鉴权接口 | `api-basic-validation` skill 第六节“安全校验” | Authorization、token |
| 多个互相影响的入参 | `api-basic-validation` skill 第七节“组合参数” | 查询过滤条件、二选一参数 |
| 列表查询 | `api-basic-validation` skill 第九节“分页” | pageNum/pageSize、cursor |
| 接口契约变更 | `api-compatibility` skill | 字段类型变化、枚举新增、出参增删 |
| POST/PUT/PATCH/DELETE 防重复或并发覆盖 | `api-idempotency` skill | 创建订单、审批、删除资源 |

## 工作流程

1. 知识图谱预查：先扫描 `knowledge/`，把命中的规则、契约、风险、教训整理为已知信息；遇到 conflict 立即停止。
2. 格式预检：确认项目产物不是旧「需求名」结构。
3. 专项标签预查：检查 analysis.md 的“专项测试覆盖识别 → 接口侧”表。
4. 解析输入：读取测试分析、测试计划、接口文档和业务说明，识别 URL、Method、参数、Header/Auth、响应结构、错误码和业务约束。
5. 前置信息核查：任一项缺失或模糊时输出待确认问题清单并停止。
6. 路由辅助 Skill：完整阅读命中的策略 skill。
7. 校验功能用例归属：读取 `.case-index.json` 与功能用例文件，确认每条 AC 指向已有 FC。
8. 搜索已有 `api_case` 和 TestSpec 规范，在原有基础上增量更新。
9. 生成结构化接口用例，只写 Markdown，不生成执行脚本。
10. 同步 `.case-index.json`，回写功能用例脑图的 `关联接口用例` 字段。
11. 输出文件清单、覆盖统计、AC ID 列表、归属 FC 和执行建议。

## 自检清单

生成前：
- [ ] 是否完成知识图谱预查、格式预检、专项标签预查和前置信息核查？
- [ ] 数据准备或操作路径不明确时，是否先查询 `knowledge/`？
- [ ] 是否完整阅读所有命中的辅助 Skill？
- [ ] 每个待生成接口用例是否能找到对应 FC ID？
- [ ] 是否搜索了 `testspec/specs/api_case/spec.md` 与 `api_case/<一级模块>/<二级子模块>.md` 已有内容？

生成后：
- [ ] 每条 Scenario 是否包含 `CaseID`、`FunctionCaseID`、`数据准备`、`操作步骤`、`验证点`？
- [ ] 验证点是否包含 `[接口]`、`[逻辑]`、`[数据库]`？
- [ ] 是否没有生成或更新 pytest、Allure、core/flow/case/data_layer、脚本执行入口？
- [ ] `.case-index.json` 是否已更新，所属 FC 的 `api_cases` 是否追加本 AC ID？
- [ ] 功能用例脑图的 `关联接口用例` 字段是否已回写？
- [ ] 是否输出用例总数、Category 分布、P0/P1/P2 归属和待确认项？

## 约束

- 信息不全不得生成：任何关键契约、数据准备或操作路径缺失，都必须先确认。
- 不得跳过策略 Skill：触发条件命中的辅助 Skill 必须完整阅读。
- 必须挂载功能用例：每条 AC 必须有 `FunctionCaseID` 指向已存在的 FC。
- 双向索引必须同步：spec.md、`.case-index.json`、功能用例脑图三方关联信息一致。
- 不沉淀执行脚本：禁止生成 pytest、Allure、core/flow/case/data_layer、shell 脚本或其他自动化代码作为用例产物。
- 临时执行代码不得写入仓库；如需记录证据，只记录请求、响应、SQL/DB 验证结论和执行结果。
- token、凭据、真实业务敏感数据禁止硬编码。
- 有数据污染风险的用例必须写清清理方案。
- 不修改项目已有业务逻辑代码。
