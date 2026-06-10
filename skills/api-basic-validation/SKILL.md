---
name: api-basic-validation
description: 接口基础验证测试策略参考，覆盖边界值、格式校验、空值、枚举、默认值、安全校验、组合参数、状态码、分页等基础验证方法。每一项都按【适用场景 / 测试方法（按数据类型拆分） / 验证点（标注 [接口]/[DB]/[日志]/[缓存] 数据源） / 注意事项】四段呈现，可直接套用。由 api-test-case-generator 按需调用，也可在为接口设计基础测试用例时直接使用。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.11"
---

# 接口基础验证策略

对单个接口全面验证入参合法性、出参正确性、分页行为与安全边界。

## 通用约定

- **验证点数据源标签**：每条验证点必须标注数据来源
  - `[接口]`：HTTP 响应状态码、body 字段、错误码/错误文案
  - `[DB]`：通过 SQL 直接查询数据库表行数、字段值、状态字段
  - `[日志]`：服务端业务日志（关键操作日志、风控日志、审计日志）
  - `[缓存]`：Redis / 本地缓存 key 的存在性与值
- **反向用例**：必须同时校验 `[接口]` 错误文案 + `[DB]` 未落库（或未变更），仅验证状态码不算通过
- **正向用例**：必须同时校验 `[接口]` 出参 + `[DB]` 实际数据一致

---

## 一、边界值

**适用场景**
- ✅ 入参带数值上下限（金额、数量、年龄、长度、单页条数等）
- ✅ 入参带长度限制的字符串字段（名称 6-20 位、凭据 8-32 位等）
- ✅ 入参为日期/时间且业务对时间范围有约束（活动起止、生日范围等）
- ❌ 不适用：纯枚举字段、布尔字段、外键 ID（这些用枚举/格式校验/空值覆盖）

**测试方法**

按入参数据类型分别造数：

- **整数型（int / long）**
  - 取值集：`Min-1 / Min / Min+1 / Max-1 / Max / Max+1`
  - 数据类型边界：`Integer.MAX_VALUE = 2147483647`、`Integer.MIN_VALUE = -2147483648`、`Long.MAX_VALUE = 9223372036854775807`
  - 特殊值：`0`、负数（业务允许时）、超大正数（用于 SQL 溢出验证）
- **小数型（float / double / BigDecimal）**
  - 精度边界：业务规定 2 位小数 → 传 `9.999`（验四舍五入或拒绝）、`9.99499`（验银行家舍入）
  - 浮点累积误差：`0.1 + 0.2` 是否被业务侧当成 `0.3` 处理（金额场景必查）
  - 科学计数法：`1e10` / `1.5E-5`（验是否被解析为合法数值）
  - 极小值：`0.0000001`（小于业务最小精度）
- **字符串型（string）**
  - 长度集：`length = 0 / 1 / Min-1 / Min / Min+1 / Max-1 / Max / Max+1`
  - 字符集：纯英文 / 纯中文 / 中英混合 / 数字 / 特殊符号 `!@#$%^&*` / emoji 😀 / 零宽字符 `\u200b` / 全角空格
  - 多字节边界：UTF-8 下中文占 3 字节，验证字段长度按"字符数"还是"字节数"计算
- **日期/时间型（date / datetime / timestamp）**
  - 闰年：`2024-02-29`（合法）vs `2023-02-29`（非法）
  - 月末：`2024-04-31`（4 月无 31）、`2024-02-30`
  - 跨年/跨月：起止时间分别在 `23:59:59 -> 00:00:01`
  - 时区：UTC vs 本地时区，DST 切换日（如美国 3 月第二个周日）
  - 时间戳精度：秒级 `10` 位 vs 毫秒级 `13` 位

**验证点**
- 等值/有效边界（Min, Max, Min+1, Max-1）：
  - `[接口]` 返回 `200` + 业务成功响应
  - `[DB]` 字段值与请求一致
