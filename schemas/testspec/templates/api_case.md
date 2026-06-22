# 接口执行用例变更

> 基于 `analysis.md`、`test_plan.md` 和用户输入的接口文档生成。
> 接口用例规范按模块保存到：`api_case/<一级模块>/<二级子模块>.md`（一级模块=文件夹，二级子模块=md）。
> 当前变更追踪文件保存到（不变）：`testspec/changes/<change>/specs/api_case/spec.md`
> 执行层面不沉淀接口自动化脚本；执行时由模型基于用例临时编写接口调用或使用现有调试工具完成。

## ADDED Requirements

### Requirement: <接口或接口业务流>
<说明该接口或接口业务流的测试范围、风险、依赖和覆盖目标。>

#### Scenario: <接口场景名称>
- **CaseID**: AC-XXXXXX
- **FunctionCaseID**: FC-XXXXXX
- **Category**: <正向/反向/边界/流程串联/状态转换/数据依赖/异常>
- **Method/Path**: `<METHOD> <PATH>`
- **Headers/Auth**: <鉴权、Header、Token 来源，禁止硬编码敏感信息>
- **Request Params/Body**: <请求参数或请求体>
- **Execution Mode**: 模型临时编写接口调用并执行，不沉淀 pytest/allure/core/flow/case/data_layer 脚本
- **Knowledge Lookup**: 数据准备或操作路径不明确时，先查询 `knowledge/` 后再补全；仍缺失则标注“待确认”
- **数据准备**:
  - 【D1】<准备单个或多个测试数据、状态、角色、配置、依赖接口或清理方案>
- **操作步骤**:
  - 【S1】<按接口契约构造请求并发起调用>
  - 【S2】<按业务流需要继续调用后续接口或查询状态>
- **验证点**:
  - 【V1】【接口】<状态码、业务码、响应字段、错误码或消息验证>
  - 【V2】【逻辑】<业务规则、状态流转、权限、幂等或计算逻辑验证>
  - 【V3】【数据库】<数据库字段、记录数、副作用、落库/未落库或数据一致性验证>

<!--
使用说明：
- 必须先读取 analysis.md、test_plan.md 和用户提供的接口文档。
- 接口用例固定写入 specs/api_case/spec.md，并同步到项目根目录 api_case/<一级模块>/<二级子模块>.md。
- 修改已有接口用例时，先到 testspec/specs/api_case/spec.md 找到完整用例组块，复制到 MODIFIED Requirements 后再改；这里的 Requirements 是 TestSpec 底层增量段名称，不代表额外分析产物。
- 不生成、不更新、不要求沉淀 pytest/allure、core/flow/case/data_layer 等接口自动化脚本。
- 每个 Scenario 必须使用四级标题：#### Scenario: <名称>。
- 每条 Scenario 必须包含数据准备、操作步骤、验证点三个结构块。
- 验证点必须包含数据库和逻辑验证；确实不适用时写明原因。
-->
