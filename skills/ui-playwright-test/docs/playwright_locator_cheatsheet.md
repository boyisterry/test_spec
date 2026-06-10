# Playwright 定位器速查（Python sync API）

按推荐优先级从高到低，先尝试 1 → 2 → 3 → 4，最后兜底 5。每往下一级，鲁棒性下降、与 DOM 结构耦合升高。

## 1. `get_by_role` — 首选

按 ARIA role + 可访问名称定位。对按钮、链接、表单控件、表头、对话框最稳。

```python
page.get_by_role("button", name="提交").click()
page.get_by_role("link", name="查看详情").click()
page.get_by_role("checkbox", name="记住我").check()
page.get_by_role("textbox", name="邮箱").fill("a@b.com")
page.get_by_role("heading", name="工资单列表", level=1)
page.get_by_role("dialog").get_by_role("button", name="确认")
```

常见 role：`button` `link` `textbox` `checkbox` `radio` `combobox` `dialog` `heading` `tab` `row` `cell` `option` `alert`。

## 2. `get_by_label` / `get_by_placeholder` — 表单

```python
page.get_by_label("用户名").fill("xxx")
page.get_by_label("密码").fill("xxx")
page.get_by_placeholder("请输入手机号").fill("13800138000")
```

## 3. `get_by_text` — 静态文案

```python
page.get_by_text("欢迎回来", exact=True)
page.get_by_text("提交成功")
expect(page.get_by_text("订单已创建")).to_be_visible()
```

## 4. `get_by_test_id` — 项目埋点

需要前端在元素上加 `data-testid="..."`：

```python
page.get_by_test_id("submit-order")
```

可在 `conftest.py` 中改默认属性名：

```python
playwright.selectors.set_test_id_attribute("data-qa")
```

## 5. CSS / XPath — 兜底

```python
page.locator("css=.toolbar > button.primary")
page.locator("xpath=//table[@id='list']//tr[2]")
```

> 写注释说明为什么前 4 种不可用。CSS/XPath 与 DOM 结构耦合，前端重构容易破坏。

## 链式与过滤

```python
row = page.get_by_role("row", name="订单 1001")
row.get_by_role("button", name="审批").click()

# 在多个匹配中按文本/位置过滤
page.get_by_role("listitem").filter(has_text="VIP").first
```

## iframe / Shadow DOM

```python
frame = page.frame_locator("iframe[name=editor]")
frame.get_by_role("textbox").fill("hello")

# Shadow DOM 默认穿透，无需特殊处理
page.get_by_role("button", name="开关")
```

## 智能等待 vs `time.sleep`

- 永远用 `expect(...).to_be_visible(timeout=...)` 而不是 `time.sleep(3)`。
- 等接口：`with page.expect_response("**/api/orders") as r: ...`
- 等 URL：`expect(page).to_have_url(re.compile("/orders/\\d+$"))`

## 调试

```bash
PWDEBUG=1 pytest cases/test_xxx.py::TestX::test_y --headed
playwright codegen https://example.com   # 录制选择器
playwright show-trace traces/foo.zip     # 打开 trace
```
