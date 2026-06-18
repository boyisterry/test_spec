---
name: ui-permission-validation
description: Web UI 权限矩阵与多角色专项测试策略，覆盖元素显隐、按钮置灰、菜单可见性、URL 直跳防护、跨租户数据隔离、超管/普通用户差异、鉴权状态失效等。每一项按【适用场景 / 测试方法 / 验证点（标注 [DOM]/[网络]/[URL]/[Storage] 数据源） / 注意事项】四段呈现，并配 Playwright 代码示例。由 ui-playwright-test 按需调用，也可在为 RBAC 系统、多租户 SaaS 设计 UI 用例时直接使用。关键词：UI权限、RBAC、多角色、多租户、跨租户、URL直跳、鉴权状态、按钮置灰、菜单显隐。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.16"
---

# Web UI 权限矩阵与多角色专项策略

针对"多角色 / 多租户 / RBAC"系统验证前端权限控制是否完整，以及"前端隐藏 + 后端拦截"的双层防护是否到位。

## 通用约定

- **数据源标签**：每条验证点必须标注 `[DOM]` / `[网络]` / `[URL]` / `[Storage]`
- **核心原则**：**前端只是体验，后端才是安全**——前端隐藏的入口必须验证后端也会拦截直接调用
- **角色覆盖**：所有用例至少覆盖 2 个角色（高权限 + 低权限）形成对照

---

## 一、元素显隐 / 按钮置灰

**适用场景**
- 不同角色看到不同的按钮、菜单、表格列
- 同一按钮在不同状态下置灰（如已审批的不能再审批）

**测试方法**

- 多 fixture：`high_priv_page` / `limited_page` / `readonly_page`
- 同一页面分别用不同角色访问
- 程序化操作（绕过 UI）：调用 `evaluate` 让置灰按钮变可点

**验证点**
- 高权限可见：`[DOM]` 高权限角色看到"审批"按钮
- 低权限隐藏：`[DOM]` 低权限角色不应看到"审批"按钮（`toHaveCount(0)` 或 disabled）
- 表格列差异：`[DOM]` 高权限与低权限角色列数不同（如审计列）
- 程序化绕过：`[网络]` 即使前端去掉 disabled，调用接口仍被拒绝

**代码示例**

```python
def test_high_priv_role_sees_approval_button(high_priv_page):
    high_priv_page.goto("/orders/T001")
    expect(high_priv_page.get_by_role("button", name="审批通过")).to_be_visible()
    expect(high_priv_page.get_by_role("button", name="驳回")).to_be_visible()

def test_limited_role_cannot_see_approval(limited_page):
    limited_page.goto("/orders/T001")
    expect(limited_page.get_by_role("button", name="审批通过")).to_have_count(0)

def test_disabled_button_bypass_blocked_by_backend(limited_page):
    """前端置灰按钮，强制点击仍被服务端拒绝"""
    limited_page.goto("/orders/T001")
    # 强制启用按钮
    limited_page.evaluate("""
        document.querySelectorAll('button[disabled]').forEach(b => b.disabled = false);
    """)
    response_status = []
    limited_page.on("response", lambda r: response_status.append(r.status) if "/api/approve" in r.url else None)

    limited_page.get_by_role("button", name="审批通过").click()
    limited_page.wait_for_timeout(2000)
    assert 403 in response_status, "[网络] 前端置灰被绕过时，后端必须返回 403"
    expect(limited_page.locator(".el-message--error")).to_contain_text("您没有权限")
```

**注意事项**
- 注意："前端隐藏"不等于"安全"，必须配合服务端权限校验
- 注意：表格列差异要用列数 + 列名双重断言
- 注意：按钮置灰原因要 tooltip 提示（如"该订单已审批"）

---

## 二、菜单可见性 / 路由守卫

**适用场景**
- 侧边栏 / 顶部导航的菜单项按角色显隐
- 用户输入 URL 直接访问无权限页面

**测试方法**

- 不同角色上下文查看菜单结构
- 拼接无权限页面 URL 直接 `goto`
- 检查路由守卫是否拦截

**验证点**
- 菜单显隐：`[DOM]` 不同角色看到的菜单数量/文案差异
- URL 直跳被拦截：`[URL]` 跳到受限页面后被重定向到 `/403` 或无权限提示页
- 不闪烁：`[DOM]` 拦截前不应短暂展示真实页面内容
- 浏览器后退：`[URL]` 后退到无权限页应再次被拦截

**代码示例**

