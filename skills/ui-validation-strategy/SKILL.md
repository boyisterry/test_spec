---
name: ui-validation-strategy
description: Web UI 验证测试策略参考，覆盖元素可见性、文本内容、表单输入限制、交互行为、URL/路由、网络请求、响应式布局、视觉一致性、可访问性、性能等 10 大类验证方法。每一项都按【适用场景 / 测试方法（含定位策略与造数） / 验证点（标注 [DOM]/[视觉]/[网络]/[Console]/[URL]/[Storage] 数据源） / 注意事项】四段呈现，并配 Playwright 代码示例。由 ui-playwright-test 按需调用，也可在为页面/组件设计 UI 测试用例时直接使用。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.11"
---

# Web UI 验证策略

对单个页面或前端组件全面验证 DOM 结构、视觉呈现、交互行为、网络副作用与可访问性。

## 通用约定

- **验证点数据源标签**：每条验证点必须标注数据来源
  - `[DOM]`：通过定位器（locator）查询的 DOM 元素属性、文本、可见性、样式
  - `[视觉]`：截图比对、像素级 diff（用于布局/样式回归）
  - `[网络]`：浏览器发起的 HTTP 请求（URL、Method、Body、Status、响应内容）
  - `[Console]`：浏览器控制台输出（错误、警告、自定义日志）
  - `[URL]`：当前页面 URL（含 query / hash），用于路由断言
  - `[Storage]`：localStorage / sessionStorage / cookie / IndexedDB 状态
- **优先级原则**
  1. 优先用 `[DOM]` 语义化定位（`getByRole` / `getByLabel` / `getByText`），其次用 CSS / XPath
  2. 视觉断言仅用于布局/像素回归，**禁止**用截图替代 DOM 断言（脆弱、难维护）
  3. 异步行为必须用 `expect.toBeXxx` 自动重试，**禁止**用 `sleep()` 强等
- **反向用例**：必须同时校验 `[DOM]` 错误提示文案 + `[网络]` 请求未发出（或 `[网络]` 请求被拒）

---

## 一、元素可见性 / 存在性

**适用场景**
- ✅ 验证页面元素是否按预期渲染（按钮、表单、列表、弹窗、提示）
- ✅ 验证基于权限/状态的元素显隐（管理员看到审批按钮，普通用户看不到）
- ❌ 不适用：仅"长得像"的视觉验证（用截图比对处理）

**测试方法**
- **存在 vs 可见**：
  - `toBeAttached()`：DOM 中存在（包括 `display:none` / `visibility:hidden`）
  - `toBeVisible()`：DOM 中存在 + 用户可见（无 `display:none` / `visibility:hidden` / 透明 / 尺寸为 0）
- **数量断言**：列表项数量、错误提示数量、按钮数量
- **覆盖隐藏**：浮层、模态框、遮罩遮挡的真实可见性（用 `isVisible` 不够，需 `bounding box` 检测）

**验证点**
- 元素存在性：`[DOM]` `expect(page.getByRole("button", {name: "审批"})).toBeVisible()`
- 元素不存在：`[DOM]` `expect(page.getByText("内部调试")).toHaveCount(0)`
- 数量精确：`[DOM]` `expect(page.locator("table tbody tr")).toHaveCount(20)`
- 可见区域：`[DOM]` 元素的 `boundingBox` 在视口内（防止被浮层覆盖）

**代码示例**
```python
from playwright.sync_api import expect

# ✅ 推荐：语义化定位 + auto-retry
def test_high_priv_role_sees_approval_button(high_priv_page):
    expect(high_priv_page.get_by_role("button", name="审批")).to_be_visible()
    expect(high_priv_page.get_by_role("button", name="驳回")).to_be_visible()

def test_normal_user_cannot_see_approval(normal_page):
    # 反向：普通用户不应看到
    expect(normal_page.get_by_role("button", name="审批")).to_have_count(0)

def test_list_renders_correct_count(page):
    page.goto("/orders")
    expect(page.locator("table tbody tr")).to_have_count(20)

# ✅ 检查元素未被浮层遮挡
def test_button_not_covered_by_overlay(page):
    btn = page.get_by_role("button", name="提交")
    box = btn.bounding_box()
    # 在按钮中心点击是否真的命中按钮
    target = page.evaluate(
        "(p) => document.elementFromPoint(p.x, p.y)?.tagName",
        {"x": box["x"] + box["width"]/2, "y": box["y"] + box["height"]/2}
    )
    assert target == "BUTTON", "按钮被其他元素遮挡"
```

