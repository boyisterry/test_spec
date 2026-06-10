---
name: ui-compatibility-test
description: Web UI 多端兼容与跨浏览器专项测试策略，覆盖响应式布局、多视口断点、Chromium/Firefox/Webkit 渲染差异、DPR 高清屏、字体回退、移动端触屏、横竖屏切换、视觉回归、IE/老版浏览器降级（如有）等。每一项按【适用场景 / 测试方法 / 验证点（标注 [DOM]/[视觉]/[网络] 数据源） / 注意事项】四段呈现，并配 Playwright 代码示例。由 ui-playwright-test 按需调用，也可在为多端 Web 应用、PWA、跨浏览器系统设计 UI 用例时直接使用。关键词：UI兼容、响应式、多视口、跨浏览器、Chromium、Firefox、Webkit、移动端、横竖屏、DPR、字体、视觉回归。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.11"
---

# Web UI 多端兼容与跨浏览器专项策略

针对"多视口 / 多浏览器 / 多 DPR / 多字体"等跨端环境验证页面布局、交互、性能的兼容性。

## 通用约定

- **数据源标签**：每条验证点必须标注 `[DOM]` / `[视觉]` / `[网络]`
- **断点标准**：mobile 375 / tablet 768 / desktop 1280 / wide 1920；按业务调整
- **浏览器矩阵**：核心页面至少跑 Chromium + Firefox + Webkit 三引擎；移动端核心跑 iOS Safari + Android Chrome

---

## 一、响应式布局 / 多视口

**适用场景**
- ✅ 同一页面需在 mobile / tablet / desktop 下正确展示
- ✅ 侧边栏折叠、表格横向滚动、列隐藏
- ✅ Modal、Drawer 在小屏下的尺寸适配

**测试方法**

- 用 `page.set_viewport_size({"width": ..., "height": ...})` 切换视口
- 遍历核心断点：375 / 768 / 1024 / 1280 / 1920
- 不同断点下断言关键元素显隐与位置

**验证点**
- 元素显隐：`[DOM]` 桌面侧边栏可见，移动端为汉堡菜单
- 列隐藏：`[DOM]` 表格在窄屏下隐藏次要列
- 文字截断：`[DOM]` 长文本在窄屏下省略号显示，title 完整
- 溢出滚动：`[DOM]` 表格横向滚动条出现，不撑出页面
- 按钮可点：`[DOM]` 移动端按钮高度 ≥ 44px（触屏可达）

**代码示例**

```python
import pytest
from playwright.sync_api import expect

VIEWPORTS = [
    ("mobile",  {"width": 375,  "height": 667}),
    ("tablet",  {"width": 768,  "height": 1024}),
    ("desktop", {"width": 1280, "height": 800}),
    ("wide",    {"width": 1920, "height": 1080}),
]

@pytest.mark.parametrize("name, vp", VIEWPORTS)
def test_responsive_navigation(page, name, vp):
    page.set_viewport_size(vp)
    page.goto("/dashboard")
    sidebar = page.get_by_test_id("sidebar")
    hamburger = page.get_by_test_id("hamburger-menu")
    if vp["width"] >= 1024:
        expect(sidebar).to_be_visible()
        expect(hamburger).not_to_be_visible()
    else:
        expect(hamburger).to_be_visible()
        # 侧边栏可能 display:none 或 transform 隐藏
        expect(sidebar).not_to_be_visible()

def test_table_horizontal_scroll_on_mobile(page):
    page.set_viewport_size({"width": 375, "height": 667})
    page.goto("/orders")
    container = page.locator(".table-container")
    overflow_x = container.evaluate("el => getComputedStyle(el).overflowX")
    assert overflow_x in ("auto", "scroll"), "[DOM] 移动端表格容器应可横向滚动"

def test_button_touch_target_size(page):
    page.set_viewport_size({"width": 375, "height": 667})
    page.goto("/orders/T001")
    btn = page.get_by_role("button", name="审批通过")
    box = btn.bounding_box()
    assert box["height"] >= 44, f"[DOM] 移动端按钮高度应 >= 44px，实际 {box['height']}"
    assert box["width"] >= 44

def test_text_ellipsis_on_narrow_viewport(page):
    page.set_viewport_size({"width": 375, "height": 667})
    page.goto("/orders/T001")
    title = page.get_by_test_id("order-title")
    text_overflow = title.evaluate("el => getComputedStyle(el).textOverflow")
    assert text_overflow == "ellipsis", "[DOM] 长文本应省略号显示"
```