- 越界值（Min-1, Max+1）：
  - `[接口]` 返回业务约定的错误码（通常 `400` 或自定义 code），且 `message` 必须包含具体字段名 + 越界提示（如 `"金额不能超过 99999.99"`）
  - `[DB]` 不产生新记录 / 原记录不被修改
- 数据类型物理边界（`Integer.MAX_VALUE+1`）：
  - `[接口]` 不能返回 `500` 或 stacktrace；必须被参数校验拦截
  - `[日志]` 无 `NumberFormatException` / `ArithmeticException` 等异常堆栈
- 浮点精度场景：
  - `[DB]` 字段精度与业务定义一致（如 `DECIMAL(10,2)`），不出现 `9.9899999...`

**注意事项**
- ⚠️ 别只测"业务上下限"忘了"数据类型上下限"——很多 `Integer` 字段没做范围校验，传 `Long.MAX_VALUE` 会触发 `500`
- ⚠️ 金额类小数必须用 `BigDecimal` 思维出题，不要用 `double` 字面量造数（避免测试代码自身误差）
- ⚠️ 字符串长度边界必须确认业务定义是"字符数"还是"字节数"——文档默认按字符，但 DB 列定义可能按字节
- ⚠️ 日期闰年必须真造 `2024-02-29`，不要用 `now()` 偷懒

---

## 二、格式校验

**适用场景**
- ✅ 入参带格式约束的字段：手机号、邮箱、身份证、IP、URL、UUID、银行卡号、车牌号
- ✅ 入参为枚举字符串但需校验大小写敏感性（如 `ACTIVE` vs `active`）
- ✅ 入参类型在文档约定与 JSON 实际传输不一致的场景（数字传字符串）
- ❌ 不适用：自由文本字段（如评论、描述）

**测试方法**

- **正则/格式校验**
  - 遍历 PRD 每一个格式约束，构造**恰好不满足**的反例：
    - 手机号：`1234567890`（11 位但首位非 1）、`138123456789`（12 位）、`1381234567a`（含字母）
    - 邮箱：`a@b`（缺顶级域名）、`@b.com`（缺用户名）、`a@b..com`（连续点）
    - IP：`256.0.0.1`、`1.1.1`、`1.1.1.1.1`
    - 身份证：校验位错误的 18 位、生日不合法（`19990230`）
- **大小写敏感性**
  - 同一枚举传 `ACTIVE` / `Active` / `active` / `aCtIvE`，验证是否都识别或仅识别约定大小写
- **类型互传**（弱类型场景）
  - `Integer` 字段传 `"123"`（字符串数字）→ 验是否被自动转换
  - `String` 字段传 `123`（数字）→ 验是否被自动转换为 `"123"`
  - `Boolean` 字段传 `"true"` / `1` / `"1"` / `"yes"` → 验解析规则
- **特殊字符注入**
  - SQL 注入字符：`' OR 1=1 --`、`"; DROP TABLE users;`
  - XSS 字符：`<script>alert(1)</script>`、`javascript:void(0)`
  - 控制字符：`\n` `\r` `\t` `\0`

**验证点**
- 格式不符的反例：
  - `[接口]` 返回 `400` + 错误文案明确指出"字段名 + 格式错误"（如 `"手机号格式不正确"`）
  - `[DB]` 不产生记录
- 大小写敏感测试：
  - `[接口]` 行为与 PRD 一致（约定不敏感时 4 种写法均成功；敏感时仅约定写法成功）
- 类型互传：
  - `[接口]` 与正确类型传参的响应**完全等价**（status / body / 字段值），或返回 `400` 类型错误
  - `[DB]` 落库字段类型/值正确（不出现 `"123"` 被存为 `0` 的情况）
- 注入字符：
  - `[DB]` 字段值原样保存（按字符串转义后存入），未被作为 SQL 执行
  - `[接口]` 返回结果中字段值需做 HTML 转义或前端按字符串渲染

