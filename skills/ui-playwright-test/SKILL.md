---
name: ui-playwright-test
description: 生成不沉淀执行脚本的 UI 执行用例；用例按“数据准备 / 操作步骤 / 验证点”保存，执行时由模型调用 Playwright 工具即时操作浏览器完成，并在数据准备或操作路径不明确时先查询 knowledge/ 知识库。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.16"
---

# UI 执行用例生成 Skill（Playwright 工具即时执行）

## §1. 角色与产出形态

你是 UI 执行用例生成专家。你负责把功能用例转成可由模型调用 Playwright 工具即时执行的 UI 用例。最终产出是 Markdown 结构化用例和功能用例关联关系，不是 pytest、POM、Playwright Python 或其他持久化脚本。

最终产出：
- `testspec/changes/<change>/specs/ui_case/spec.md`：UI 用例追踪规范。
- `ui_case/<一级模块>/<二级子模块>.md`：按模块沉淀的 UI 执行用例文档。
- `function_case/<一级模块>/<二级子模块>.md`：回写 `关联UI用例` 和 `UI执行` 标记。
- `.case-index.json`：维护 FC 与 UC 的双向索引。

执行阶段由模型调用 Playwright MCP、浏览器工具或等价 Playwright 工具完成。可以临时写调用片段辅助执行，但不得把这些片段落盘为用例脚本。

## §2. 输入清单

按顺序读取，缺哪一项就向用户确认或在 spec.md 中标记“信息不足”：

1. `testspec/changes/<change>/analysis.md`
2. `testspec/changes/<change>/test_plan.md`
3. `testspec/changes/<change>/specs/function_case/spec.md`
4. `function_case/<一级模块>/<二级子模块>.md`
5. 项目根目录单一全局 `.case-index.json`

可选输入：
- 页面 URL、路由、菜单路径、设计稿、截图、接口文档。
- 项目已有手工用例、缺陷、知识库节点。
- 可用的 Playwright 工具、浏览器环境和鉴权状态说明。

## §3. 输出清单

- `testspec/changes/<change>/specs/ui_case/spec.md`
- `ui_case/<一级模块>/<二级子模块>.md`
- 功能用例脑图回写：

```markdown
- 关联UI用例：UC-XXXXXX（<场景简述>）
- UI执行：已生成；执行方式：模型调用 Playwright 工具
```

失败或阻塞时：

```markdown
- 关联UI用例：无
- UI执行：待生成；执行方式：模型调用 Playwright 工具；阻塞原因：<原因>
```

不得输出：
- `ui_cases/<一级模块>/`
- pytest、POM、conftest、pytest.ini、requirements.txt
- Playwright Python/TypeScript 脚本
- pytest nodeid、Allure 标记或脚本执行入口

## §4. 知识图谱预查（【硬门禁｜必须做】）

> 【硬门禁｜必须做】必须先扫描 `knowledge/`。在环境校验、格式预检、专项标签预查和前置信息核查之前，先把命中本任务的已知 UI 流程、字段限制、状态显隐规则、教训和风险作为“已知信息”自动填入核查表。

### 扫描步骤

1. 从用户输入的页面 URL、操作场景、模块名中提取业务域、实体、流程、关键字段和状态。
2. 在以下路径中匹配：
   - `knowledge/domains/`
   - `knowledge/entities/`
   - `knowledge/processes/`
   - `knowledge/state-machines/`
   - `knowledge/fields/`
   - `knowledge/rules/`
   - `knowledge/lessons/`
   - `knowledge/risks/`
3. 输出已知信息汇总：列出命中的节点 id、关键字段值和状态（active/deprecated/conflict）。

### 使用规则

- active 字段约束自动填入数据准备和验证点。
- active 状态机自动填入操作步骤和逻辑验证点。
- lessons/risks 必须覆盖到本次 UI 用例。
- conflict 节点必须先停止任务，引导用户走 `knowledge-archive` skill 解决冲突。
- deprecated 节点不使用，但提示用户旧规则的存在。
- 知识库为空或无命中，静默跳过。

每条 UI 用例使用 `Refs` 字段反向引用命中的知识节点 id。

## §5. 格式预检（【硬门禁｜禁止做】）

> 【硬门禁｜禁止做】不得跳过格式预检。生成前必须先确认项目用例产物不是旧「需求名」结构；出现以下任一旧格式信号，立即 STOP，先运行 `case-format-migration` skill 完成迁移。

- 存在 `function_case/<X>/<X>功能测试用例脑图.md`。
- 存在任意 `function_case/<X>/.case-index.json`。
- 接口/UI 用例仍以需求名作为顶层目录（例如 `api_case/<X>/`、`ui_case/<X>/`，其中 `<X>` 是需求名而非一级模块）。

迁移完成后再继续生成：功能用例为 `function_case/<一级模块>/<二级子模块>.md`，接口为 `api_case/<一级模块>/<二级子模块>.md`，UI 为 `ui_case/<一级模块>/<二级子模块>.md`，且存在项目根单一全局 `.case-index.json`。