```python
def test_high_priv_menu_visible(high_priv_page):
    high_priv_page.goto("/dashboard")
    expect(high_priv_page.get_by_role("link", name="用户管理")).to_be_visible()
    expect(high_priv_page.get_by_role("link", name="系统配置")).to_be_visible()

def test_limited_menu_restricted(limited_page):
    limited_page.goto("/dashboard")
    expect(limited_page.get_by_role("link", name="用户管理")).to_have_count(0)
    expect(limited_page.get_by_role("link", name="系统配置")).to_have_count(0)

def test_url_direct_access_blocked(limited_page):
    """低权限角色直接访问受限 URL 被路由守卫拦截"""
    limited_page.goto("/restricted/users")
    # 等路由守卫生效
    for _ in range(20):
        url = limited_page.url
        if "#/403" in url or "#/forbidden" in url or "#/dashboard" in url:
            break
        limited_page.wait_for_timeout(200)
    assert "#/restricted" not in limited_page.url, f"[URL] 低权限角色不应能进入受限页面，当前：{limited_page.url}"

def test_no_flash_of_protected_content(limited_page):
    """拦截前不应短暂展示真实页面内容"""
    leaked_content = []
    limited_page.on("framenavigated", lambda f: leaked_content.append(limited_page.evaluate("() => document.title")))

    limited_page.goto("/restricted/users")
    limited_page.wait_for_timeout(1000)

    assert "用户管理" not in str(leaked_content), "[DOM] 拦截前不应泄漏真实页面标题"
```

**注意事项**
- 注意：路由守卫应在导航前判断，避免页面已渲染再跳转造成闪烁
- 注意：后退键处理：浏览器历史栈中的禁区页面不应能后退访问
- 注意：子路由权限要逐层校验

---

## 三、跨租户 / 跨用户数据隔离

**适用场景**
- SaaS 多租户系统（租户 A 不应看到租户 B 的数据）
- 同一用户不应看到其他用户的私有数据
- 列表查询 / 详情查询 / 关联查询都要测

**测试方法**

- 租户 A 上下文创建一条数据 → 拿到 ID
- 切换到租户 B 上下文 → 用 ID 直接访问详情
- 列表查询：用 URL 参数 `?tenantId=A` 强制查询其他租户
- API 调用：直接 `evaluate` 调用 `/api/orders/<otherTenantOrderId>`

**验证点**
- 列表隔离：`[DOM]` 租户 B 看不到租户 A 的记录
- 详情拒访：`[网络]` 直接访问其他租户的详情 ID 返回 404 或 403
- 不泄漏：`[网络]` 错误响应不能包含其他租户的数据片段
- URL 参数无效：`[网络]` 强制传 `tenantId=A` 仍按当前 token 的租户过滤

**代码示例**

```python
def test_cross_tenant_list_isolation(tenant_a_page, tenant_b_page, fixture_order_id_in_tenant_a):
    tenant_b_page.goto("/orders")
    # 租户 B 列表不应包含租户 A 的订单
    rows = tenant_b_page.locator("table tbody tr")
    count = rows.count()
    for i in range(count):
        text = rows.nth(i).text_content()
        assert fixture_order_id_in_tenant_a not in text

def test_cross_tenant_detail_blocked(tenant_b_page, fixture_order_id_in_tenant_a):
    """租户 B 直接访问租户 A 订单详情应 404"""
    response_status = []
    tenant_b_page.on("response", lambda r: response_status.append(r.status) if f"/api/orders/{fixture_order_id_in_tenant_a}" in r.url else None)

    tenant_b_page.goto(f"/orders/{fixture_order_id_in_tenant_a}")
    tenant_b_page.wait_for_timeout(2000)
    assert any(s in (403, 404) for s in response_status), f"[网络] 跨租户访问应被拒：{response_status}"
    expect(tenant_b_page.locator(".empty-state")).to_contain_text("订单不存在")

def test_force_tenantid_param_ignored(tenant_b_page):
    """URL 强制传其他租户 ID 应被忽略"""
    with tenant_b_page.expect_request("**/api/orders**") as req_info:
        tenant_b_page.goto("/orders?tenantId=A")
    # 服务端应按 token 过滤，而不是按 URL 参数
    req = req_info.value
    # 即使前端传了 tenantId=A，服务端也应忽略
    response = req.response()
    body = response.json()
    for item in body.get("list", []):
        assert item.get("tenantId") != "A", "[网络] 服务端不应按 URL 参数过滤租户"
```

**注意事项**
- 注意：租户隔离必须在服务端通过 token 强制过滤，不依赖前端
- 注意：错误响应文案要避免泄漏（如不要写"订单属于其他租户"，应统一返回"订单不存在"）
- 注意：关联查询（如订单 → 用户）要验证关联数据也按租户隔离

---

## 四、鉴权状态失效与清理

**适用场景**
- token 过期后的处理
- 多 Tab 共享鉴权状态
- 主动清理后的状态同步

**测试方法**