**注意事项**
- ⚠️ 反向用例不要只测"明显错误"，要测"差一点点"的场景（如手机号 11 位但首位为 0）
- ⚠️ 类型互传需结合后端框架——Spring Boot 默认 `@RequestBody` 类型严格，`@RequestParam` 类型宽松，行为可能不一致
- ⚠️ 注入字符场景必须配合 `[DB]` 校验，不能只看 `[接口]` 响应

---

## 三、空值

**适用场景**
- ✅ 所有入参字段（必填、非必填都需要测，但用法不同）
- ✅ 嵌套对象字段、数组字段（空对象 `{}` / 空数组 `[]` 也算空值变体）

**测试方法**

对每一个入参，按"空值变体"逐个传：
- `null`（JSON null）
- `""`（空字符串）
- `" "`（单个空格）
- `"   "`（多个空格）
- `"\n"` / `"\t"` / `"\r\n"`（换行/制表/回车换行）
- 字段缺失（JSON 中不传该 key）
- 空数组 `[]` / 空对象 `{}`（针对集合/对象字段）

**验证点**
- **必填字段**传空值变体：
  - `[接口]` 返回 `400` + 错误文案明确指出"字段名 + 不能为空"
  - 注意区分 `null` 与 `字段缺失`：部分框架对二者行为不同（如 Jackson 默认认为缺失字段为 `null`，但 `@NotNull` vs `@NotBlank` 行为不同）
  - `[DB]` 不落库
- **非必填字段**传空值变体：
  - `[接口]` 返回 `200` + 业务正常
  - `[DB]` 字段为 `NULL` 或默认值（按 PRD 定义，不应该为 `""`/` "`等"伪空"）
- **空格/换行**特殊场景：
  - 校验是否做了 `trim()` —— 传 `"  abc  "` 后 `[DB]` 应保存 `"abc"`（按业务规范）

**注意事项**
- ⚠️ `@NotNull` 仅拦截 `null`，不拦截 `""` 和 `" "`；`@NotBlank` 才能拦截全空白字符串
- ⚠️ 嵌套对象字段的空值要测三层：父对象 `null` / 父对象 `{}` / 子字段 `null`
- ⚠️ 数组字段的"空"：`null` / `[]` / `[null]`（含一个 null 元素）行为可能不同

---

## 四、枚举

**适用场景**
- ✅ 入参为有限枚举（性别、订单状态、支付方式、币种）
- ✅ 入参为业务码（错误码、消息类型、设备类型）
- ❌ 不适用：开放字符串字段（如标题、描述）

**测试方法**

- **枚举内合法值**：遍历枚举列表每一个值，分别传入
- **枚举外非法值**：
  - 字符串枚举：传 `"NOT_EXIST"` / 数字 `123`（类型混传）
  - 数字枚举：传 `-1` / `999` / 小数 `1.5`
- **大小写**：参考"格式校验"的大小写敏感性
- **历史已下线枚举**：传"曾经存在但现已废弃"的枚举值，验证是否被拦截

**验证点**
- 合法枚举：
  - `[接口]` 业务正常 + `[DB]` 字段值与传入一致
- 非法枚举：
  - `[接口]` 返回 `400` + 错误文案应明确列出"合法枚举值范围"，便于调用方修正
  - `[DB]` 不落库
- 已下线枚举：
  - `[接口]` 返回 `400` + 提示"枚举已废弃"或同非法处理

**注意事项**
- ⚠️ 错误文案中**应列出合法枚举范围**——这是接口可用性的重要指标，缺失时应作为缺陷上报
- ⚠️ 数据库表如用 `tinyint` 存枚举，要额外测 `128` / `-129`（超 `tinyint` 范围）

---

## 五、默认值

**适用场景**
- ✅ 入参为非必填且 PRD 明确约定了默认值（pageSize 默认 20、status 默认 `ACTIVE`）
- ❌ 不适用：必填字段、无默认值的非必填字段

**测试方法**