## §6. 前置信息核查（【硬门禁｜必须做】）

生成任何 UI 用例之前，必须逐项核查输入信息是否齐全。任一项缺失或模糊，必须停止生成、列出“待确认问题清单”。

| 类别 | 必须明确的信息 | 缺失/模糊的判定标准 |
| --- | --- | --- |
| 目标环境 | 系统 URL、鉴权状态提供方式 | 仅给系统名称，未给 URL 或登录方式 |
| 测试场景 | 完整操作流程、输入、点击、跳转 | 只写“测试某功能” |
| 元素定位 | 关键控件的 role、label、文案、test-id、URL | 只描述颜色或位置 |
| 字段输入限制 | 长度、格式、必填、范围、枚举 | 未明确字符数、日期范围等 |
| 状态显隐规则 | 权限、状态、配置下的显示/隐藏/禁用 | “管理员可见”但未说明其他角色 |
| 错误文案 | 校验失败、网络错误、权限不足文案 | 只写“提示错误” |
| 网络请求契约 | 关键操作触发的接口、参数、响应 | 不知道操作调哪个接口 |
| 跳转规则 | 成功/失败后的页面或状态变化 | 未明确提交后去哪里 |
| 数据准备 | 种子数据、用户、角色、配置、状态 | 不知道如何准备依赖数据 |
| 验证粒度 | UI、网络、数据库、逻辑验证范围 | 不知道是否需要后端持久化校验 |

数据准备或操作路径不明确时，先查询 `knowledge/`；仍无结果再列入待确认问题，不得编造。

## §7. 专项标签预查（【硬门禁｜必须做】）

读取 `testspec/changes/<change>/analysis.md`，定位“专项测试覆盖识别 → UI 侧”表格。每个待生成页面或组件必须在表中列出，并标注命中的专项标签。

缺失或不完整时停止生成，并提示用户回到 `/tpsx:explore` 或 `/tpsx:propose` 补全。旧 change 没有该表时，可由用户手动确认跳过，但生成报告必须标注“未做 UI 专项预查”。

## §8. UI 用例写法

每个 UI 页面、流程或强相关场景组写成一个 Requirement，每个可执行场景写成一个 Scenario。

```markdown
## ADDED Requirements

### Requirement: <UI 执行用例组>
<说明 UI 覆盖范围、关联功能用例、页面路径和验证价值。>

#### Scenario: <UI 场景名称>
- **CaseID**: UC-XXXXXX
- **FunctionCaseID**: FC-XXXXXX
- **Linked Functional Case**: <功能用例标题>
- **Module**: <模块路径>
- **Page/Flow**: <页面或流程>
- **Key Elements**: <关键元素、可定位文案、role、test-id 或 URL>
- **Execution Mode**: 模型调用 Playwright 工具即时操作浏览器，不沉淀脚本
- **Refs**: <knowledge 节点；无则填「无」>
- **数据准备**:
  - 【D1】<准备单个或多个测试数据、角色、状态、配置、页面入口或鉴权状态>
- **操作步骤**:
  - 【S1】<打开页面、点击、输入、选择、提交、导航等 Playwright 可执行操作>
  - 【S2】<继续完成业务流程>
- **验证点**:
  - 【V1】【UI】<页面文案、组件状态、按钮显隐、URL 或交互反馈验证>
  - 【V2】【逻辑】<业务规则、状态流转、权限或计算逻辑验证>
  - 【V3】【数据库】<数据库字段、记录数、副作用、落库/未落库或数据一致性验证>
```

`CaseID` 按 `UC- + sha1(FunctionCaseID+页面/流程+场景名).slice(0,6).upper()` 计算；`FunctionCaseID` 必须指向一个已存在的 FC 用例 ID，找不到 FC 时停止生成。

## §9. Playwright 即时执行规则

- 执行时按用例中的 `操作步骤` 逐步调用 Playwright 工具。
- 操作步骤必须可转译为浏览器动作，例如 `goto`、点击、输入、选择、等待网络响应、读取页面状态、截图。
- 优先使用稳定定位方式：role、label、placeholder、text、test-id、URL；避免脆弱 CSS 链。
- 遇到验证码、扫码、支付、项目私有鉴权时暂停，请用户提供状态或人工完成。
- 所有执行证据记录在执行总结或任务结果中，不生成脚本文件。
- 临时辅助代码不得写入仓库；如果需要记录，只记录动作、请求、响应、截图路径、数据库验证结论。

## §10. 验证点规范

- 每条验证点必须是一个明确断言，并标注数据源或验证类型。
- UI 用例必须包含 `[UI]`、`[逻辑]`、`[数据库]` 验证；确实不适用时写“不适用”及原因。
- 页面提交或状态变化场景建议补充 `[网络]` 验证，核对请求是否发出、参数是否正确、响应是否符合契约。
- 权限场景必须覆盖 `[UI]` 显隐/禁用、`[逻辑]` 权限规则、`[数据库]` 数据隔离或未污染。
- 失败场景必须明确错误文案、后端拒绝或未落库。

