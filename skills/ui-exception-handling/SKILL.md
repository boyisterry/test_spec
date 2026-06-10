---
name: ui-exception-handling
description: Web UI 异常处理与错误恢复专项测试策略，覆盖 4xx/5xx 服务端错误、断网/慢网络/超时、JS 运行时报错、空状态、降级渲染、错误边界、重试机制等。每一项按【适用场景 / 测试方法 / 验证点（标注 [DOM]/[网络]/[Console]/[URL]/[Storage] 数据源） / 注意事项】四段呈现，并配 Playwright 代码示例。由 ui-playwright-test 按需调用，也可在为高可用页面、网络敏感场景设计 UI 用例时直接使用。关键词：UI异常、网络异常、服务端错误、断网、慢网络、超时、JS报错、空状态、降级、错误边界、重试。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.11"
---

# Web UI 异常处理与错误恢复专项策略

针对"网络异常 / 服务端错误 / 前端运行时异常 / 边缘空状态"场景验证前端是否做了正确的兜底、降级、重试和错误反馈。

## 通用约定

- **数据源标签**：每条验证点必须标注 `[DOM]` / `[网络]` / `[Console]` / `[URL]` / `[Storage]`
- **核心原则**：异常路径的 UI 反馈**必须明确**——用户能看懂、能操作、不阻塞主流程
- **零白屏**：任何异常都不能导致整页白屏 / 永久 loading

---

## 一、HTTP 4xx 错误处理

**适用场景**
- ✅ 业务接口返回 400 / 401 / 403 / 404 / 409 / 429
- ❌ 不适用：HTTP 200 但 body 含错误码（属"业务错误"，与"HTTP 错误"不同）

**测试方法**

- 用 `page.route` mock 各种 4xx 响应
- 401：鉴权状态缺失 / token 过期
- 403：权限不足
- 404：资源不存在
- 409：状态冲突
- 429：限流

**验证点**
- 401 → 鉴权失败处理：`[URL]` 跳到项目定义的鉴权入口或拒绝页，`[Storage]` 清除过期 token
- 403 → 友好提示：`[DOM]` 显示"您没有权限执行此操作"
- 404 → 错误页：`[DOM]` 显示"资源不存在"或自定义 404 页
- 409 → 业务提示：`[DOM]` 显示"该订单已被审批，请刷新"
- 429 → 限流提示：`[DOM]` 显示"操作过于频繁，请稍后再试"
- 错误文案不应暴露服务端内部信息（如 stack trace）

**代码示例**

```python
def test_401_clears_expired_state(page):
    page.route("**/api/orders", lambda r: r.fulfill(status=401, body='{"msg":"unauthorized"}'))
    page.goto("/orders")
    page.wait_for_timeout(500)
    # token 应被清除
    token = page.evaluate("() => localStorage.getItem('token')")
    assert not token, "[Storage] 401 后 token 应被清除"

def test_403_shows_friendly_error(page):
    page.route("**/api/approve", lambda r: r.fulfill(status=403, body='{"msg":"forbidden"}'))
    page.goto("/orders/T001")
    page.get_by_role("button", name="审批通过").click()
    expect(page.locator(".el-message--error")).to_contain_text("您没有权限")

def test_404_shows_resource_not_found(page):
    page.route("**/api/orders/INVALID", lambda r: r.fulfill(status=404, body='{"msg":"not found"}'))
    page.goto("/orders/INVALID")
    expect(page.locator(".empty-state")).to_contain_text("订单不存在")

def test_429_rate_limit_message(page):
    page.route("**/api/save", lambda r: r.fulfill(status=429, body='{"msg":"rate limit"}'))
    page.goto("/orders/new")
    page.get_by_role("button", name="保存").click()
    expect(page.locator(".el-message--warning")).to_contain_text("操作过于频繁")
```