**注意事项**
- ⚠️ `toBeAttached()` ≠ `toBeVisible()`，需根据语义选择
- ⚠️ `get_by_role` 优先（用户视角），`page.locator(".some-class")` 应是兜底
- ⚠️ 弹窗动画期间元素可能"短暂可见"，必须等动画结束（`expect` 自动重试可缓解）
- ⚠️ Shadow DOM 内元素需用 `>>>` 或 `locator(...).locator(...)` 穿透

---

## 二、文本内容 / 富文本

**适用场景**
- ✅ 验证页面提示文案、错误信息、按钮标签、表头列名
- ✅ 验证国际化文案（不同 locale 下的展示）
- ❌ 不适用：富文本编辑器内部 HTML 校验（应单独用编辑器单测）

**测试方法**
- **精确文本**：`toHaveText("具体文案")`
- **包含子串**：`toContainText("子串")`，更稳健（不受空白/标点影响）
- **正则匹配**：`toHaveText(/^订单 \d+$/)`，适合动态文案
- **去除空白**：用 `toContainText` 自动 trim 而非自己 `replace`

**验证点**
- 静态文案：`[DOM]` 完全相等比对
- 动态文案：`[DOM]` 正则 / 子串匹配
- 错误提示：`[DOM]` 必须含**字段名 + 具体原因**（与接口校验文案保持一致）
- 列表项文本：`[DOM]` 遍历每项断言

**代码示例**
```python
def test_static_label(page):
    expect(page.get_by_role("heading", level=1)).to_have_text("门店审批配置")

def test_dynamic_order_no(page):
    expect(page.get_by_test_id("order-no")).to_have_text(re.compile(r"^订单号:\s*\w{10,}$"))

def test_form_validation_message(page):
    page.get_by_label("驳回原因").fill("")
    page.get_by_role("button", name="确认驳回").click()
    err = page.locator(".el-form-item__error").first
    expect(err).to_contain_text("驳回原因不能为空")  # ✅ 必须含字段名 + 原因

def test_list_item_texts(page):
    rows = page.locator("table tbody tr")
    expect(rows).to_have_count(3)
    expect(rows.nth(0)).to_contain_text("租户 TENANT-001")
    expect(rows.nth(1)).to_contain_text("租户 TENANT-002")
```

**注意事项**
- ⚠️ 文案改造频繁的项目用 `data-testid` 锚定 + 子串断言，避免文案微调即破例
- ⚠️ i18n 项目应在测试中**显式设置 locale**，断言对应语言文本
- ⚠️ 富文本（带 HTML 标签）用 `innerHTML` 比对前需做格式化，否则空白差异会失败

---

## 三、表单输入限制

**适用场景**
- ✅ 验证字段长度上限、字符限制、格式校验、必填项
- ✅ 验证输入实时反馈（如字符计数、格式错误高亮）
- ✅ 验证禁用/只读字段不可输入

**测试方法**

按字段类型分别造数：

- **数值字段**
  - 取值集：`Min-1 / Min / Min+1 / Max-1 / Max / Max+1`
  - 非法值：负号、小数点位置、科学计数法 `1e10`、字母
- **文本字段**
  - 长度集：`length = 0 / 1 / Min / Max / Max+1`
  - 字符集：英文 / 中文 / emoji 😀 / 全角空格 / 零宽字符 `\u200b` / 控制字符
  - 注入字符：`<script>` / `' OR 1=1`
- **日期/时间字段**
  - 闰年 `2024-02-29` vs `2023-02-29`
  - 日历控件不可选日期（如禁用过去时间）
- **下拉/单选/多选**
  - 默认值、未选状态、超出范围（程序化设置非法值）

