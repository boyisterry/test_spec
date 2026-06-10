# UI 自动化用例关联

> UI 用例在 UI 平台或项目 UI 自动化工具中创建。
> UI 用例映射追踪文件（不变）：`testspec/changes/<change>/specs/ui_case/spec.md`
> UI 用例规范按模块保存到：`ui_case/<一级模块>/<二级子模块>.md`（文档，单数 ui_case）。
> UI 自动化代码按模块顶层：`ui_cases/<一级模块>/pages|cases/...`（代码，复数 ui_cases）。
> 同步回写功能用例：`function_case/<一级模块>/<二级子模块>.md`

## UI 用例映射表

| 功能用例标题 | 模块路径 | UI 用例 ID | UI 用例名称 | 自动化状态 | UI 平台/工具 | 执行入口 | 负责人 |
| --- | --- | --- | --- | --- | --- | --- | --- |
|  |  | 待生成 |  | 已创建/已关联/待创建/待调试/不可自动化 |  |  |  |

## 回写到功能用例的标记格式

在对应功能用例条目下新增或更新：

```markdown
- UI自动化：已关联；UI用例ID：<id>；UI平台：<平台名>
```

如果暂时不能创建 UI 用例：

```markdown
- UI自动化：待生成；UI用例ID：待生成；UI平台：待确认；阻塞原因：<原因>
```

## TestSpec 追踪规范

## ADDED Requirements

### Requirement: <UI 自动化用例组>

<说明 UI 自动化覆盖范围、关联功能用例、页面路径和自动化价值。>

#### Scenario: <UI 自动化场景名称>
- **Linked Functional Case**: <功能用例标题>
- **Module**: <模块路径>
- **UI Case ID**: <UI 平台用例 ID 或待生成>
- **UI Case Name**: <UI 用例名称>
- **Automation Status**: <已创建/已关联/待创建/待调试/不可自动化>
- **Page/Flow**: <页面或流程>
- **Key Elements**: <关键元素>
- **Test Data**: <测试数据>
- **Execution Entry**: <执行入口>
- **Owner**: <负责人或待分配>

<!--
使用说明：
- 必须先读取 analysis.md、test_plan.md 和功能用例脑图。
- UI 用例必须与功能用例建立关联。
- 不得伪造 UI 平台用例 ID；没有权限或工具不可用时写“待生成/待确认”和阻塞原因。
- 回写功能用例时只增加 UI 自动化标记，不改变原功能用例语义。
-->
