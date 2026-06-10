---
name: ui-boundary-validation
description: Web UI 边界值与输入约束专项测试策略，覆盖数值/长度/时间边界、格式校验、空值、枚举、默认值、必填校验等输入侧专项。每一项按【适用场景 / 测试方法（按字段类型拆分） / 验证点（标注 [DOM]/[网络]/[Console]/[URL]/[Storage] 数据源） / 注意事项】四段呈现，并配 Playwright 代码示例。由 ui-playwright-test 按需调用，也可在为表单/输入组件设计 UI 用例时直接使用。关键词：UI边界、输入边界、字符长度、emoji、零宽字符、闰年、必填校验、字符计数、下拉枚举、表单校验。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.11"
---

# Web UI 边界值与输入约束专项策略

对单个表单或输入组件全面验证字段边界、格式、空值、枚举与默认值的 UI 行为。

## 通用约定

- **数据源标签**：每条验证点必须标注数据来源 `[DOM]` / `[网络]` / `[Console]` / `[URL]` / `[Storage]`
- **正反向配对**：边界值用例必须同时校验 `[DOM]` 错误样式 + 错误文案 + `[网络]` 请求未发出（或被拒）
- **auto-retry 优先**：使用 `expect(...).to_have_text(...)` 而非 `time.sleep + assert`，禁用手动 `sleep`

---

## 一、数值边界

**适用场景**
- ✅ 输入框带最小值/最大值（金额、数量、年龄、库存等）
- ✅ 步进器（spinner）、滑块（slider）类组件
- ❌ 不适用：纯枚举字段（用第四节"枚举"覆盖）

**测试方法**

按数据类型分别造数：

- **整数型**
  - 取值集：`Min-1 / Min / Min+1 / Max-1 / Max / Max+1`
  - 数据类型边界：`Integer.MAX_VALUE = 2147483647`、`Long.MAX_VALUE`
  - 特殊值：`0`、负数（业务允许时）、超大正数
- **小数型**
  - 精度边界：业务规定 2 位小数 → 输入 `9.999`（验四舍五入或拒绝）、`9.99499`（验银行家舍入）
  - 浮点累积：`0.1 + 0.2`（金额场景必查）
  - 科学计数法：`1e10` / `1.5E-5`
  - 极小值：`0.0000001`

**验证点**
- 输入超限被拦截：`[DOM]` 输入 `Max+1` 时输入框值停在 `Max` 或显示警告
- 失焦校验：`[DOM]` 失焦后显示错误样式（`is-error`）+ 文案
- 提交拦截：`[网络]` 输入越界时点击提交，请求未发出
- 字符计数：`[DOM]` 计数器实时更新

**代码示例**

```python
import pytest
from playwright.sync_api import expect

@pytest.mark.parametrize("input_val, expect_pass, expect_msg", [
    ("0", False, "金额必须大于 0"),       # Min-1
    ("0.01", True, None),                  # Min
    ("9999.99", True, None),               # Max
    ("10000", False, "金额不得超过 9999.99"),  # Max+1
    ("9.999", False, "金额最多 2 位小数"),     # 精度越界
])
def test_amount_boundary(page, input_val, expect_pass, expect_msg):
    field = page.get_by_label("金额")
    field.fill(input_val)
    field.blur()
    if expect_pass:
        expect(page.locator(".el-form-item__error")).to_have_count(0)
    else:
        expect(page.locator(".el-form-item__error")).to_contain_text(expect_msg)
```

**注意事项**
- ⚠️ 部分前端框架（受控组件）`fill()` 不触发 `change`，需用 `type()` 逐字符或 JS setter
- ⚠️ 货币字段必须明确单位（元/分），按"分"存储但按"元"展示时边界值要换算
- ⚠️ 输入越界拦截策略要明确：截断/拒绝/允许后弹错（业务侧定义）

---

## 二、长度边界

**适用场景**
- ✅ 文本输入框、textarea、富文本字段
- ✅ 含字符计数器的字段（如"剩余 X 字"）

**测试方法**

- 长度集：`length = 0 / 1 / Min-1 / Min / Min+1 / Max-1 / Max / Max+1`
- 字符集：纯英文 / 纯中文 / 中英混合 / 数字 / 特殊符号 `!@#$%^&*` / emoji 😀 / 零宽字符 `​` / 全角空格
- 多字节边界：UTF-8 中文占 3 字节，验证字段长度按"字符"还是"字节"计算