- mock 401 模拟 token 过期
- 删除 localStorage 中的 token 后操作
- 多 Tab：一个 Tab 清理状态，另一个 Tab 应自动失效

**验证点**
- 401 处理：`[URL]` 跳到项目定义的鉴权入口或拒绝页，`[Storage]` 清 token
- 多 Tab 同步：`[Storage]` 状态清理后所有 Tab 失效（通过 `storage` 事件）
- 退出清理：`[Storage]` 退出后 token / 用户信息全部清除

**代码示例**

```python
def test_token_expired_clears_state(page):
    page.route("**/api/**", lambda r: r.fulfill(status=401, body='{"msg":"token expired"}'))
    page.goto("/orders")
    page.wait_for_timeout(500)
    token = page.evaluate("() => localStorage.getItem('token')")
    assert not token

def test_state_clear_removes_all(page):
    page.goto("/dashboard")
    page.get_by_role("button", name="退出").click()
    page.wait_for_timeout(1000)

    # token 应被清
    token = page.evaluate("() => localStorage.getItem('token')")
    user = page.evaluate("() => sessionStorage.getItem('user')")
    assert not token
    assert not user

def test_multi_tab_state_clear_sync(context):
    """一个 Tab 退出，另一个 Tab 也应失效"""
    page1 = context.new_page()
    page2 = context.new_page()
    page1.goto("/dashboard")
    page2.goto("/orders")

    page1.get_by_role("button", name="退出").click()
    page2.wait_for_timeout(2000)

    # page2 应无法继续使用原鉴权状态
    page2.bring_to_front()
    page2.get_by_role("button", name="刷新").click()
    page2.wait_for_timeout(500)
    token = page2.evaluate("() => localStorage.getItem('token')")
    assert not token
```

**注意事项**
- 注意：token 应放 httpOnly cookie 比 localStorage 更安全（防 XSS），但 SPA 多用 localStorage
- 注意：多 Tab 同步可通过 `storage` 事件或 BroadcastChannel 实现

---

## 五、敏感操作二次确认

**适用场景**
- 删除、批量操作、解除绑定、关闭账户
- 资金类操作（退款、转账、充值）

**测试方法**

- 触发敏感操作 → 弹出确认弹窗
- 取消 / 确认 / 关闭弹窗三种路径
- 高风险操作要求二次确认或一次性校验码

**验证点**
- 弹窗存在：`[DOM]` 点击删除后弹窗出现，含"确认"和"取消"按钮
- 取消不发请求：`[网络]` 取消后无请求发出
- 确认才执行：`[网络]` 仅在确认后请求发出
- 二次校验：`[DOM]` 高风险操作（如关闭账户）要求明确确认

**代码示例**

```python
def test_delete_requires_confirmation(page):
    requests = []
    page.on("request", lambda r: requests.append(r) if "/api/orders/T001" in r.url and r.method == "DELETE" else None)

    page.goto("/orders/T001")
    page.get_by_role("button", name="删除").click()

    # 弹窗出现
    expect(page.locator(".el-message-box")).to_be_visible()
    expect(page.locator(".el-message-box")).to_contain_text("确认删除该订单")

    # 取消
    page.get_by_role("button", name="取消").click()
    page.wait_for_timeout(500)
    assert len(requests) == 0, "[网络] 取消不应发起删除请求"

    # 重新触发并确认
    page.get_by_role("button", name="删除").click()
    page.get_by_role("button", name="确定").click()
    page.wait_for_timeout(2000)
    assert len(requests) == 1

def test_close_profile_requires_confirmation(page):
    page.goto("/profile")
    page.get_by_role("button", name="注销账户").click()
    expect(page.locator(".el-dialog")).to_contain_text("确认注销账户")

    # 未确认风险提示时不可提交
    expect(page.get_by_role("button", name="确认注销")).to_be_disabled()
```

**注意事项**
- 注意：弹窗文案要明确不可逆（如"删除后无法恢复"）
- 注意：高风险操作的二次校验应由项目私有实现提供，skill 不生成具体鉴权流程
- 注意：批量删除要显示数量（"确认删除 N 条订单"）

---

## 用例设计原则

1. **每个测试方法独立可执行**，每个用例都明确指定角色 fixture
2. **正反向配对**：高权限可访问 + 低权限被拒绝 + 程序化绕过仍被服务端拦截
3. **前后端双层防护**：前端 UI 隐藏 + 后端 API 拦截都要测
4. **每条验证点必须标注数据源** `[DOM]` / `[网络]` / `[URL]` / `[Storage]`
5. **角色矩阵覆盖**：用 `pytest.mark.parametrize` 跑不同角色的差异
6. **跨租户必查**：SaaS 系统的隔离漏洞往往在关联查询和 URL 参数处
