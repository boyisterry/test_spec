[pytest]
pythonpath = .
testpaths = cases
addopts =
    -ra
    --tracing=retain-on-failure
    --screenshot=only-on-failure
    --video=retain-on-failure
    --alluredir=allure-results
markers =
    ui: UI 自动化用例
    mobile: 移动 Web 用例（需配合 --device 运行）
    smoke: 冒烟用例
    p0: 优先级 P0
    p1: 优先级 P1
    p2: 优先级 P2
log_cli = true
log_cli_level = INFO