**验证点**
- 长度上限实时拦截：`[DOM]` 输入第 `Max+1` 个字符时，`input.value.length === Max`（被截断）或显示警告
- 字符计数：`[DOM]` 计数器实时更新（`200/200`）
- 格式错误：`[DOM]` 失焦后显示错误样式（`is-error` class 或边框变红）+ 错误文案
- 禁用字段：`[DOM]` `isDisabled() === true`，且 `fill()` 应抛错
- 必填提示：`[DOM]` 提交时显示"X 不能为空"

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
    assert actual == expected_value, f"[DOM] 实际值长度={len(actual)}，应={len(expected_value)}"
    counter = page.get_by_test_id("char-counter")
    expect(counter).to_have_text(f"{len(expected_value)}/200")
    if expect_warning:
        expect(page.locator(".limit-warning")).to_be_visible()

def test_amount_format_validation(page):
    field = page.get_by_label("金额")
    field.fill("abc")
    field.blur()
    expect(page.locator(".el-form-item__error")).to_contain_text("金额必须为数字")

def test_disabled_field_cannot_be_edited(page):
    field = page.get_by_label("订单号")
    expect(field).to_be_disabled()
    with pytest.raises(Exception):
        field.fill("modified")  # disabled 字段 fill 应抛错
```

**注意事项**
- ⚠️ `fill()` 在某些 Vue/React 受控组件下不触发 `change` 事件，需用 `type()` 逐字符或 JS setter
- ⚠️ 中英文混合长度计算需明确"按字符还是按字节"（前后端必须一致）
- ⚠️ emoji 在不同浏览器下字符长度不同（surrogate pair）

---

## 四、交互行为 / 状态变化

**适用场景**
- ✅ 验证按钮点击、链接跳转、悬浮提示、键盘快捷键
- ✅ 验证表单提交、弹窗确认/取消、列表选择/批量操作
- ✅ 验证拖拽、上传、滚动加载

**测试方法**
- **单击**：`click()` + 等待 `[DOM]` 状态变化或 `[URL]` 变化
- **悬浮**：`hover()` + 等待 tooltip 显示
- **键盘**：`press("Enter")`、`keyboard.type()`
- **双击/右键**：`dblclick()` / `click(button="right")`
- **拖拽**：`dragTo()` 或手动 `mouse.move + down + up`
- **上传**：`setInputFiles(["path/to/file.png"])`
- **多步骤交互**：弹窗 → 填表 → 提交 → 跳转 / 关闭 / 提示

**验证点**
- 点击后状态：按钮 loading 态 → 完成态、列表选中态、checkbox 勾选
- 跳转：`[URL]` 变化（SPA hash 用 `page.url` 轮询）
- 提示：`[DOM]` toast / message 出现，文案正确
- 副作用：`[网络]` 请求被发出 `[Storage]` localStorage 更新
- 取消行为：弹窗"取消"后页面状态不变（`[DOM]` 列表不刷新、`[网络]` 无请求）

**代码示例**
```python
def test_approval_click_triggers_state_change(page):
    page.goto("/orders/T001")
    btn = page.get_by_role("button", name="审批通过")
    btn.click()
    # loading 态
    expect(btn).to_be_disabled()
    expect(page.locator(".el-loading-mask")).to_be_visible()
    # 弹出成功提示
    expect(page.locator(".el-message--success")).to_contain_text("审批通过")
    # 列表状态字段变化
    expect(page.get_by_test_id("order-status")).to_have_text("已审批")

def test_cancel_does_not_submit(page):
    page.get_by_role("button", name="审批").click()
    page.get_by_role("button", name="取消").click()
    # 关闭弹窗
    expect(page.locator(".el-dialog")).not_to_be_visible()
    # 状态未变
    expect(page.get_by_test_id("order-status")).to_have_text("待审批")

def test_keyboard_enter_submits(page):
    page.get_by_label("搜索").fill("租户 TENANT-001")
    page.get_by_label("搜索").press("Enter")
    expect(page.locator("table tbody tr")).to_have_count(1)