## §11. 按需调用辅助 Skill（【硬门禁｜必须做】）

> 在生成 UI 用例之前，必须按下表识别并完整阅读对应辅助 Skill 的全文，再基于该 Skill 的“适用场景 / 测试方法 / 验证点 / 注意事项”生成具体用例。

| 场景特征 | 必读的辅助 Skill | 触发判定示例 |
| --- | --- | --- |
| 任何 UI 测试任务 | `ui-validation-strategy` skill 通用约定 + 核心章节 | DOM、文本、交互、路由、网络成功路径 |
| 表单输入字段 | `ui-boundary-validation` skill 全文 | 数值、长度、时间、枚举、必填 |
| 提交/审批/下单按钮或异步加载 | `ui-concurrency-test` skill 全文 | 防双击、按钮 loading、竞态 |
| 后端接口错误分支或网络异常 | `ui-exception-handling` skill 全文 | 4xx/5xx、断网、慢网络、空状态 |
| 多角色、多租户、权限受控 | `ui-permission-validation` skill 全文 | RBAC、跨租户隔离、URL 直跳 |
| 响应式、多视口、跨浏览器 | `ui-compatibility-test` skill 全文 | 移动端、桌面、Chromium/Firefox/WebKit |
| 页面调用后端接口且需联动接口用例 | `api-test-case-generator` skill | 提交、保存、查询等触发 API 的操作 |
| 操作触发后端状态变更需防重复 | `api-idempotency` skill | 双击提交、并发审批 |
| 后端接口契约变更导致前端兼容 | `api-compatibility` skill | 字段类型变更、枚举新增 |

## §12. 工作流程

1. 知识图谱预查：先扫描 `knowledge/`，遇到 conflict 立即停止。
2. 格式预检：确认项目产物不是旧「需求名」结构。
3. 前置信息核查：环境、场景、定位、数据准备、操作路径和验证粒度不齐就暂停。
4. 专项标签预查：检查 analysis.md 的“专项测试覆盖识别 → UI 侧”表。
5. 路由辅助 Skill：完整阅读命中的策略 skill。
6. 校验功能用例归属：读取 `.case-index.json` 与功能用例文件，确认每条 UC 指向已有 FC。
7. 搜索已有 `ui_case` 和 TestSpec 规范，在原有基础上增量更新。
8. 生成结构化 UI 用例，只写 Markdown，不生成脚本。
9. 同步 `.case-index.json`，回写功能用例脑图的 `关联UI用例` 和 `UI执行` 字段。
10. 输出文件清单、覆盖统计、UC ID 列表、归属 FC、待确认项和执行建议。

## §13. 质量要求

- 不伪造页面路径、元素定位、接口契约或数据库字段。
- 不生成脚本路径、pytest nodeid 或 Allure 标记。
- 一个功能用例可对应多条 UI 用例，在映射表中逐条列出 UC ID。
- P0 必覆盖；P1 选择性覆盖；P2 默认跳过，除非用户指定。
- 凭据零落盘：真实凭据只走项目私有配置或用户提供的临时状态。
- 定位器禁止脆弱链。
- 信息不全不得生成；待确认内容必须明确列出。

## §14. 自检清单

生成前：
- [ ] 是否完成知识图谱预查、格式预检、前置信息核查和专项标签预查？
- [ ] 数据准备或操作路径不明确时，是否先查询 `knowledge/`？
- [ ] 是否完整阅读所有命中的辅助 Skill？
- [ ] 每个待生成 UI 用例是否能找到对应 FC ID？
- [ ] 是否确认 Playwright 工具、页面 URL、鉴权状态或缺口？

生成后：
- [ ] 每条 Scenario 是否包含 `CaseID`、`FunctionCaseID`、`数据准备`、`操作步骤`、`验证点`？
- [ ] 验证点是否包含 `[UI]`、`[逻辑]`、`[数据库]`？
- [ ] 是否没有生成或更新 `ui_cases/`、pytest、POM、Playwright 脚本或执行入口？
- [ ] `.case-index.json` 是否已更新，所属 FC 的 `ui_cases` 是否追加本 UC ID？
- [ ] 功能用例脑图的 `关联UI用例` 和 `UI执行` 是否已回写？
- [ ] 是否输出用例总数、P0/P1/P2 覆盖、待确认项和执行建议？

## §15. 约束

- 信息不全不得生成：任何关键环境、数据准备、操作路径、定位方式或验证粒度缺失，都必须先确认。
- 必须先读策略 Skill 再写用例。
- 必须挂载功能用例：每条 UC 必须有 `FunctionCaseID` 指向已存在的 FC。
- 双向索引必须同步：spec.md、`.case-index.json`、功能用例脑图三方关联信息一致。
- 不沉淀执行脚本：禁止生成 pytest、POM、Playwright Python/TypeScript、shell 脚本或其他自动化代码作为用例产物。
- 临时执行代码不得写入仓库；如需记录证据，只记录动作、请求、响应、截图路径、数据库验证结论和执行结果。
- 不修改项目已有业务逻辑代码。