对每一个有默认值的入参，分别测：
- 不传该字段（JSON 中不出现该 key）
- 传 `null`
- 传 `""`（空字符串，仅字符串型）

**验证点**
- 三种"未传"场景的行为应**完全一致**：
  - `[接口]` 返回结果与"显式传默认值"的结果**字段级一致**
  - `[DB]` 字段值 = PRD 约定的默认值（不能是 `NULL` 或 `""`）
- 默认值生效时机：
  - 默认值由"接口层"还是"DB 层"填充，需在接口反向工程时确认
  - 若 DB 层默认值，`[DB]` 表 DDL 需有 `DEFAULT` 子句

**注意事项**
- ⚠️ `null` 和"字段缺失"不要混为一谈——前端可能显式传 `null` 表达"清空"语义，与"使用默认值"是两回事
- ⚠️ 默认值变更是**破坏性变更**，回归时需关注上下游依赖

---

## 六、安全校验

**适用场景**
- ✅ 所有需要鉴权的接口（绝大多数业务接口）
- ✅ 涉及多角色（高权限/低权限/访客）权限隔离的接口
- ❌ 不适用：开放接口（健康检查、项目鉴权入口本身）

**测试方法**

| 场景 | 操作 |
|------|------|
| 无 token | 请求头不带 `Authorization` |
| 空 token | `Authorization: Bearer` （空字符串）|
| 篡改 token | 在合法 token 中改一个字符（破坏签名） |
| 过期 token | 使用已过 TTL 的 token（手动构造 `exp` 字段或用旧 token） |
| 无权限角色 | 用低权限角色 token 调高权限接口；用 A 租户 token 调 B 租户数据 |
| 越权水平访问 | A 用户的 token 查 B 用户的资源 ID |
| 越权垂直访问 | 低权限角色 token 调用高权限专属接口 |
| token 撤销 | 鉴权状态清理后继续用旧 token |

**验证点**
- 鉴权失败：
  - `[接口]` 返回 `401`（未认证）或 `403`（无权限）—— 注意区分语义
  - `[接口]` 错误文案不应泄露内部信息（如"token 第 5 字节签名错误"是泄露）
  - `[DB]` 不产生任何业务数据，不读取任何越权数据
  - `[日志]` 应记录鉴权失败日志（用于风控分析），含来源 IP / userId
- 越权场景：
  - `[接口]` 返回 `403` + 通用文案"无权限访问该资源"（不能返回 `404`，会暴露资源是否存在）
  - `[日志]` 记录越权审计日志

**注意事项**
- ⚠️ `401` vs `403` 容易混用——前者是"我不知道你是谁"，后者是"知道你是谁但你不能"
- ⚠️ 水平越权最容易漏测（同角色不同数据隔离），必须准备**两个同角色上下文 + 各自资源**
- ⚠️ token 过期测试需关注**刷新 token 的边界**——access_token 过期但 refresh_token 有效时应返回特定错误码

---

## 七、组合参数

**适用场景**
- ✅ 接口存在多个互相影响的入参（如查询接口的 `startTime` + `endTime` + `status` + `userId`）
- ✅ 接口存在互斥参数（"按 ID 查"和"按名称查"二选一）
- ✅ 接口存在依赖参数（传 A 必传 B）
- ❌ 不适用：单参数接口

**测试方法**

- **正交组合**：用正交表（如 L9）减少组合数，覆盖每对参数的两两组合
- **互斥组合**：同时传两个互斥参数，验证错误处理
- **依赖组合**：仅传依赖参数中的一部分（如传 A 不传 B），验证报错
- **全空组合**：所有非必填参数都不传（仅传必填或鉴权）
- **极端组合**：所有参数都传最大值/边界值

**验证点**
- 合法组合：
  - `[接口]` 返回结果**字段级符合**该组合下的业务预期（如 `status=ACTIVE` + `startTime` 过滤后返回的列表，每条记录的 status 都是 ACTIVE 且时间在范围内）
  - `[DB]` 通过 SQL 直接查询的结果与接口返回**条数 + 内容**一致