```

**注意事项**
- ⚠️ 异步操作必须用 `expect()` auto-retry，不要 `sleep`
- ⚠️ Element UI 的 `$confirm` 弹窗在 body 末端渲染，不在原组件内，需用 `.el-message-box__wrapper` 定位
- ⚠️ 拖拽在 Webkit / Chromium / Firefox 下行为可能略有差异，验证时跨浏览器跑

---

## 五、URL / 路由 / 历史栈

**适用场景**
- ✅ 验证页面跳转、SPA 路由切换、Tab 切换
- ✅ 验证浏览器前进后退
- ✅ 验证 URL 参数（query / hash）的读写

**测试方法**
- **全页跳转**：`expect(page).toHaveURL("...")`
- **SPA hash 路由**：直接断言 `page.url` 包含 `#/target`（Playwright 不监听 hashchange）
- **轮询**（兜底）：循环检查 `page.url` 直至包含目标 hash
- **前进后退**：`page.go_back()` / `page.go_forward()`
- **Query 参数**：解析 URL 后断言

**验证点**
- 跳转后 URL：`[URL]` 完整匹配 / 包含目标路径
- Query 参数保留：`[URL]` 翻页、筛选条件应反映在 query 中
- 浏览器后退：`[URL]` 回到上一页 + `[DOM]` 状态恢复
- 非法路由：`[URL]` 跳转到 404 页面或被重定向到项目定义的鉴权入口

**代码示例**
```python
def test_filter_route_reflected_in_url(page):
    page.goto("/orders")
    page.get_by_label("搜索").fill("示例")
    page.get_by_role("button", name="查询").click()
    # SPA hash 路由：轮询 + 断言
    for _ in range(60):
        if "keyword=" in page.url:
            break
        page.wait_for_timeout(500)
    assert "keyword=" in page.url, f"筛选条件未反映到 URL，当前 URL={page.url}"

def test_pagination_reflected_in_url(page):
    page.goto("/orders")
    page.get_by_role("button", name="下一页").click()
    parsed = urllib.parse.urlparse(page.url)
    qs = urllib.parse.parse_qs(parsed.query)
    assert qs.get("page") == ["2"], f"[URL] 翻页应同步到 query: {parsed.query}"

def test_back_restores_previous_state(page):
    page.goto("/orders/T001")
    page.get_by_role("link", name="详情").click()
    expect(page).to_have_url(re.compile(r"/orders/T001/detail"))
    page.go_back()
    expect(page).to_have_url(re.compile(r"/orders/T001$"))
```

**注意事项**
- ⚠️ SPA hash 路由变化不触发 Playwright 的 `waitForURL`——必须轮询
- ⚠️ `page.url` 在导航过程中可能短暂为空，try/except 包裹
- ⚠️ 部分系统使用 history mode，`#` 前后行为不同，先弄清前端路由策略

---

## 六、网络请求 / 接口契约

**适用场景**
- ✅ 验证操作后正确发出请求、参数正确、不重复发出
- ✅ 验证服务端响应被正确处理（成功/失败分支）
- ✅ Mock 接口响应做异常路径测试（断网、超时、500）

**测试方法**
- **监听请求**：`page.on("request", ...)` 或 `page.expect_request()`
- **监听响应**：`page.on("response", ...)` 或 `page.expect_response()`
- **路由拦截 + Mock**：`page.route("**/api/orders", lambda r: r.fulfill(...))`
- **断网模拟**：`context.set_offline(True)`
- **慢网络**：`context.route` 中加 `wait_for_timeout` 延迟响应

**验证点**
- 请求次数：`[网络]` 单次操作仅发出 1 次（防双击重复提交）
- 请求参数：`[网络]` POST body 字段值与表单输入一致
- 错误处理：`[网络]` 5xx 时 `[DOM]` 显示友好提示而非崩溃
- 取消操作不发请求：`[网络]` 用例期间请求列表为空