**注意事项**
- ⚠️ 401 处理要避免死循环：进入鉴权入口或拒绝页后再触发 401 不应重复跳转
- ⚠️ 错误文案要走业务域翻译，不能直接显示 `{"msg":"forbidden"}`
- ⚠️ 错误码与业务码区分：HTTP 200 + body code !== 0 是"业务错误"

---

## 二、HTTP 5xx 服务端错误

**适用场景**
- ✅ 服务端宕机、依赖服务挂掉、超时
- ✅ 网关错误 502 / 503 / 504

**测试方法**

- mock 500 / 502 / 503 / 504
- 模拟空响应、非法 JSON、超大响应

**验证点**
- 友好提示：`[DOM]` "服务异常，请稍后重试"，不暴露 stack trace
- 不白屏：`[DOM]` 关键骨架仍然渲染，错误以局部提示展示
- 重试入口：`[DOM]` 提供"刷新"或"重试"按钮（核心查询页）
- 上报埋点：`[Console]` 或 `[网络]` 错误上报接口被调用

**代码示例**

```python
def test_500_shows_friendly_error_no_stack(page):
    page.route("**/api/orders", lambda r: r.fulfill(
        status=500,
        body='{"error":"NullPointerException at com.example.OrderService:123"}'
    ))
    page.goto("/orders")
    expect(page.locator(".error-message")).to_contain_text("服务异常")
    expect(page.locator(".error-message")).not_to_contain_text("NullPointerException")

def test_500_does_not_white_screen(page):
    page.route("**/api/orders", lambda r: r.fulfill(status=500, body=""))
    page.goto("/orders")
    # 头部、侧边栏等公共骨架仍应渲染
    expect(page.locator("header")).to_be_visible()
    expect(page.locator("nav.sidebar")).to_be_visible()

def test_invalid_json_response(page):
    """服务端返回非 JSON 不应崩溃"""
    page.route("**/api/orders", lambda r: r.fulfill(
        status=200,
        content_type="application/json",
        body="<html><body>500</body></html>"  # 假的 JSON
    ))
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    page.goto("/orders")
    page.wait_for_timeout(2000)
    expect(page.locator(".error-message")).to_be_visible()
    # 不应抛出未捕获的异常
    assert len(errors) == 0, f"非法 JSON 不应导致 pageerror：{errors}"
```

**注意事项**
- ⚠️ 5xx 不应暴露任何服务端内部信息（stack / 表名 / 路径）
- ⚠️ 错误页要保留头部/侧边栏，不能整页崩溃
- ⚠️ 重试按钮要避免死循环（连续失败 3 次后让用户手动刷新）

---

## 三、断网 / 慢网络 / 超时

**适用场景**
- ✅ 移动端弱网环境
- ✅ 桌面端短暂断网
- ✅ 长操作超时

**测试方法**

- 断网：`context.set_offline(True)`
- 慢网络：`page.route` 中加 `wait_for_timeout(N)` 延迟响应
- 超时：让请求永不返回

**验证点**
- 断网提示：`[DOM]` 全局横幅"网络已断开"或操作时显示"网络异常"
- 慢网络 loading：`[DOM]` 长时间 loading 不应让按钮被遮挡
- 超时降级：`[DOM]` 操作超时（10s+）后显示"请求超时，请重试"
- 断网恢复：`[DOM]` 网络恢复后自动重连/重新拉取数据

**代码示例**