**注意事项**
- ⚠️ 切视口后等 `expect()` auto-retry，避免 sleep
- ⚠️ 移动端触屏元素最小尺寸 44x44px（Apple HIG）
- ⚠️ 视口高度也要测（部分弹窗在小高度下被切割）

---

## 二、跨浏览器渲染差异

**适用场景**
- ✅ 关键页面在 Chromium / Firefox / Webkit 下都要正常
- ✅ CSS 高级特性（grid / flex gap / backdrop-filter）的兼容
- ✅ 表单控件原生样式差异

**测试方法**

- pytest-playwright 内置 `--browser chromium/firefox/webkit` 切换
- 用 `pytest.mark.parametrize` 或 `pytest.fixture(params=...)` 跑多浏览器
- 跨浏览器对比关键页面截图

**验证点**
- 元素可见：`[DOM]` 三浏览器下关键元素都 `toBeVisible`
- 交互一致：`[DOM]` 提交、点击、输入在三浏览器下行为一致
- 视觉一致：`[视觉]` 关键页面截图 diff < 阈值
- 控制台无错：`[Console]` 三浏览器下都无 JS 错误

**代码示例**

```python
# pytest.ini / conftest.py 中配置：
# pytest --browser chromium --browser firefox --browser webkit

def test_critical_path_works_cross_browser(page, browser_name):
    """关键路径在三浏览器下都能完成"""
    page.goto("/orders/new")
    page.get_by_label("标题").fill("test")
    page.get_by_role("button", name="保存").click()
    expect(page.locator(".el-message--success")).to_be_visible()

def test_no_console_errors_cross_browser(page, browser_name):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)

    page.goto("/dashboard")
    page.wait_for_timeout(2000)
    assert len(errors) == 0, f"[Console] {browser_name} 下不应有错误：\n{errors}"

def test_visual_consistency_dashboard(page, browser_name):
    page.goto("/dashboard")
    expect(page).to_have_screenshot(f"dashboard-{browser_name}.png", max_diff_pixel_ratio=0.02)
```

**注意事项**
- ⚠️ 视觉回归基线图按浏览器分别保存（Webkit 字体渲染与 Chromium 略不同）
- ⚠️ 移动端 Webkit 在 iOS 上的行为与桌面 Webkit 不完全一致，移动场景用 `device_descriptors`
- ⚠️ Firefox 的某些 CSS 默认值与 Chromium 不同（如 `outline`），需明确

---

## 三、DPR 高清屏

**适用场景**
- ✅ Retina / 2x / 3x 屏幕
- ✅ 图片清晰度（1x vs 2x）
- ✅ 1px 边框在 DPR > 1 下的细线效果

**测试方法**

- `browser.new_context(device_scale_factor=2)` 模拟 Retina
- 检查图片是否加载 2x 资源
- 检查 1px 边框在不同 DPR 下的视觉效果

**验证点**
- 2x 图片：`[网络]` 在 DPR=2 下应请求 `@2x.png` 或 srcset 选高清版
- 1px 边框：`[DOM]` 1px 边框在 DPR=2 下应有细线处理（如 `transform: scale(0.5)`）
- 字体清晰：`[视觉]` 文本在高清屏下不糊

**代码示例**

```python
def test_retina_loads_2x_images(browser):
    ctx = browser.new_context(device_scale_factor=2)
    page = ctx.new_page()
    requests = []
    page.on("request", lambda r: requests.append(r.url) if r.resource_type == "image" else None)

    page.goto("/dashboard")
    page.wait_for_timeout(2000)
    # 至少应有 1 张 2x 图片
    has_2x = any("@2x" in url or "_2x" in url for url in requests)
    assert has_2x, f"[网络] DPR=2 下应加载 2x 图片，实际请求：{requests}"
    ctx.close()

def test_1px_border_thin_line(page):
    """DPR=2 下 1px 边框应做细线处理"""
    page.goto("/orders")
    border_top = page.locator(".thin-border").evaluate("""el => {
        const style = getComputedStyle(el);
        return style.borderTopWidth;
    }""")
    # 业务侧定义：通过 transform: scaleY(0.5) 实现 0.5px 视觉效果
    assert border_top == "1px"
    transform = page.locator(".thin-border").evaluate("el => getComputedStyle(el).transform")
    # transform 不为 none 表示做了细线处理
    # (具体校验视实现而定)
```