**代码示例**
```python
def test_submit_sends_one_request(page):
    page.goto("/orders/T001")
    requests = []
    page.on("request", lambda req: requests.append(req) if "/api/approve" in req.url else None)

    page.get_by_role("button", name="审批通过").click()
    expect(page.locator(".el-message--success")).to_be_visible()

    matched = [r for r in requests if r.url.endswith("/api/approve")]
    assert len(matched) == 1, f"[网络] 审批接口仅应被调用 1 次，实际 {len(matched)}"

def test_request_payload(page):
    page.goto("/orders/T001")
    with page.expect_request("**/api/approve") as req_info:
        page.get_by_role("button", name="审批通过").click()
    req = req_info.value
    body = req.post_data_json
    assert body["order_id"] == "T001"
    assert body["action"] == "APPROVE"

def test_500_shows_friendly_error(page):
    page.route("**/api/approve", lambda r: r.fulfill(status=500, body='{"msg": "Server Error"}'))
    page.goto("/orders/T001")
    page.get_by_role("button", name="审批通过").click()
    # 不能崩溃 / 白屏
    expect(page.locator(".el-message--error")).to_contain_text("操作失败，请稍后重试")
    # 按钮恢复可点
    expect(page.get_by_role("button", name="审批通过")).to_be_enabled()

def test_cancel_does_not_call_api(page):
    requests = []
    page.on("request", lambda req: requests.append(req) if "/api/approve" in req.url else None)
    page.get_by_role("button", name="审批").click()
    page.get_by_role("button", name="取消").click()
    page.wait_for_timeout(500)  # 等可能的延迟请求
    assert all("/api/approve" not in r.url for r in requests), "[网络] 取消不应发起审批请求"
```

**注意事项**
- ⚠️ 防止"双击重复提交"是常见 UI 缺陷，**必须**用请求计数验证
- ⚠️ `expect_request` 仅捕获一次，要捕获多次用 `page.on` 累积
- ⚠️ 路由 mock 必须在 `page.goto` 之前注册，否则首屏请求漏拦截

---

## 七、响应式布局 / 多视口

**适用场景**
- ✅ 验证页面在不同分辨率（手机/平板/桌面）下布局正确
- ✅ 验证侧边栏折叠、表格横向滚动、列隐藏

**测试方法**
- **设置视口**：`page.set_viewport_size({"width": 375, "height": 667})`
- **遍历断点**：mobile（375）/ tablet（768）/ desktop（1280）/ wide（1920）
- **DPR 测试**：`device_scale_factor` 模拟高清屏

**验证点**
- 元素显隐：`[DOM]` 桌面侧边栏可见，移动端为汉堡菜单
- 布局结构：`[DOM]` 表格列在窄屏下隐藏部分列
- 视觉回归：`[视觉]` 截图比对（关键页面 + 关键断点）

**代码示例**
```python
@pytest.mark.parametrize("viewport,expect_sidebar_visible,expect_hamburger_visible", [
    ({"width": 375, "height": 667}, False, True),    # mobile
    ({"width": 1280, "height": 800}, True, False),   # desktop
])
def test_responsive_navigation(page, viewport, expect_sidebar_visible, expect_hamburger_visible):
    page.set_viewport_size(viewport)
    page.goto("/dashboard")
    sidebar = page.get_by_test_id("sidebar")
    hamburger = page.get_by_test_id("hamburger-menu")
    if expect_sidebar_visible:
        expect(sidebar).to_be_visible()
    else:
        expect(sidebar).not_to_be_visible()
    if expect_hamburger_visible:
        expect(hamburger).to_be_visible()

def test_visual_regression(page):
    page.goto("/dashboard")
    expect(page).to_have_screenshot("dashboard.png", max_diff_pixel_ratio=0.01)
```

**注意事项**
- ⚠️ 视觉回归基线图必须人工审核，CI 上自动生成可能引入错误基线
- ⚠️ 不同 OS / 浏览器渲染字体不同，跨平台 `max_diff_pixel_ratio` 需放宽
- ⚠️ 切换视口后元素位置变化，等 `expect()` auto-retry，避免 `sleep`

---

## 八、控制台 / 错误监控

**适用场景**
- ✅ 验证页面操作过程中无 JS 错误
- ✅ 验证关键业务日志被打印（用于审计/调试）

**测试方法**
- **监听 console**：`page.on("console", lambda msg: ...)`
- **监听 pageerror**：`page.on("pageerror", lambda exc: ...)`
- **过滤级别**：`error` / `warning` / `info`

