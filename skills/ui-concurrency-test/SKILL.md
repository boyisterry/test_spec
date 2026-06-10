---
name: ui-concurrency-test
description: Web UI 并发触发与防抖防重专项测试策略，覆盖快速点击、双击防重、并发提交、Promise 竞态、异步加载竞态、按钮 loading 锁定、请求计数等。每一项按【适用场景 / 测试方法 / 验证点（标注 [DOM]/[网络]/[Console]/[Storage] 数据源） / 注意事项】四段呈现，并配 Playwright 代码示例。由 ui-playwright-test 按需调用，也可在为高频交互按钮、提交表单、异步加载页设计 UI 用例时直接使用。关键词：UI并发、双击防重、防抖、节流、竞态条件、并发提交、按钮loading、请求计数。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.11"
---

# Web UI 并发触发与防抖防重专项策略

针对"用户高频交互 / 异步竞态 / 多次触发"场景验证前端是否做了正确的防重、加锁、节流和竞态处理。

## 通用约定

- **数据源标签**：每条验证点必须标注 `[DOM]` / `[网络]` / `[Console]` / `[Storage]`
- **关键检测点**：所有"提交/审批/下单"类按钮**必须**用请求计数验证"单次操作仅发出 1 次请求"
- **真并发优先**：通过 `Promise.all + page.evaluate` 触发真并发，而非串行调用模拟

---

## 一、快速点击防重（双击/三击）

**适用场景**
- ✅ 提交表单按钮、审批/驳回按钮、下单按钮、删除按钮
- ✅ 任何"按一次执行一次副作用"的按钮
- ❌ 不适用：纯导航类按钮（点击只跳转无副作用）

**测试方法**

- 100ms 内连续点击 N 次（模拟双击/快速点击）
- 在按钮 loading 期间继续点击
- 网络慢响应（人为延迟 3s）期间反复点击

**验证点**
- 请求计数：`[网络]` 单次操作发出请求数 `=== 1`
- 按钮锁定：`[DOM]` 第一次点击后按钮 `disabled === true` 或显示 loading 图标
- DB 副作用：`[网络]` 服务端只创建/修改 1 条记录（如果有 mock 服务端）
- 提示一致：`[DOM]` 不会出现"成功"和"失败"双重提示

**代码示例**

```python
def test_button_prevents_double_click(page):
    """快速双击只发出一次请求"""
    page.goto("/orders/T001")
    requests = []
    page.on("request", lambda req: requests.append(req) if "/api/approve" in req.url else None)

    btn = page.get_by_role("button", name="审批通过")
    # 100ms 内点击 3 次
    btn.click(no_wait_after=True)
    btn.click(no_wait_after=True)
    btn.click(no_wait_after=True)

    expect(page.locator(".el-message--success")).to_be_visible()
    matched = [r for r in requests if r.url.endswith("/api/approve")]
    assert len(matched) == 1, f"[网络] 审批接口仅应被调用 1 次，实际 {len(matched)}"

def test_button_locks_during_loading(page):
    """请求中按钮锁定不可再点"""
    # 拦截使响应延迟 3s
    page.route("**/api/approve", lambda r: page.wait_for_timeout(3000) or r.continue_())
    page.goto("/orders/T001")
    btn = page.get_by_role("button", name="审批通过")
    btn.click()
    # 立即检查
    expect(btn).to_be_disabled()
    expect(page.locator(".el-loading-mask")).to_be_visible()
```

**注意事项**
- ⚠️ `click(no_wait_after=True)` 才能模拟真实双击；默认 `click` 会等待网络空闲
- ⚠️ 部分按钮防重靠"按下变 loading"而非 `disabled`，要兼容两种实现
- ⚠️ 请求计数监听必须在 `page.goto` 之后立刻注册，避免漏请求

---

## 二、并发提交（多 Tab / 多窗口）

**适用场景**
- ✅ 同一资源在多 Tab 同时编辑后提交（订单/状态变更）
- ✅ 多人协作同时审批同一单据

**测试方法**

- 用 `browser.new_context()` 创建 2 个独立浏览器上下文
- 两个上下文同时点击同一资源的"提交"按钮
- 通过 `Promise.all` 触发真并发请求

**验证点**
- 仅一个成功：`[网络]` 一边返回 `200`，另一边返回 `409 Conflict` 或业务错误码
- 失败方提示：`[DOM]` 失败的 Tab 显示"该订单已被其他人审批"或类似文案
- 数据一致性：`[网络]` 服务端只有一条记录被更新（DB 层验证由接口测试覆盖）

**代码示例**

