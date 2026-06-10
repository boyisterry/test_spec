# UI 自动化用例 — {{module_name}}

由 `ui-test-case-generator` skill 生成。基于 **Playwright + pytest + allure + Page Object Model**。

## 目录结构

```
.
├── conftest.py          # 浏览器/上下文 fixture
├── pytest.ini           # pytest 配置（trace、screenshot、allure）
├── pages/               # Page Object，按业务模块拆分
├── cases/               # 测试用例，与 pages 一一对应
├── fixtures/data.json   # 非敏感测试数据
├── allure-results/      # 运行后产生
├── traces/              # 失败 trace
└── README.md
```

## 一次性安装

```bash
pip install playwright pytest-playwright allure-pytest pytest
playwright install chromium
```

## 运行

| 场景 | 命令 |
| --- | --- |
| 桌面 Chromium，全部用例 | `pytest -q` |
| 仅冒烟 | `pytest -q -m smoke` |
| 移动 Web（iPhone 13） | `pytest -q -m mobile --device "iPhone 13"` |
| 调试时带界面 | `pytest -q --headed --slowmo 200` |
| 单条 | `pytest cases/test_xxx.py::TestXxx::test_yyy -q` |

报告：

```bash
allure serve allure-results        # 需要安装 allure CLI
```

## 环境变量

| 变量 | 用途 | 示例 |
| --- | --- | --- |
| `UI_BASE_URL` | 被测应用根地址 | `https://staging.example.com` |

也可通过 `--base-url` 命令行覆盖。
如用例需要鉴权状态，请在项目私有 `conftest.py` 中添加 fixture，或通过 pytest-playwright storage state 注入。示例凭据只能使用 `xxx/xxx`。

## 失败排查

1. 看 `allure-results/` 或 `traces/` 下的 `.zip`：
   ```bash
   playwright show-trace traces/<file>.zip
   ```
2. 检查 `screenshots/` 中失败时刻的截图。
3. 选择器优先级：role → label → text → test_id → css；前 4 种失败再考虑 CSS。