**验证点**
- 全程无 JS 错误：`[Console]` `pageerror` 事件计数为 0
- 无关键警告：`[Console]` 不含"deprecated" / "memory leak" 等关键词
- 业务日志：`[Console]` 含约定的埋点调用

**代码示例**
```python
def test_no_console_errors_during_workflow(page):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)

    page.goto("/orders")
    page.get_by_role("button", name="审批").first.click()
    page.get_by_role("button", name="确认").click()

    assert len(errors) == 0, f"[Console] 全程不应有 JS 错误，但发现:\n{errors}"
```

**注意事项**
- ⚠️ 第三方脚本（埋点、广告）的 console 错误需过滤，避免误报
- ⚠️ `pageerror` 与 `console.error` 是两类事件，都要监听

---

## 九、可访问性（a11y）

**适用场景**
- ✅ 验证关键页面满足无障碍标准（WCAG）
- ✅ 验证键盘可达性、屏幕阅读器友好性
- ❌ 不适用：纯样式微调（用视觉回归）

**测试方法**
- **axe-playwright**：`pip install axe-playwright-python`，注入 axe-core 扫描
- **键盘导航**：`Tab` 遍历所有可交互元素
- **ARIA**：`role` / `aria-label` / `aria-describedby` 完整性

**验证点**
- WCAG 违规数：`[DOM]` axe 扫描后 `violations.length === 0`（或限定严重等级以内）
- 键盘可达：所有按钮/链接通过 `Tab` 可聚焦
- ARIA 标签：表单字段都有 `<label>` 关联或 `aria-label`

**代码示例**
```python
from axe_playwright_python.sync_playwright import Axe

def test_dashboard_accessibility(page):
    page.goto("/dashboard")
    axe = Axe()
    results = axe.run(page)
    critical = [v for v in results["violations"] if v["impact"] == "critical"]
    assert len(critical) == 0, f"严重无障碍问题：{critical}"

def test_keyboard_can_reach_submit(page):
    page.goto("/orders/new")
    for _ in range(20):
        page.keyboard.press("Tab")
        if page.evaluate("() => document.activeElement?.textContent") == "提交":
            return
    pytest.fail("Tab 20 次未能聚焦到提交按钮")
```

**注意事项**
- ⚠️ 自动扫描只能覆盖约 30% 无障碍问题，剩余需人工审查
- ⚠️ 中文 lang 属性必须设置（`<html lang="zh-CN">`），否则屏幕阅读器朗读异常

---

## 十、性能 / 加载时长

**适用场景**
- ✅ 验证关键页面加载时长不超出阈值
- ✅ 验证慢请求时的加载态展示

**测试方法**
- **Performance API**：`page.evaluate("() => performance.timing")` 取 `domContentLoadedEventEnd - navigationStart`
- **Web Vitals**：LCP / FID / CLS（用 `web-vitals` 库注入采集）
- **接口耗时**：`page.on("response", ...)` 记录每个 API 的耗时

**验证点**
- 首屏加载：`[网络]` DOMContentLoaded < 2s
- LCP：`[视觉]` Largest Contentful Paint < 2.5s
- 慢请求 loading 态：`[DOM]` 模拟接口延迟 3s 时，loading 持续显示

**代码示例**
```python
def test_dashboard_load_time(page):
    page.goto("/dashboard")
    timing = page.evaluate("() => performance.timing")
    load_time = timing["domContentLoadedEventEnd"] - timing["navigationStart"]
    assert load_time < 2000, f"[性能] DOMContentLoaded {load_time}ms 超过 2000ms"

def test_loading_indicator_during_slow_request(page):
    page.route("**/api/orders", lambda r: page.wait_for_timeout(3000) or r.continue_())
    page.goto("/orders")
    # 加载中
    expect(page.locator(".el-loading-mask")).to_be_visible()
    # 加载完成
    expect(page.locator(".el-loading-mask")).not_to_be_visible(timeout=10000)
    expect(page.locator("table tbody tr")).to_have_count_greater_than(0)
```