**验证点**
- 上限实时拦截：`[DOM]` 输入第 `Max+1` 字符时 `input.value.length === Max`
- 字符计数：`[DOM]` 计数器显示 `200/200`
- 失焦提示：`[DOM]` 字段未达 `Min` 时显示"至少 N 字"
- 提交拦截：`[网络]` 字段未达 `Min` 时点击提交，请求未发出

**代码示例**

```python
@pytest.mark.parametrize("input_value, expected_value, expect_warning", [
    ("a" * 199, "a" * 199, False),     # Max-1
    ("a" * 200, "a" * 200, False),     # Max
    ("a" * 201, "a" * 200, True),      # Max+1：被截断 + 显示警告
])
def test_textarea_length_limit(page, input_value, expected_value, expect_warning):
    field = page.get_by_label("驳回原因")
    field.fill(input_value)
    actual = field.input_value()
    assert actual == expected_value, f"实际长度={len(actual)}，应={len(expected_value)}"
    counter = page.get_by_test_id("char-counter")
    expect(counter).to_have_text(f"{len(expected_value)}/200")
    if expect_warning:
        expect(page.locator(".limit-warning")).to_be_visible()

def test_chinese_byte_count(page):
    """验证中文是按字符计数还是按字节计数"""
    field = page.get_by_label("姓名")
    field.fill("张三李四王五赵六孙七周八吴九")  # 12 个中文字符
    actual = field.input_value()
    # 业务规定 ≤ 20 字符 → 按字符计数应允许 12 字
    assert len(actual) == 12
```

**注意事项**
- ⚠️ 中英文混合长度计算需明确"按字符还是按字节"（前后端必须一致）
- ⚠️ emoji 在不同浏览器下字符长度不同（surrogate pair）
- ⚠️ 零宽字符 `​` 是常见绕过手段，需明确是否过滤

---

## 三、时间/日期边界

**适用场景**
- ✅ 日期选择器（DatePicker）、时间选择器、日期范围选择器
- ✅ 字段对日期范围有约束（活动起止、生日范围、可预约日期）

**测试方法**

- 闰年：`2024-02-29`（合法）vs `2023-02-29`（非法）
- 月末：`2024-04-31`（4 月无 31 日）、`2024-02-30`
- 跨年/跨月：起止时间分别在 `23:59:59 → 00:00:01`
- 时区：UTC vs 本地时区，DST 切换日
- 业务边界：开始 = 今天、结束 = 今天、开始 > 结束

**验证点**
- 不可选日期：`[DOM]` 日历组件中禁用日期 `aria-disabled="true"`
- 跨年跨月：`[DOM]` 范围选择器选中跨年区间，显示正确
- 起止反序：`[DOM]` 显示"结束日期不能早于开始日期"
- 提交：`[网络]` 越界时点击提交，请求未发出

**代码示例**

```python
def test_disabled_past_dates(page):
    """验证不可选过去日期"""
    page.get_by_label("活动开始日期").click()
    yesterday_btn = page.locator(f".el-date-table td[aria-label='昨天']")
    expect(yesterday_btn).to_have_attribute("aria-disabled", "true")

def test_leap_year_feb_29(page):
    """验证闰年 2 月 29 日可选，平年不可选"""
    page.get_by_label("生日").fill("2024-02-29")
    page.get_by_label("生日").blur()
    expect(page.locator(".el-form-item__error")).to_have_count(0)

    page.get_by_label("生日").fill("2023-02-29")
    page.get_by_label("生日").blur()
    expect(page.locator(".el-form-item__error")).to_contain_text("非法日期")

def test_end_before_start(page):
    """验证结束日期早于开始日期被拦截"""
    page.get_by_label("开始日期").fill("2026-06-15")
    page.get_by_label("结束日期").fill("2026-06-10")
    page.get_by_role("button", name="提交").click()
    expect(page.locator(".el-form-item__error")).to_contain_text("结束日期不能早于开始日期")
```

**注意事项**
- ⚠️ 时区显示与提交值要明确：前端显示本地时间但提交 UTC
- ⚠️ DST 切换日的小时差要专门测试（凌晨 2 点跳到 3 点）
- ⚠️ 日期范围跨度限制（如最多选 31 天）也属于边界