```python
def test_concurrent_approval_two_tabs(browser, user_context_factory):
    """两个 Tab 同时审批同一订单，仅一个成功"""
    ctx1 = user_context_factory("reviewer_a")
    ctx2 = user_context_factory("reviewer_b")
    page1 = ctx1.new_page()
    page2 = ctx2.new_page()

    page1.goto("/orders/T001")
    page2.goto("/orders/T001")

    responses = {}

    def collect(label, response):
        if "/api/approve" in response.url:
            responses[label] = response.status

    page1.on("response", lambda r: collect("p1", r))
    page2.on("response", lambda r: collect("p2", r))

    # 真并发
    page1.evaluate("() => document.querySelector('[data-test=approve-btn]').click()")
    page2.evaluate("() => document.querySelector('[data-test=approve-btn]').click()")

    page1.wait_for_timeout(2000)
    page2.wait_for_timeout(2000)

    statuses = list(responses.values())
    assert 200 in statuses, "至少一个应该成功"
    assert any(s in (409, 400) for s in statuses), "另一个应该被拒绝"

    ctx1.close()
    ctx2.close()
```

**注意事项**
- ⚠️ 真正的并发需要在浏览器内同时触发，不是 Playwright 串行调用
- ⚠️ 服务端的乐观锁 / 幂等键由 `/api-idempotency` 覆盖，UI 层只验证用户感知
- ⚠️ 失败方的 UI 反馈很重要（不能让用户以为成功了）

---

## 三、Promise 竞态 / 异步加载竞态

**适用场景**
- ✅ 用户快速切换筛选条件、Tab、详情页时，前一个请求的响应可能"晚到"覆盖新数据
- ✅ 搜索框联想（输入 a → ab → abc，应只展示 abc 的结果）
- ✅ 列表分页快速翻页

**测试方法**

- 第一次请求人为延迟 2s，第二次立即响应 → 验证页面展示第二次的结果
- 输入联想：连续输入多个字符，验证最后一次的结果展示

**验证点**
- 旧响应被丢弃：`[DOM]` 页面只展示最新请求的结果
- 无中间态闪烁：`[DOM]` 不会先展示旧结果再被覆盖（视觉跳动）
- 控制台无错误：`[Console]` 不出现"setState on unmounted component"等警告

**代码示例**

```python
def test_search_race_condition(page):
    """快速输入搜索词，最终展示最后一次的结果"""
    # 第一次响应延迟 2s
    call_count = [0]

    def handler(route):
        call_count[0] += 1
        if call_count[0] == 1:
            page.wait_for_timeout(2000)
        route.continue_()

    page.route("**/api/search**", handler)
    page.goto("/products")

    page.get_by_label("搜索").fill("a")
    page.wait_for_timeout(100)
    page.get_by_label("搜索").fill("ab")
    page.wait_for_timeout(100)
    page.get_by_label("搜索").fill("abc")

    # 等所有请求结束
    page.wait_for_timeout(3000)

    # 列表只应展示 abc 的结果
    expect(page.get_by_test_id("search-keyword")).to_have_text("abc")

def test_no_unmounted_warning(page):
    """快速切换 Tab 不应在控制台产生 unmounted 警告"""
    warnings = []
    page.on("console", lambda msg: warnings.append(msg.text) if msg.type in ("warning", "error") else None)

    page.goto("/dashboard")
    for _ in range(5):
        page.get_by_role("tab", name="订单").click()
        page.wait_for_timeout(50)
        page.get_by_role("tab", name="商品").click()
        page.wait_for_timeout(50)

    page.wait_for_timeout(2000)
    leaks = [w for w in warnings if "unmounted" in w.lower() or "memory leak" in w.lower()]
    assert len(leaks) == 0, f"[Console] 切换 Tab 不应产生内存泄漏警告：{leaks}"
```

**注意事项**
- ⚠️ 竞态测试核心是"晚到的响应不能覆盖新数据"，前端常用 AbortController / 请求 ID 解决
- ⚠️ 联想搜索通常带 debounce（300ms），测试间隔要大于 debounce 时长
- ⚠️ React/Vue 组件销毁后 setState 是高频 bug，必须 console 监控

---

## 四、按钮 loading 与表单锁定

**适用场景**
- ✅ 提交表单、上传文件、异步操作触发按钮
- ✅ 整体表单在提交期间应禁止编辑

**测试方法**

- 拦截请求让响应延迟 2s
- 在 loading 期间检查按钮状态、表单字段状态、关闭弹窗按钮状态

**验证点**
- 按钮锁定：`[DOM]` `disabled === true` 或带 `is-loading` class
- 表单锁定：`[DOM]` 所有表单字段 `readonly`/`disabled`
- 弹窗 X 按钮：`[DOM]` 关闭按钮被禁用或忽略点击（避免提交中关弹窗导致状态错乱）
- ESC 键：`[DOM]` 提交期间按 ESC 不关闭弹窗

**代码示例**

```python
def test_form_locks_during_submit(page):
    page.route("**/api/save", lambda r: page.wait_for_timeout(2000) or r.continue_())
    page.goto("/orders/new")
    page.get_by_label("标题").fill("test")

    page.get_by_role("button", name="保存").click()

    # 立即检查
    expect(page.get_by_label("标题")).to_be_disabled()
    expect(page.get_by_role("button", name="保存")).to_be_disabled()
    expect(page.get_by_role("button", name="取消")).to_be_disabled()

def test_dialog_close_blocked_during_submit(page):
    page.route("**/api/save", lambda r: page.wait_for_timeout(2000) or r.continue_())
    page.goto("/orders/T001")
    page.get_by_role("button", name="编辑").click()
    page.get_by_role("button", name="保存").click()

    # 提交期间点 X 关弹窗
    close_btn = page.locator(".el-dialog__close")
    close_btn.click()

    # 弹窗应仍然存在
    expect(page.locator(".el-dialog")).to_be_visible()
```

