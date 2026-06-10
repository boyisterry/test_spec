"""pytest 配置：统一开启视频/截图，便于失败排查。

支持移动 Web（device emulation）和项目自定义鉴权夹具。

本文件位于 assets/ 目录，供参考和 copySkillAssets() 复制。
codegen 生成时使用 templates/conftest.py.tpl，两者内容保持同步。
"""
import json
import os
from pathlib import Path

import allure
import pytest

ROOT = Path(__file__).resolve().parent
FIXTURES = ROOT / "fixtures" / "data.json"


# ---------------------------------------------------------------------------
# pytest 选项
# ---------------------------------------------------------------------------

def pytest_addoption(parser):
    parser.addoption(
        "--device",
        default=None,
        help="Playwright device descriptor (e.g. 'iPhone 13'). Empty = desktop.",
    )
    parser.addoption(
        "--base-url",
        default=None,
        help="Override base URL. Falls back to UI_BASE_URL env var / fixtures/data.json.",
    )

# ---------------------------------------------------------------------------
# 标记与报告
# ---------------------------------------------------------------------------

def pytest_collection_modifyitems(config, items):
    # 给所有用例打上 allure 标签，方便分类
    for item in items:
        item.add_marker(pytest.mark.ui)


# 失败时自动附加截图到 allure
@pytest.hookimpl(hookwrapper=True, tryfirst=True)
def pytest_runtest_makereport(item, call):
    outcome = yield
    rep = outcome.get_result()
    if rep.when == "call" and rep.failed:
        page = item.funcargs.get("page")
        if page is not None:
            try:
                allure.attach(
                    page.screenshot(full_page=True),
                    name=f"failure-{item.name}",
                    attachment_type=allure.attachment_type.PNG,
                )
            except Exception:
                pass


# ---------------------------------------------------------------------------
# 环境配置 fixture
# ---------------------------------------------------------------------------

@pytest.fixture(scope="session")
def env(request):
    """加载 fixtures/data.json 并合并环境变量 + CLI 选项。"""
    data = {}
    if FIXTURES.exists():
        data = json.loads(FIXTURES.read_text(encoding="utf-8"))

    # 环境变量覆盖
    for key, env_var in [
        ("base_url", "UI_BASE_URL"),
    ]:
        val = os.environ.get(env_var)
        if val:
            data[key] = val

    # CLI --base-url 最高优先级
    base_url = request.config.getoption("--base-url", default=None)
    if base_url:
        data["base_url"] = base_url

    return data


# ---------------------------------------------------------------------------
# browser context 配置（支持移动 Web + base URL）
# ---------------------------------------------------------------------------

@pytest.fixture(scope="session")
def browser_context_args(browser_context_args, playwright, request, env):
    device = request.config.getoption("--device", default=None)
    args = dict(browser_context_args)
    if device and device in playwright.devices:
        args.update(playwright.devices[device])
    # base_url: env fixture 已合并 CLI / 环境变量 / data.json
    if env.get("base_url"):
        args["base_url"] = env["base_url"]
    args["ignore_https_errors"] = True
    args["locale"] = "zh-CN"
    return args


@pytest.fixture(scope="session")
def browser_type_launch_args(browser_type_launch_args):
    """默认 headless；可通过 UI_BASE_URL 环境变量判断是否需要 headed 模式。"""
    args = dict(browser_type_launch_args)
    # 如果设置了 channel（如系统 Chrome），自动传入
    channel = os.environ.get("PLAYWRIGHT_BROWSER_CHANNEL")
    if channel:
        args["channel"] = channel
    return args


# 项目如需鉴权状态，请在本文件中添加项目私有 fixture，或通过
# pytest-playwright 的 storage_state 机制在 browser_context_args 中注入。