```python
def test_offline_shows_banner(context, page):
    page.goto("/orders")
    expect(page.get_by_test_id("offline-banner")).not_to_be_visible()

    context.set_offline(True)
    page.get_by_role("button", name="刷新").click()
    expect(page.get_by_test_id("offline-banner")).to_be_visible()
    expect(page.get_by_test_id("offline-banner")).to_contain_text("网络已断开")

def test_slow_network_loading_indicator(page):
    page.route("**/api/orders", lambda r: page.wait_for_timeout(5000) or r.continue_())
    page.goto("/orders")
    # loading 应在响应到达前一直显示
    expect(page.locator(".el-loading-mask")).to_be_visible()
    # 等响应到达
    expect(page.locator(".el-loading-mask")).not_to_be_visible(timeout=10000)

def test_request_timeout(page):
    """请求 10s 不返回应触发超时提示"""
    page.route("**/api/long-task", lambda r: page.wait_for_timeout(15000) or r.continue_())
    page.goto("/orders/T001")
    page.get_by_role("button", name="生成报表").click()
    # 业务侧定义超时 10s
    expect(page.locator(".el-message--error")).to_contain_text("请求超时", timeout=12000)
```

**注意事项**
- ⚠️ 断网检测可通过 `navigator.onLine` 或 fetch 失败感知，前端要选定一种
- ⚠️ 移动端的"假在线"（连上 WiFi 但无外网）需特殊处理
- ⚠️ 超时时长要业务确认（一般 10-30s）

---

## 四、JS 运行时错误监控

**适用场景**
- ✅ 全流程冒烟（关键路径上的 console error 监控）
- ✅ 第三方 SDK 加载失败兜底

**测试方法**

- 全程注册 `pageerror` + `console` 监听
- 跑完业务流程后断言无错误
- 故意触发已知场景（缺数据、空对象访问）验证错误边界

**验证点**
- pageerror = 0：`[Console]` 全程不应有 `Uncaught` 异常
- console.error = 0：`[Console]` 关键路径不应有错误日志
- 错误边界：`[DOM]` React/Vue 组件抛错时显示降级 UI 而非整页白屏
- 上报：`[网络]` 错误监控接口（如 Sentry）被调用

**代码示例**

```python
def test_no_runtime_errors_in_workflow(page):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)

    page.goto("/dashboard")
    page.get_by_role("link", name="订单").click()
    page.get_by_role("button", name="新建").click()
    page.get_by_label("标题").fill("test")
    page.get_by_role("button", name="保存").click()
    expect(page.locator(".el-message--success")).to_be_visible()

    # 过滤已知第三方噪声
    real_errors = [e for e in errors if "third-party-sdk" not in e]
    assert len(real_errors) == 0, f"[Console] 全程不应有错误：\n{real_errors}"

def test_error_boundary_renders_fallback(page):
    """组件内抛错应被错误边界捕获，不影响其他区域"""
    page.goto("/dashboard?inject_error=user-card")
    expect(page.get_by_test_id("user-card-fallback")).to_contain_text("此模块加载失败")
    # 其他模块仍正常
    expect(page.get_by_test_id("order-list")).to_be_visible()
```

**注意事项**
- ⚠️ 第三方 SDK（埋点、地图、广告）的 error 要过滤，避免误报
- ⚠️ React 错误边界需要显式声明 `componentDidCatch` / Vue `errorCaptured`
- ⚠️ Promise rejection 单独监听 `unhandledrejection`

---

## 五、空状态 / 边缘场景

**适用场景**
- ✅ 列表无数据、搜索无结果、筛选后无匹配
- ✅ 用户首次进入（无历史记录）
- ✅ 数据全部被删除后

**测试方法**

- mock 接口返回 `{ list: [], total: 0 }`
- 用户主动清空筛选条件
- 删除所有记录后查看列表

**验证点**
- 空状态展示：`[DOM]` 不显示空表格，而是友好的空状态图 + 提示语
- 操作引导：`[DOM]` 提供"创建第一条"或"清空筛选"按钮
- total 为 0 时分页：`[DOM]` 分页器隐藏或显示 "0 条"
- 不显示 null：`[DOM]` 字段为 null 时显示 "-" 或空，不显示 "null"/"undefined"

**代码示例**