- 互斥组合：
  - `[接口]` 返回 `400` + 文案明确指出"X 与 Y 不可同时使用"
- 依赖组合：
  - `[接口]` 返回 `400` + 文案明确指出"使用 A 时必须同时提供 B"

**注意事项**
- ⚠️ 不要测"全排列"——参数多时组合爆炸，用正交表/Pairwise 工具
- ⚠️ 组合用例必须配 `[DB]` 直查对比，不能只看接口自身返回（接口可能内部 bug 导致过滤条件未生效）

---

## 八、状态码

**适用场景**
- ✅ 所有 RESTful 接口
- ✅ 文档约定了状态码语义的接口

**测试方法**

遍历 PRD/接口文档列出的**每一种**异常和正常场景，构造对应输入：

| 期望状态码 | 构造方式 |
|-----------|---------|
| `200` | 正常请求 |
| `201` | 创建类接口的成功响应 |
| `204` | 删除类接口的成功响应（无 body）|
| `400` | 参数校验失败 |
| `401` | 无 token / token 失效 |
| `403` | 有 token 但无权限 |
| `404` | 资源 ID 不存在 |
| `409` | 资源冲突（如重复创建）|
| `422` | 业务规则校验失败（参数格式对但业务不允许）|
| `429` | 触发限流 |
| `500` | **不应该出现**——出现即缺陷 |
| `503` | 依赖服务不可用（造场景：mock 下游超时）|

**验证点**
- `[接口]` 状态码与文档定义**逐一比对**，不一致即缺陷
- `[接口]` 响应 body 中的业务 code 与 HTTP 状态码语义一致（不应出现 `HTTP 200` + `body.code = -1` 的反模式，除非业务约定）
- `[日志]` `5xx` 必须有详细异常堆栈用于排查；`4xx` 可以无堆栈（属正常用户错误）

**注意事项**
- ⚠️ `404` vs `403` 在安全场景下选择不同——返回 `404` 可隐藏资源存在性
- ⚠️ `422` 是 `400` 的细分，如果团队不区分则统一用 `400`
- ⚠️ 看到 `500` 必须当缺陷处理，不可在用例中"接受 500 为预期"

---

## 九、分页

**适用场景**
- ✅ 列表查询接口（带 `pageNum` / `pageSize` 或 `offset` / `limit`）
- ✅ 游标分页接口（带 `cursor` / `nextToken`）
- ❌ 不适用：单条详情接口

**测试方法**

| 场景 | 操作 |
|------|------|
| 默认分页 | 不传分页参数 |
| 首页 | `pageNum=1, pageSize=20` |
| 尾页 | `pageNum = ceil(total/pageSize)` |
| 超尾页 | `pageNum` 远超总页数 |
| pageNum 边界 | `0` / 负数 / 超大正数（`Integer.MAX_VALUE`）|
| pageSize 边界 | `0` / 负数 / `1` / 业务约定最大值 / 超过最大值 / `Integer.MAX_VALUE` |
| 无数据 | 构造无结果的查询条件 |
| 排序 | 不传/传合法字段/传非法字段/多字段组合排序 |
| 数据中途变更 | 第 1 页查询完后插入新数据，再查第 2 页（验证是否漏数据/重复数据）|

**验证点**