**注意事项**
- ⚠️ 性能断言阈值需结合实际生产数据设定，CI 环境本身慢，不要直接抄生产 SLA
- ⚠️ 性能用例放单独的 pytest mark，不与功能用例混跑

---

## 验证手册：如何执行验证 + 验证点设计 + 示例

> 本章节回答两个问题：①每类验证点**怎么真正验证到位**（执行手段）；②如何**设计验证点**（粒度、定位策略、断言写法）。

### 一、定位器优先级（验证点的根基）

| 优先级 | 定位方式 | 适用 |
|--------|---------|------|
| ⭐⭐⭐ | `get_by_role(role, name=...)` | 用户视角，最稳定 |
| ⭐⭐⭐ | `get_by_label(label)` / `get_by_placeholder` | 表单字段 |
| ⭐⭐⭐ | `get_by_text(text)` / `get_by_title` | 静态文案 |
| ⭐⭐ | `get_by_test_id(testid)` | 前端协作约定 `data-testid` |
| ⭐ | `page.locator(css)` | 兜底（CSS 选择器） |
| - | XPath | 仅在 DOM 结构特殊时使用 |

**反模式**：`page.locator("#app > div > div:nth-child(3) > button")` —— 结构变化即失败

### 二、断言执行策略

#### 1. 必须用 auto-retry 断言

```python
# ❌ 错误：手动 sleep + 断言（不稳定）
import time
page.click("button")
time.sleep(1)
assert page.locator(".message").text_content() == "成功"

# ✅ 正确：expect 自动重试
page.click("button")
expect(page.locator(".message")).to_have_text("成功")  # 默认最多 5s 重试
```

#### 2. 反向用例验证点配对

| 用例方向 | `[DOM]` 验证点 | `[网络]` 验证点 |
|---------|----------------|----------------|
| 正向 | 成功提示出现 + 状态字段正确 | 接口被调用 + 参数正确 |
| 反向 | 错误提示出现 + 字段名+原因 | 接口未被调用 / 接口返回 4xx |

#### 3. 多步骤交互验证模板

```python
def test_full_approval_flow(page):
    # ① 进入页面
    page.goto("/orders")
    expect(page).to_have_url(re.compile(r"/orders"))

    # ② 点击审批按钮
    with page.expect_request("**/api/orders/T001/approve") as req_info:
        page.get_by_test_id("approve-T001").click()
        page.get_by_role("button", name="确认").click()

    # ③ [网络] 请求参数
    req = req_info.value
    assert req.method == "POST"
    assert req.post_data_json["action"] == "APPROVE"

    # ④ [DOM] 成功提示
    expect(page.locator(".el-message--success")).to_contain_text("审批通过")

    # ⑤ [DOM] 状态字段更新
    expect(page.get_by_test_id("status-T001")).to_have_text("已审批")

    # ⑥ [Console] 无错误
    # （在 fixture 中收集，结尾断言）
```

### 三、验证点设计原则

1. **每条验证点 = 一个明确断言 + 一个数据源**
2. **优先用语义化定位**，CSS / XPath 仅兜底
3. **异步行为必须用 `expect()` auto-retry**，禁用 `sleep`
4. **正/反向用例验证点配对**：成功/失败的 `[DOM]` + `[网络]` 双断言
5. **关键页面跑无障碍 + 性能扫描**作为质量底线
6. **视觉回归仅用于布局/像素**，不替代 DOM 断言

---

## 用例设计原则

1. **每个测试方法独立可执行**，无执行顺序依赖（必要时用 fixture 准备前置数据，避免用例间共享状态）
2. **优先 `[DOM]` 语义化定位**，避免脆弱的 CSS / XPath
3. **异步必须 `expect()` auto-retry**，不要 `sleep`
4. **多数据源对账**：关键操作至少 `[DOM]` + `[网络]` 双断言；状态变更补 `[Storage]` 或后端 `[DB]` 验证
5. **反向用例校验完整**：`[DOM]` 错误文案（含字段名+原因）+ `[网络]` 请求未发出/被拒
6. **每条验证点必须标注数据源** `[DOM]` / `[视觉]` / `[网络]` / `[Console]` / `[URL]` / `[Storage]`