```python
def test_empty_list_shows_empty_state(page):
    page.route("**/api/orders**", lambda r: r.fulfill(
        status=200,
        body='{"list":[],"total":0}'
    ))
    page.goto("/orders")
    expect(page.get_by_test_id("empty-state")).to_be_visible()
    expect(page.get_by_test_id("empty-state")).to_contain_text("暂无订单")
    expect(page.get_by_role("button", name="创建订单")).to_be_visible()
    # 表格不应显示
    expect(page.locator("table tbody tr")).to_have_count(0)

def test_filter_no_match_shows_clear_filter(page):
    page.goto("/orders")
    page.get_by_label("搜索").fill("xxxxxxxxxx_no_match")
    page.get_by_role("button", name="查询").click()
    expect(page.get_by_test_id("empty-state")).to_be_visible()
    expect(page.get_by_role("button", name="清空筛选")).to_be_visible()

def test_null_field_displays_dash(page):
    page.route("**/api/orders**", lambda r: r.fulfill(
        status=200,
        body='{"list":[{"id":"T001","title":null,"amount":null}],"total":1}'
    ))
    page.goto("/orders")
    row = page.locator("table tbody tr").first
    expect(row.locator("td").nth(1)).to_have_text("-")  # title null → "-"
    # 不应显示 "null" 字符串
    expect(row).not_to_contain_text("null")
    expect(row).not_to_contain_text("undefined")
```

**注意事项**
- ⚠️ 空状态文案要按场景区分（无数据 vs 筛选无结果 vs 加载失败）
- ⚠️ null 与 undefined 处理要前后端约定一致
- ⚠️ 列表数据 `total > list.length` 时分页要正确

---

## 六、降级渲染与离线模式

**适用场景**
- ✅ 关键依赖服务挂掉时的降级（如评分服务挂了，详情页仍可看）
- ✅ PWA / 离线模式
- ✅ 静态资源 CDN 失败的兜底

**测试方法**

- 单独 mock 某个非核心接口失败
- 模拟图片资源 404
- 模拟 CDN JS 加载失败

**验证点**
- 局部降级：`[DOM]` 失败的模块显示降级 UI 或隐藏，不影响其他区域
- 图片兜底：`[DOM]` 图片加载失败显示默认占位图
- JS 失败兜底：`[DOM]` 即便某个第三方 JS 加载失败，主功能仍可用

**代码示例**

```python
def test_optional_service_failure_does_not_block(page):
    """评分服务挂了，订单详情仍可查看"""
    page.route("**/api/rating/**", lambda r: r.fulfill(status=500))
    page.goto("/orders/T001")
    expect(page.get_by_test_id("order-detail")).to_be_visible()
    expect(page.get_by_test_id("rating-fallback")).to_contain_text("评分加载失败")

def test_image_fallback(page):
    """图片 404 时显示占位图"""
    page.route("**/avatar/**", lambda r: r.fulfill(status=404))
    page.goto("/users/u001")
    img = page.locator("img.avatar")
    src = img.get_attribute("src")
    # 业务定义：失败后 onerror 会切到默认图
    page.wait_for_timeout(500)
    new_src = img.get_attribute("src")
    assert "default-avatar" in new_src, "[DOM] 头像加载失败应回退到默认图"
```

**注意事项**
- ⚠️ 降级标准要业务定义（哪些是核心、哪些可降级）
- ⚠️ 默认占位图要有合适尺寸，避免布局抖动

---

## 用例设计原则

1. **每个测试方法独立可执行**，无执行顺序依赖
2. **正反向配对**：异常用例必须验证 `[DOM]` 用户感知 + `[Console]` 无未捕获异常
3. **零白屏底线**：任何异常都不能导致整页崩溃
4. **每条验证点必须标注数据源** `[DOM]` / `[网络]` / `[Console]` / `[URL]` / `[Storage]`
5. **mock 必须在 `goto` 前注册**，否则首屏请求漏拦截
6. **异常文案不暴露内部信息**：stack/SQL/路径都不应出现在 UI