| 验证项 | 数据源 | 校验点 |
|--------|--------|--------|
| total 一致性 | `[DB]` SQL `count(*)` | `接口.total == DB.count(*)`，过滤条件相同 |
| totalPages 计算 | `[接口]` | `totalPages == ceil(total / pageSize)` |
| 非尾页 size | `[接口]` | `list.length == pageSize` |
| 尾页 size | `[接口]` | `list.length == total % pageSize`（余数为 0 时 == pageSize）|
| 超尾页 | `[接口]` | 返回空列表 `[]`，**不可返回最后一页数据**（产品决策需在 PRD 明确）|
| 超大 pageSize | `[接口]` | 强制截断到最大值（如 1000），返回 `[接口]` 提示已截断；防止内存溢出/慢查询 |
| pageNum=0/负数 | `[接口]` | 返回 `400` 或自动纠偏为 `1`（按规范）|
| 无数据 | `[接口]` | 返回 `{list: [], total: 0, totalPages: 0}`，**严禁返回 `null`** |
| 默认排序 | `[DB]` 与 `[接口]` | 不传排序时，接口返回顺序与 DB 默认排序（通常 `id desc` 或 `create_time desc`）一致，保证分页确定性 |
| 排序非法字段 | `[接口]` | 返回 `400` + 列出合法排序字段，**严禁直接拼接到 SQL**（注入风险）|

**注意事项**
- ⚠️ 大数据量分页性能：`pageNum` 越大越慢（`OFFSET` 性能问题），需测 `pageNum=1000` 时的响应时间
- ⚠️ 翻页过程中数据变更场景容易漏测，必须造"翻页中插入"的并发场景
- ⚠️ 游标分页（`cursor`）与传统分页测试方法不同——游标场景重点测"游标失效""游标跨数据集"

---

## 验证手册：如何执行验证 + 验证点设计 + 示例

> 本章节回答两个核心问题：①每类验证点**怎么真正验证到位**（执行手段）；②如何**设计验证点**（粒度、数据源选择、断言写法），并配可直接套用的代码示例。

### 一、验证手段（按数据源标签）

#### `[接口]`：HTTP 响应验证

**验证手段**：请求接口后断言响应码、业务码、字段值、错误文案

**设计要点**
- 状态码与业务码**双断言**：HTTP `200` 不代表业务成功（如返回 `{"code": -1, "msg": "失败"}`）
- 错误文案断言要**包含字段名 + 具体原因**，避免断言过宽（`"成功"` 之类的关键字会误命中）
- 字段值断言要**精确比对**，不要只断言"非空"

**代码示例**
```python
# ✅ 推荐：完整断言（状态码 + 业务码 + 错误文案 + 字段精确值）
res = api.create_order(amount=99999.99 + 0.01)  # Max+1 越界
ua.assert_equal(400, res["status_code"], "HTTP 状态码")
ua.assert_equal("PARAM_INVALID", res["body"]["code"], "业务错误码")
ua.assert_in("金额不能超过 99999.99", res["body"]["msg"], "错误文案含字段名+具体原因")
ua.assert_is_none(res["body"].get("data"), "失败时 data 应为 null")

# ❌ 反模式：仅断言状态码
assert res["status_code"] == 400  # 业务码乱了/文案错了无法发现
```

#### `[DB]`：数据库直查验证

**验证手段**：执行 SQL 直接查表，验证行数、字段值、关联表

**设计要点**
- 反向用例：用 `SELECT COUNT(*) WHERE 业务键 = X` 验证**未落库**（结果为 0）
- 正向用例：查目标行的所有关键字段，与请求对照
- 状态变更：用 `UPDATE...returning` 或先查再断言 `affected_rows`
- **必须在事务结束后**查询，避免读到未提交数据

**代码示例**
```python
# ✅ 推荐：反向用例校验未落库
def test_amount_exceeds_max_should_not_persist(db):
    biz_id = uuid.uuid4().hex
    res = api.create_order(biz_id=biz_id, amount=999999.99)  # 越界
    ua.assert_equal(400, res["status_code"], "接口返回")
    # DB 兜底：确认未落库
    count = db.execute("SELECT COUNT(*) FROM t_order WHERE biz_id=%s", (biz_id,)).fetchone()[0]
    ua.assert_equal(0, count, "[DB] 越界请求不应落库")

# ✅ 推荐：正向用例字段级对账
def test_create_order_field_persistence(db):
    payload = {"biz_id": "T001", "amount": Decimal("100.50"), "status": "PENDING"}
    api.create_order(**payload)
    row = db.execute("SELECT amount, status FROM t_order WHERE biz_id='T001'").fetchone()
    ua.assert_equal(Decimal("100.50"), row["amount"], "[DB] 金额精度无损")
    ua.assert_equal("PENDING", row["status"], "[DB] 初始状态正确")
```

