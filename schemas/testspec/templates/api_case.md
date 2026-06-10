# 接口自动化用例变更

> 基于 `analysis.md`、`test_plan.md` 和用户输入的接口文档生成。
> 接口用例规范按模块保存到：`api_case/<一级模块>/<二级子模块>.md`（一级模块=文件夹，二级子模块=md）。
> 接口自动化代码保持四层结构（模块顶层）：`core/<模块名>/`、`flow/<模块名>/`、`case/<模块名>/`、`data_layer/<模块名>/`。
> 当前变更追踪文件保存到（不变）：`testspec/changes/<change>/specs/api_case/spec.md`

## ADDED Requirements

### Requirement: <接口或接口业务流>
<说明该接口或接口业务流的测试范围、风险、依赖和自动化覆盖目标。>

#### Scenario: <接口场景名称>
- **Category**: <正向/反向/边界/流程串联/状态转换/数据依赖/异常>
- **Method/Path**: `<METHOD> <PATH>`
- **Headers/Auth**: <鉴权、Header、Token 来源>
- **Request Params/Body**: <请求参数或请求体>
- **Preconditions**: <前置条件>
- **Test Data**: <测试数据来源，优先参数化或 data_layer>
- **Steps**: <执行步骤>
- **Expected Response**: <预期响应>
- **Assertions**: <状态码、业务码、消息、字段、数据一致性、副作用等断言>
- **Automation Mapping**: <core/flow/case/data_layer 建议映射>

<!--
使用说明：
- 必须先读取 analysis.md、test_plan.md 和用户提供的接口文档。
- 接口自动化用例固定写入 specs/api_case/spec.md。
- 最终接口自动化用例或自动化设计同步写入项目根目录 api_case/<一级模块>/<二级子模块>.md。
- 修改已有接口用例时，先到 testspec/specs/api_case/spec.md 找到完整用例组块，复制到 MODIFIED Requirements 后再改；这里的 Requirements 是 TestSpec 底层增量段名称，不代表额外分析产物。
- 接口自动化代码需遵循 api-test-case-generator 技能：pytest + allure，core -> flow -> case，可选 data_layer。
- 每个 Scenario 必须使用四级标题：#### Scenario: <名称>。
-->