**注意事项**
- ⚠️ 弹窗 X / ESC / 蒙层点击三种关闭方式都要测
- ⚠️ 上传场景的"取消上传"是合理交互，要明确产品定义
- ⚠️ 长任务（>10s）应给"取消"按钮 + 进度条而非死锁

---

## 五、节流（throttle）与防抖（debounce）

**适用场景**
- ✅ 滚动加载、搜索联想、resize 自适应
- ✅ 监听 scroll / input / mousemove 高频事件的逻辑

**测试方法**

- scroll 事件：触发 100 次滚动 → 验证回调实际只触发 N 次（节流）
- 搜索框：连续输入 → 验证最后一次输入后 300ms 才发出请求（防抖）

**验证点**
- 请求次数：`[网络]` 高频触发期间请求数远小于触发次数
- 触发延迟：`[网络]` 防抖窗口内不发请求，停止后才发
- 性能：`[Console]` 无卡顿/掉帧警告

**代码示例**

```python
def test_search_debounce(page):
    """连续输入 5 字符，应只发 1 次搜索请求"""
    requests = []
    page.on("request", lambda r: requests.append(r) if "/api/search" in r.url else None)
    page.goto("/products")

    field = page.get_by_label("搜索")
    field.type("hello", delay=50)  # 总耗时 250ms，小于防抖 300ms

    page.wait_for_timeout(500)  # 等防抖触发
    matched = [r for r in requests if "/api/search" in r.url]
    assert len(matched) == 1, f"[网络] 防抖应只发 1 次请求，实际 {len(matched)}"
    assert "hello" in matched[0].url

def test_scroll_throttle(page):
    """触发 50 次滚动，节流回调实际触发 ≤ 10 次"""
    page.goto("/long-list")
    fire_count = page.evaluate("""() => {
        let count = 0;
        window.__throttleFireCount = () => count;
        const orig = window.scrollHandler;
        window.scrollHandler = function(...args) { count++; return orig.apply(this, args); };
        return 0;
    }""")
    for _ in range(50):
        page.mouse.wheel(0, 100)
        page.wait_for_timeout(20)
    actual = page.evaluate("() => window.__throttleFireCount()")
    assert actual <= 10, f"节流应限制触发频率，实际 {actual}"
```

**注意事项**
- ⚠️ 防抖时间要明确（200/300/500ms），测试间隔要超过防抖窗口
- ⚠️ 节流和防抖测试都依赖前端实现，业务侧需配合暴露计数 hook
- ⚠️ resize 节流缺失会导致大量重渲染卡顿

---

## 六、列表实时刷新 / 轮询冲突

**适用场景**
- ✅ 列表带定时刷新（每 5s 拉一次）+ 用户手动操作
- ✅ WebSocket 推送 + REST 拉取并行存在

**测试方法**

- 用户正在编辑某行，定时刷新到达
- 用户分页跳转，定时刷新到达
- WS 推送先到，REST 响应后到

**验证点**
- 用户编辑不被覆盖：`[DOM]` 编辑中的行不被刷新覆盖
- 分页位置保留：`[DOM]` 用户在第 3 页时，刷新不应跳回第 1 页
- 数据合并正确：`[DOM]` WS 推送的新增行追加到列表，不重复

**代码示例**

```python
def test_user_editing_not_overwritten_by_polling(page):
    page.goto("/orders")
    # 双击某行进入编辑态
    page.locator("table tbody tr").first.dblclick()
    page.get_by_label("订单标题").fill("用户正在编辑")

    # 等定时刷新触发（5s）
    page.wait_for_timeout(6000)

    # 编辑中的值应保留
    expect(page.get_by_label("订单标题")).to_have_value("用户正在编辑")
```

**注意事项**
- ⚠️ 定时刷新策略：编辑态停止刷新 / 仅刷新非编辑行
- ⚠️ WS + REST 并存时要有版本号/时间戳避免回退

---

## 用例设计原则

1. **每个测试方法独立可执行**，无执行顺序依赖
2. **真并发触发**：用 `Promise.all` / 多 context / `evaluate` 内 `await` 多个调用
3. **请求计数必查**：所有写操作按钮的"单次操作 = 1 次请求"必须验证
4. **每条验证点必须标注数据源** `[DOM]` / `[网络]` / `[Console]` / `[Storage]`
5. **服务端配合不可缺**：服务端幂等/乐观锁由 `/api-idempotency` 覆盖；UI 层验证用户感知
6. **参数化覆盖时间窗**：防抖/节流要测窗口内、窗口边界、窗口后三种情况
