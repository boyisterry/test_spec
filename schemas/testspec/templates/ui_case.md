# UI 执行用例关联

> UI 用例由模型调用 Playwright 工具即时执行，不沉淀 pytest、POM 或其他 UI 自动化脚本。
> UI 用例映射追踪文件（不变）：`testspec/changes/<change>/specs/ui_case/spec.md`
> UI 用例规范按模块保存到：`ui_case/<一级模块>/<二级子模块>.md`（文档，单数 ui_case）。
> 同步回写功能用例：`function_case/<一级模块>/<二级子模块>.md`

## UI 用例映射表

| 功能用例标题 | 模块路径 | UI 用例 ID | UI 用例名称 | 执行方式 | 状态 | 验证点摘要 | 负责人 |
| --- | --- | --- | --- | --- | --- | --- | --- |
|  |  | UC-XXXXXX/待生成 |  | 模型调用 Playwright 工具即时执行 | 已生成/待生成/待确认/不可执行 |  |  |

## 回写到功能用例的标记格式

在对应功能用例条目下新增或更新：

```markdown
- 关联UI用例：UC-XXXXXX（<场景简述>）
- UI执行：已生成；执行方式：模型调用 Playwright 工具
```

如果暂时不能创建 UI 用例：

```markdown
- 关联UI用例：无
- UI执行：待生成；执行方式：模型调用 Playwright 工具；阻塞原因：<原因>
```

## TestSpec 追踪规范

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
- **Execution Mode**: 模型调用 Playwright 工具即时操作浏览器，不沉淀 pytest/POM 脚本
- **Knowledge Lookup**: 数据准备或操作路径不明确时，先查询 `knowledge/` 后再补全；仍缺失则标注“待确认”
- **数据准备**:
  - 【D1】<准备单个或多个测试数据、角色、状态、配置、页面入口或鉴权状态>
- **操作步骤**:
  - 【S1】<打开页面、点击、输入、选择、提交、导航等 Playwright 可执行操作>
  - 【S2】<继续完成业务流程>
- **验证点**:
  - 【V1】【UI】<页面文案、组件状态、按钮显隐、URL 或交互反馈验证>
  - 【V2】【逻辑】<业务规则、状态流转、权限或计算逻辑验证>
  - 【V3】【数据库】<数据库字段、记录数、副作用、落库/未落库或数据一致性验证>

<!--
使用说明：
- 必须先读取 analysis.md、test_plan.md 和功能用例脑图。
- UI 用例必须与功能用例建立关联。
- 不得伪造 UI 用例 ID；没有页面路径、角色权限、测试数据或工具不可用时写“待生成/待确认”和阻塞原因。
- 不生成、不更新、不要求沉淀 ui_cases、pytest、POM、Playwright Python 脚本或执行入口。
- 回写功能用例时只增加 UI 执行标记和 UC 关联，不改变原功能用例语义。
- 每条 Scenario 必须包含数据准备、操作步骤、验证点三个结构块。
- 验证点必须包含数据库和逻辑验证；确实不适用时写明原因。
-->