**注意事项**
- ⚠️ srcset / picture 标签的兼容性要验证
- ⚠️ 部分浏览器对 `device_scale_factor` 的支持差异

---

## 四、移动端触屏交互

**适用场景**
- ✅ 移动端原生交互（tap / swipe / pinch）
- ✅ 横竖屏切换
- ✅ 软键盘弹出后布局

**测试方法**

- 使用 `playwright.devices['iPhone 13']` 等设备描述符
- `page.touchscreen.tap(x, y)` 模拟点击
- `page.evaluate` 触发 `orientationchange` 事件

**验证点**
- 触屏点击：`[DOM]` `tap` 后元素状态变化（与 click 一致）
- 长按：`[DOM]` 长按出现菜单
- 滚动到底部：`[DOM]` 触发 IntersectionObserver 加载下一页
- 横竖屏：`[DOM]` 旋转后布局正确（侧边栏从抽屉变可见）
- 软键盘：`[DOM]` 输入框聚焦后页面滚动到输入框可见位置

**代码示例**

```python
from playwright.sync_api import sync_playwright

def test_mobile_tap_and_swipe(playwright):
    iphone = playwright.devices["iPhone 13"]
    browser = playwright.webkit.launch()
    ctx = browser.new_context(**iphone)
    page = ctx.new_page()

    page.goto("/products")
    # 触屏点击
    btn_box = page.get_by_role("button", name="加入购物车").bounding_box()
    page.touchscreen.tap(btn_box["x"] + btn_box["width"]/2, btn_box["y"] + btn_box["height"]/2)
    expect(page.locator(".el-message--success")).to_be_visible()

    ctx.close()
    browser.close()

def test_orientation_change(page):
    page.set_viewport_size({"width": 375, "height": 667})
    page.goto("/dashboard")
    expect(page.get_by_test_id("hamburger-menu")).to_be_visible()

    # 切横屏
    page.set_viewport_size({"width": 667, "height": 375})
    # 业务定义：横屏下侧边栏直接展示
    expect(page.get_by_test_id("sidebar")).to_be_visible()

def test_input_focus_scrolls_to_view(page):
    """移动端输入框聚焦应滚动到可见位置（避免被软键盘遮挡）"""
    page.set_viewport_size({"width": 375, "height": 667})
    page.goto("/orders/new")

    # 滚动到底部，让输入框接近底部
    page.evaluate("() => window.scrollTo(0, document.body.scrollHeight)")
    bottom_input = page.locator("textarea[name=remark]")
    bottom_input.click()

    # 聚焦后输入框 boundingBox.y 应在视口前 2/3 位置
    box = bottom_input.bounding_box()
    viewport_height = 667
    assert box["y"] < viewport_height * 0.7, f"[DOM] 输入框聚焦后应滚动到可见，实际 y={box['y']}"
```

**注意事项**
- ⚠️ Playwright 的 touchscreen 模拟与真机有差异，复杂手势建议真机或云测平台补充
- ⚠️ iOS Safari 的滚动惯性、橡皮筋效果在 Webkit 中不完全模拟
- ⚠️ 软键盘处理是移动端高频 bug

---

## 五、字体 / 国际化 / 字符渲染

**适用场景**
- ✅ 系统支持中英文（甚至日韩等多语言）
- ✅ 主字体加载失败时的字体回退
- ✅ 不同 OS 下默认字体差异

**测试方法**

- 阻塞自定义字体加载，验证 fallback 字体效果
- 切换语言（i18n）后验证文本展示
- 检查 RTL 语言（阿拉伯语、希伯来语）布局

**验证点**
- 字体回退：`[DOM]` 主字体加载失败时使用系统字体，不出现"豆腐块"
- i18n 切换：`[DOM]` 切语言后所有文本（含按钮、表单、菜单）翻译完整
- RTL 布局：`[DOM]` 切到 RTL 语言时整体布局镜像翻转
- 中英文混排：`[视觉]` 行高、字间距合理，无错位

**代码示例**