---

## 四、枚举值

**适用场景**
- ✅ 下拉框（Select）、单选（Radio）、多选（Checkbox）、Switch
- ✅ 程序化设置非法枚举值的安全测试

**测试方法**

- 列出 PRD 给定的完整枚举集 → 逐一测试
- 已下线但仍可能存在的历史值（数据迁移残留）
- 程序化注入非法值：`page.evaluate("dom.value = 'INVALID'")`
- 默认选中态、未选状态

**验证点**
- 选项完整：`[DOM]` 下拉打开后选项数量与 PRD 一致
- 选项文案：`[DOM]` 每个选项的展示文案与 PRD 一致
- 默认选中：`[DOM]` 首次进入页面默认选中正确选项
- 程序化非法值：`[DOM]` 显示错误提示或回退到合法值；`[网络]` 提交时被拒
- 历史值兼容：编辑已存在的"已下线"枚举记录时，下拉显示为"该选项已下架"或保留原值不报错

**代码示例**

```python
def test_status_enum_options(page):
    """验证审批状态下拉选项完整"""
    page.get_by_label("审批状态").click()
    options = page.locator(".el-select-dropdown__item")
    expect(options).to_have_count(4)
    expected_texts = ["待审批", "已通过", "已驳回", "已撤回"]
    for i, text in enumerate(expected_texts):
        expect(options.nth(i)).to_have_text(text)

def test_inject_illegal_enum(page):
    """程序化注入非法枚举值，提交时应被拒"""
    page.evaluate("""
        const select = document.querySelector('[name=status]');
        select.value = 'HACKED';
        select.dispatchEvent(new Event('change', { bubbles: true }));
    """)
    page.get_by_role("button", name="提交").click()
    expect(page.locator(".el-message--error")).to_contain_text("非法状态值")

def test_legacy_enum_compatibility(page):
    """编辑历史数据时，已下线枚举值不应报错"""
    page.goto("/orders/legacy-001/edit")
    select = page.get_by_label("订单类型")
    expect(select).to_have_value("LEGACY_TYPE")
    expect(page.locator(".el-form-item__error")).to_have_count(0)
```

**注意事项**
- ⚠️ 程序化注入必须验证服务端拦截，不能只看前端
- ⚠️ 多选场景的"全选/反选/清空"也要覆盖
- ⚠️ 枚举大小写敏感性（`APPROVED` vs `approved`）需明确

---

## 五、空值与必填

**适用场景**
- ✅ 所有标注"必填"的字段
- ✅ "非必填但有默认值"的字段（验证未填时是否走默认）

**测试方法**

- 必填项不填 → 提交
- 必填项填空格 / 全角空格 / 换行 / 零宽字符 → 提交
- 非必填项不填 → 验证默认值生效
- 非必填项填空字符串 → 验证是否走默认（与"不填"行为是否一致）

**验证点**
- 必填提示：`[DOM]` 提交时字段下方显示"X 不能为空"
- 整体阻塞：`[网络]` 任一必填空时，请求未发出
- 默认值生效：`[网络]` 非必填不填时，请求 body 含默认值或缺省字段（按 PRD）
- 空格被识别：`[DOM]` 仅填空格的字段被视为空值并提示

**代码示例**

```python
def test_required_field_empty(page):
    """必填字段为空时提交被拦截"""
    page.goto("/orders/new")
    page.get_by_role("button", name="提交").click()
    err = page.get_by_label("订单标题").locator("xpath=ancestor::*[contains(@class,'el-form-item')]//*[contains(@class,'error')]")
    expect(err).to_contain_text("订单标题不能为空")

def test_required_field_whitespace(page):
    """必填字段填全空格也算空值"""
    page.get_by_label("订单标题").fill("   ")
    page.get_by_role("button", name="提交").click()
    expect(page.locator(".el-form-item__error")).to_contain_text("订单标题不能为空")

def test_optional_field_uses_default(page):
    """非必填字段不填时使用默认值"""
    with page.expect_request("**/api/orders") as req_info:
        page.get_by_label("订单标题").fill("test")
        page.get_by_role("button", name="提交").click()
    body = req_info.value.post_data_json
    assert body.get("priority") == "NORMAL", "非必填 priority 未填应走默认 NORMAL"
```