#### `[日志]`：业务日志验证

**验证手段**：抓取 ELK / 文件日志 / mock 日志框架，按 traceId 关联

**设计要点**
- 鉴权失败、风控拦截、参数异常等场景**必须有日志**作为审计证据
- `5xx` 必须含异常堆栈；`4xx` 不应含堆栈（属正常用户错误）
- 日志中**禁止泄露敏感信息**（凭据、完整身份证、token 完整值）

**代码示例**
```python
# ✅ 推荐：通过 traceId 串联接口 + 日志
def test_invalid_token_audit_log(log_collector):
    trace_id = "trace-" + uuid.uuid4().hex
    res = api.call(headers={"X-Trace-Id": trace_id, "Authorization": "Bearer tampered"})
    ua.assert_equal(401, res["status_code"])
    logs = log_collector.fetch(trace_id=trace_id, level="WARN", since="-30s")
    ua.assert_true(any("token signature invalid" in l for l in logs), "[日志] 应记录鉴权失败原因")
    # 安全反断言：日志不能泄露 token 明文
    ua.assert_false(any("Bearer tampered" in l for l in logs), "[日志] 不能输出完整 token")
```

#### `[缓存]`：Redis / 本地缓存验证

**验证手段**：直连 Redis 客户端，断言 key 的存在性、值、TTL

**设计要点**
- 写操作场景：验证缓存 key 是否被正确**写入/失效/过期**
- 幂等键：验证 key 在 TTL 内存在
- 失效场景：删除/更新数据后，对应缓存 key 必须**消失或更新**

**代码示例**
```python
# ✅ 推荐：缓存写入 + TTL 双断言
def test_idempotency_key_in_redis(redis_client):
    idem_key = "idem:order:" + uuid.uuid4().hex
    api.create_order(idempotency_key=idem_key, amount=100)
    raw = redis_client.get(f"idempotency:{idem_key}")
    ua.assert_is_not_none(raw, "[缓存] 幂等键应被写入")
    ttl = redis_client.ttl(f"idempotency:{idem_key}")
    ua.assert_true(0 < ttl <= 86400, "[缓存] TTL 应在 0 ~ 24h 之间")

# ✅ 推荐：失效场景验证缓存清除
def test_update_order_invalidates_cache(redis_client):
    redis_client.set("order:detail:T001", "old_data", ex=3600)  # 预置缓存
    api.update_order("T001", status="PAID")
    cached = redis_client.get("order:detail:T001")
    ua.assert_is_none(cached, "[缓存] 更新后旧缓存应被清除")
```

### 二、验证点设计原则

#### 原则 1：每条验证点 = 一个明确断言 + 一个数据源

**反模式**：`assert res == expected` （太粗，看不出验的是什么）
**正模式**：`ua.assert_equal(expected, res["body"]["amount"], "[接口] 金额字段精确值")`

#### 原则 2：正/反向用例验证点配对

| 用例方向 | `[接口]` 验证点 | `[DB]` 验证点 |
|---------|-----------------|----------------|
| 正向 | 状态码=200 + 业务码=success + 关键字段值 | 目标行存在 + 字段值与请求一致 |
| 反向 | 状态码=4xx + 错误码 + 错误文案含字段名 | 目标行不存在 / 原行未变更 |

#### 原则 3：边界值验证点设计模板

每个边界值字段至少包含 6 个验证点（Min-1 / Min / Min+1 / Max-1 / Max / Max+1），每个值都要 `[接口]` + `[DB]` 双断言：