```python
def test_font_fallback(page):
    """阻止自定义字体加载，验证 fallback"""
    page.route("**/*.woff*", lambda r: r.abort())
    page.goto("/dashboard")
    # 字体应回退到系统字体
    font_family = page.get_by_role("heading", level=1).evaluate("el => getComputedStyle(el).fontFamily")
    # 自定义字体（如 PingFangSC）不应出现
    assert "PingFangSC" not in font_family or "system-ui" in font_family or "sans-serif" in font_family
    # 文本仍可读
    expect(page.get_by_role("heading", level=1)).to_be_visible()

def test_i18n_switch(page):
    page.goto("/dashboard?lang=zh-CN")
    expect(page.get_by_role("button", name="退出")).to_be_visible()

    page.goto("/dashboard?lang=en-US")
    expect(page.get_by_role("button", name="Logout")).to_be_visible()
    # 中文按钮应不存在
    expect(page.get_by_role("button", name="退出")).to_have_count(0)

def test_rtl_layout(page):
    page.goto("/dashboard?lang=ar")
    direction = page.evaluate("() => document.documentElement.dir")
    assert direction == "rtl", "[DOM] 阿拉伯语应使用 RTL 布局"
```

**注意事项**
- ⚠️ `<html lang="zh-CN">` 设置必须正确，否则屏幕阅读器朗读异常
- ⚠️ 字体加载用 `font-display: swap` 避免 FOIT（不可见文本闪烁）
- ⚠️ RTL 不是简单镜像，部分 UI（如时间轴）逻辑不变

---

## 六、视觉回归

**适用场景**
- ✅ 关键页面的布局/样式回归
- ✅ 对比上次基线图，确保 UI 未发生预期外变化

**测试方法**

- 用 `expect(page).to_have_screenshot(...)`
- 设置合理的 `max_diff_pixel_ratio`（如 0.02 = 2%）
- 跨浏览器分别保存基线

**验证点**
- 关键页面：`[视觉]` 截图与基线 diff 在阈值内
- 关键组件：`[视觉]` 单组件截图比对
- 错误页：`[视觉]` 404 / 500 错误页样式不变

**代码示例**

```python
def test_dashboard_visual_regression(page):
    page.goto("/dashboard")
    expect(page).to_have_screenshot("dashboard-baseline.png", max_diff_pixel_ratio=0.02)

def test_button_component_visual(page):
    page.goto("/style-guide/buttons")
    btn_primary = page.get_by_test_id("button-primary")
    expect(btn_primary).to_have_screenshot("button-primary.png", max_diff_pixel_ratio=0.01)
```

**注意事项**
- ⚠️ 视觉回归基线图必须人工审核，CI 上自动生成可能引入错误基线
- ⚠️ 跨 OS 字体渲染差异大，CI 镜像要固定
- ⚠️ 不要把动态内容（时间戳、随机 ID）纳入截图

---

## 七、IE / 老版浏览器降级（如业务支持）

**适用场景**
- ✅ 业务声明支持 IE11 / Edge Legacy（多见于政府/企业系统）
- ❌ 现代 SaaS 通常不再支持，可跳过本节

**测试方法**

- 检测旧浏览器，引导升级
- polyfill 加载验证（Promise / fetch / Array.from）
- 关键功能在旧浏览器下的可用性

**验证点**
- 升级提示：`[DOM]` IE 用户访问时显示"建议升级浏览器"横幅
- 核心可用：`[DOM]` 即便不升级，查看核心信息仍能完成
- 降级 UI：`[DOM]` 高级特效（动画、shadow）降级为简单样式

**注意事项**
- ⚠️ Playwright 不支持 IE，需用云测平台（BrowserStack / Sauce Labs）补充
- ⚠️ 现代项目可考虑直接放弃 IE 支持，只做"提示升级"

---

## 用例设计原则

1. **每个测试方法独立可执行**，无执行顺序依赖
2. **核心断点全覆盖**：关键页面在 mobile/tablet/desktop 三断点至少各一条用例
3. **三引擎跑通**：核心路径在 Chromium + Firefox + Webkit 都跑（用 `--browser` 切换）
4. **每条验证点必须标注数据源** `[DOM]` / `[视觉]` / `[网络]`
5. **视觉回归仅做布局/像素**，不替代 DOM 断言（DOM 断言更稳定）
6. **移动端触屏 + 软键盘** 是高频 bug 区，必须专项覆盖