**注意事项**
- ⚠️ "空格 vs 空字符串 vs null"前后端必须一致处理
- ⚠️ 富文本字段空值判断特殊（`<p><br></p>` 也算空）
- ⚠️ 默认值在编辑场景下不应覆盖原值

---

## 六、格式校验

**适用场景**
- ✅ 字段有明确格式约束：手机号、邮箱、身份证、IP、URL、UUID
- ✅ 自定义正则字段：商户编号、SKU 编码

**测试方法**

- 合法格式：典型样本 + 边界长度
- 非法格式：缺位/多位/字母与数字混淆/特殊字符
- 国际化格式：手机号区分大陆 11 位 vs 国际格式 `+1-555-xxxx`
- 大小写敏感性：邮箱大写、身份证 X/x

**验证点**
- 失焦校验：`[DOM]` 非法格式失焦后显示具体错误（含字段名 + 原因）
- 实时校验：`[DOM]` 输入过程中即提示（高级体验）
- 提交拦截：`[网络]` 非法格式提交时请求未发出
- 大小写规范：`[DOM]` 是否自动转大写/小写

**代码示例**

```python
@pytest.mark.parametrize("phone, valid", [
    ("13800138000", True),
    ("1380013800", False),       # 缺位
    ("138001380000", False),     # 多位
    ("13800-138-000", False),    # 含分隔符
    ("a3800138000", False),      # 含字母
    ("+8613800138000", True),    # 国际格式（业务允许）
])
def test_phone_format(page, phone, valid):
    field = page.get_by_label("手机号")
    field.fill(phone)
    field.blur()
    if valid:
        expect(page.locator(".el-form-item__error")).to_have_count(0)
    else:
        expect(page.locator(".el-form-item__error")).to_contain_text("手机号格式不正确")
```

**注意事项**
- ⚠️ 邮箱大小写：通常邮箱 local-part 大小写敏感但实际服务多忽略，前端按业务规则
- ⚠️ 身份证最后一位 X 必须大写，但用户可能输小写，前端宜自动转换
- ⚠️ 中文姓名是否允许"·"（如"买买提·依明"）需明确

---

## 七、默认值

**适用场景**
- ✅ 字段在 PRD 中标"有默认值"
- ✅ 表单从草稿、模板、上次记录恢复

**测试方法**

- 首次进入页面：默认值是否生效
- 用户主动改值后再清空：是否回到默认值
- 字段有"重置"按钮：点击后是否恢复默认
- 默认值依赖其他字段（联动）：另一字段变化时本字段默认值是否更新

**验证点**
- 初始展示：`[DOM]` 字段值与默认值一致
- 提交时：`[网络]` body 含默认值
- 联动更新：`[DOM]` 另一字段变化触发本字段默认值刷新

**代码示例**

```python
def test_default_priority(page):
    page.goto("/orders/new")
    expect(page.get_by_label("优先级")).to_have_value("NORMAL")

def test_reset_to_default(page):
    page.get_by_label("优先级").select_option("HIGH")
    page.get_by_role("button", name="重置").click()
    expect(page.get_by_label("优先级")).to_have_value("NORMAL")

def test_default_depends_on_other_field(page):
    """订单类型为'紧急' → 优先级默认值变为 HIGH"""
    page.get_by_label("订单类型").select_option("URGENT")
    expect(page.get_by_label("优先级")).to_have_value("HIGH")
```

**注意事项**
- ⚠️ 编辑场景默认值不应覆盖已有值
- ⚠️ 默认值变更会影响存量草稿，需评估风险

---

## 用例设计原则

1. **每个测试方法独立可执行**，无执行顺序依赖
2. **数据驱动 / 参数化**：边界值用 `pytest.mark.parametrize` 覆盖多组
3. **正反向配对**：合法值断言通过 + 非法值断言报错文案
4. **每条验证点必须标注数据源** `[DOM]` / `[网络]` / `[Console]` / `[URL]` / `[Storage]`
5. **异步行为用 `expect()` auto-retry**，禁用 `sleep`
6. **服务端二次校验必查**：前端拦截后还要验证服务端也会拒绝（防绕过）