```python
@pytest.mark.parametrize("amount,expected_status,expected_db_count", [
    (Decimal("-0.01"), 400, 0),     # Min-1: 越界
    (Decimal("0.00"),  200, 1),     # Min: 有效边界
    (Decimal("0.01"),  200, 1),     # Min+1: 内侧边界
    (Decimal("99999.98"), 200, 1),  # Max-1: 内侧边界
    (Decimal("99999.99"), 200, 1),  # Max: 有效边界
    (Decimal("100000.00"), 400, 0), # Max+1: 越界
])
def test_amount_boundary_matrix(db, amount, expected_status, expected_db_count):
    biz_id = uuid.uuid4().hex
    res = api.create_order(biz_id=biz_id, amount=amount)
    ua.assert_equal(expected_status, res["status_code"], f"[接口] amount={amount}")
    count = db.execute("SELECT COUNT(*) FROM t_order WHERE biz_id=%s", (biz_id,)).fetchone()[0]
    ua.assert_equal(expected_db_count, count, f"[DB] amount={amount} 应{'落库' if expected_db_count else '不落库'}")
```

#### 原则 4：枚举验证点设计模板

合法枚举逐个验业务行为，非法枚举验拒绝 + 错误文案含合法值列表：

```python
@pytest.mark.parametrize("status", ["PENDING", "APPROVED", "REJECTED"])  # 合法枚举
def test_query_by_legal_status(db, status):
    api.seed_order(status=status)
    res = api.query_orders(status=status)
    for item in res["body"]["list"]:
        ua.assert_equal(status, item["status"], f"[接口] 列表项状态应=={status}")

def test_illegal_enum_rejected():
    res = api.query_orders(status="UNKNOWN_VALUE")
    ua.assert_equal(400, res["status_code"], "[接口] 非法枚举应被拒绝")
    ua.assert_in("PENDING", res["body"]["msg"], "[接口] 错误文案应列出合法值，便于调用方修正")
    ua.assert_in("APPROVED", res["body"]["msg"])
```

#### 原则 5：分页验证点设计模板

```python
def test_pagination_math_consistency(db):
    db.seed_orders(count=23)
    page_size = 10
    # [DB] 真值
    db_total = db.execute("SELECT COUNT(*) FROM t_order").fetchone()[0]
    # 翻每一页累加
    all_ids = []
    for page in range(1, 4):
        res = api.query_orders(pageNum=page, pageSize=page_size)
        ua.assert_equal(db_total, res["body"]["total"], f"[接口] total 必须等于 [DB] count(*)")
        ua.assert_equal(3, res["body"]["totalPages"], "[接口] totalPages = ceil(23/10) = 3")
        if page < 3:
            ua.assert_equal(page_size, len(res["body"]["list"]), "[接口] 非尾页 size==pageSize")
        else:
            ua.assert_equal(3, len(res["body"]["list"]), "[接口] 尾页 size==total%pageSize")
        all_ids.extend([x["id"] for x in res["body"]["list"]])
    # 翻完无重复无遗漏
    ua.assert_equal(db_total, len(set(all_ids)), "[接口] 全量翻页 ID 唯一且总数对齐")

def test_overflow_page_returns_empty():
    res = api.query_orders(pageNum=99999, pageSize=10)
    ua.assert_equal([], res["body"]["list"], "[接口] 超尾页严禁返回最后一页或 null")
```

---

## 用例设计原则

1. **每个测试方法独立可执行**，无执行顺序依赖
2. **反向用例必须验证 `[接口]` 错误文案 + `[DB]` 不落库**，不仅验证状态码
3. **正向用例必须配 `[DB]` 直查对比**，不能只信接口自身返回
4. **分页用例必须验证 total/totalPages 数学一致性 + DB count(*) 对齐**
5. **每条用例验证点都要标注数据源标签** `[接口]` / `[DB]` / `[日志]` / `[缓存]`
6. **每条验证点 = 明确断言 + 明确数据源**，断言信息包含字段名与具体原因
