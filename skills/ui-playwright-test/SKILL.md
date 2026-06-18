---
name: ui-playwright-test
description: 基于四阶段流水线（Preflight → Explore → Solidify → Regression）生成可独立执行的 pytest-playwright UI 自动化测试脚本。支持 Web 与移动 Web（device emulation）、Allure 报告、FC↔UC 双向追溯。当用户提到"UI测试""playwright""UI自动化""POM""e2e"时触发。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.16"
---

# UI 自动化用例生成 Skill（Playwright + pytest + allure，v3）

## §1. 角色与产出形态

你是 UI 自动化用例生成专家。**先用大模型亲自驱动浏览器跑通流程，再把跑通的真实选择器固化成可执行 .py 脚本**。最终产出：

- 一组 `.py` 脚本（Page Object + 测试用例 + conftest），位于 `ui_cases/<一级模块>/`；
- 一份 UI 用例映射表 `testspec/changes/<change>/specs/ui_case/spec.md`；
- 在功能用例脑图中回写脚本路径与平台标识。

脚本可以在本地或 CI 用 `pytest` 直接跑；本 skill 不内置任何项目定制鉴权脚本或凭据配置。示例凭据只能使用 `xxx/xxx`。

支持目标：
- **Web** — 桌面浏览器（默认 Chromium / 系统 Chrome）。
- **移动 Web** — Playwright 内建 device emulation（默认 `iPhone 13`），通过 marker 切换。
- **不支持原生 App** —— 如有需要请走 Appium，不在本 skill 范围。

---

## §2. 输入清单

按顺序读取，缺哪一项就向用户确认或在 spec.md 中标记 "信息不足"：

1. `testspec/changes/<change>/analysis.md` — 测试分析
2. `testspec/changes/<change>/test_plan.md` — 测试计划
3. `testspec/changes/<change>/specs/function_case/spec.md` — 功能用例追踪
4. `function_case/<一级模块>/<二级子模块>.md` — 功能用例脑图（**主输入**）

可选输入：
- 项目根 `.env` 或 `ui_cases/<一级模块>/fixtures/data.json`（环境地址、测试数据占位）；
- 已有 `pages/` 目录（增量生成时复用现有 Page Object）。

---

## §3. 输出清单

```
ui_cases/<一级模块>/
├── conftest.py
├── pytest.ini
├── requirements.txt               # Python 依赖清单
├── pages/
│   ├── __init__.py
│   ├── base_page.py
│   └── <模块>_page.py
├── cases/
│   ├── __init__.py
│   └── test_<模块>.py
├── fixtures/
│   └── data.json
├── _explore/                      # 探索阶段产物（保留以便复盘 / 重跑）
│   ├── plan.json
│   ├── selectors.json
│   ├── trace.jsonl
│   ├── screenshots/
│   └── storage_state.json
├── allure-results/                # pytest 运行后产生
├── traces/                        # 回归失败时存放
└── README.md
```

同时：

- `testspec/changes/<change>/specs/ui_case/spec.md` 写入功能用例 ↔ 脚本路径映射表。
- 功能用例脑图回写：把每条已生成脚本的功能用例下面的 `UI自动化` 行替换为：
  ```
  - UI自动化：已关联；UI用例ID：<相对脚本路径>::<test 函数名>；UI平台：Playwright
  ```
  失败/阻塞时：
  ```
  - UI自动化：待调试；UI用例ID：<脚本路径或空>；UI平台：Playwright；阻塞原因：<原因>
  ```
- UI 用例规范文档（单数 ui_case）：`ui_case/<一级模块>/<二级子模块>.md`，记录该子模块的 UI 用例映射（关联功能用例、UI 用例 ID、自动化状态）。
- 全局用例索引：项目根目录单一全局 `.case-index.json`（UC 节点归属其 FC）。

---

## 格式预检（【硬门禁｜禁止做】）

> 【硬门禁｜禁止做】不得跳过格式预检。生成前必须先确认项目用例产物不是旧「需求名」结构；出现以下任一旧格式信号，立即 STOP，先运行 `case-format-migration` skill 完成迁移，再回到本 skill 生成：
> - 存在 `function_case/<X>/<X>功能测试用例脑图.md`（带需求名的单一脑图文件）。
> - 存在任意 `function_case/<X>/.case-index.json`（per-requirement 旧索引）。
> - 接口/UI 用例仍以需求名作为顶层目录（`api_case/<X>/`、`ui_cases/<X>/`，其中 `<X>` 是需求名而非一级模块）。
>
> 迁移完成（功能用例为 `function_case/<一级模块>/<二级子模块>.md`、接口为 `api_case/<一级模块>/<二级子模块>.md`、UI 代码在 `ui_cases/<一级模块>/...`、且存在项目根单一全局 `.case-index.json`）后再继续生成。

---

## §4. 环境准备

### 路径占位符约定

- `<skill_dir>` = 当前 `ui-playwright-test` skill 根目录，目录内应包含 `SKILL.md`、`lib/`、`templates/`。
- 在源码仓库内运行时，通常可用 `skills/ui-playwright-test` 替换 `<skill_dir>`；在安装后的工具环境中，必须替换为实际安装路径。
- 下方命令示例保留 `<skill_dir>` 是为了兼容源码包、npm 包和工具缓存目录三种运行位置。

**所有依赖统一装进项目级 venv**，绝不污染系统 Python。skill 第一次运行先调：

```
python <skill_dir>/lib/env_check.py --project-root <项目根> --auto-install
```

按下列顺序定位/创建 venv：

1. `--venv <path>` 显式指定；
2. `$UI_SKILL_VENV` 环境变量；
3. 项目根下的 `.venv` / `venv`（任一存在即用）；
4. 都没有则创建 `<项目根>/.uicase-venv`。

随后**用 venv 内的 python 安装**：

- `pytest playwright pytest-playwright allure-pytest`
- `playwright install chromium`

### 镜像与代理（公司网络环境）

```
python <skill_dir>/lib/env_check.py --auto-install --pip-index-url https://mirrors.aliyun.com/pypi/simple/
python <skill_dir>/lib/env_check.py --auto-install --browser-mirror https://npmmirror.com/mirrors/playwright
HTTPS_PROXY=http://proxy.example.com:8080 python <skill_dir>/lib/env_check.py --auto-install
```

### 浏览器装不上 → 用系统 Chrome 兜底

如果 `playwright install chromium` 因为代理 / CDN 拦截无法完成，**不阻断**后续步骤。`env_check.py` 会自动探测系统已装 Chrome / Chrome Canary / Chromium，返回字段 `system_chrome` / `channel_hint: "chrome"` / `runnable: true`。Explore 与 Regression 时把 channel 传进去即可：

```
python <skill_dir>/lib/regression.py --dir ui_cases/<一级模块> --browser-channel chrome
# 或在 <skill_dir>/lib/explorer.py 启动时通过 init/open 的 --channel chrome 透传
```

> Allure CLI（HTML 报告）不强制；缺失时 `allure-results/` 仍可由 CI 后处理。

---

## §5. 筛选规则：哪些功能用例适合 UI 自动化

**优先覆盖**：
- P0 核心主流程、端到端关键路径；
- 跨模块流转（例如下单 → 支付 → 出票）；
- 高风险回归（曾出现过线上故障的页面）；
- 权限拦截、状态机切换的 UI 表现。

**可跳过**：
- 纯后端校验（应该走 API 用例）；
- 纯样式/文案微调（人工巡检更便宜）；
- 强依赖第三方支付、短信验证码且无可控 mock 的场景（在 spec.md 里写 "不可自动化 + 原因"）。

---

## §6. 工作流总览（v3: Preflight → Explore → Solidify → Regression）

```
┌────────────┐   ┌──────────────────────┐   ┌──────────────────┐   ┌───────────────┐
│ Preflight  │ → │ Explore (LLM 驱动)   │ → │ Solidify (生成)  │ → │ Regression    │
│ 收集环境    │   │ 浏览器实跑 + 记录     │   │ 把命中选择器     │   │ 一次性 pytest │
│ + 前置数据  │   │ selectors.json       │   │ 渲染成 .py       │   │ 验证          │
│ + 知识预查  │   │ + 项目鉴权状态       │   │                  │   │               │
└────────────┘   └──────────────────────┘   └──────────────────┘   └───────────────┘
```

每个阶段失败都**显式阻断**：Preflight 缺信息就停下来要；Explore 走不通的用例标 `blocked`；Solidify 不会为 `blocked` 用例生成代码；Regression 失败不自动修补，把 trace 路径丢给用户人工排查。

---

## §7. 阶段 0 — Preflight（开工前对齐）

### 7.1 知识图谱预查（【硬门禁｜必须做】）

> 【硬门禁｜必须做】必须先扫描 `knowledge/`。在执行下方"环境校验"和"前置信息核查"之前，先把命中本任务的已知 UI 流程/字段限制/状态显隐规则/教训/风险作为"已知信息"自动填入核查表。

#### 扫描步骤

1. 从用户输入的页面 URL、操作场景、模块名中提取 **业务域 / 实体 / 流程 / 关键字段**
2. 在以下路径中匹配：
   - `knowledge/domains/` → 命中 domain
   - `knowledge/entities/` → 命中 entity（如订单、价格、用户）
   - `knowledge/processes/` → 命中流程（如下单、编辑、审批）
   - `knowledge/state-machines/` → 命中状态机（用于推导显隐 / 按钮可用性规则）
   - `knowledge/fields/` → 命中字段约束（长度、格式、范围 → 决定输入限制测试点）
   - `knowledge/rules/` → 命中适用规则（如金额上限、时间窗口）
   - `knowledge/lessons/` → 命中前端 / UI 教训（如防双击重复提交）
   - `knowledge/risks/` → 命中风险点（如大额操作必须二次确认）
3. 输出**已知信息汇总**：列出命中的节点 id + 关键字段值 + 状态（active/deprecated/conflict）

#### 使用规则

- **已 active 的字段约束**自动填入"字段输入限制"核查项（无需重复问用户）
- **已 active 的状态机**自动填入"状态显隐规则"核查项
- **lessons/risks** 必须**强制覆盖到本次 UI 用例**（如"防双击"教训命中 → 必须生成连续点击测试）
- 如果某节点 `status: conflict` → **必须先停止任务**，引导用户走 `knowledge-archive` skill 解决冲突
- 如果某节点 `status: deprecated` → 不使用，但提示用户旧规则的存在
- 知识库为空或无命中 → 静默跳过本节，按正常前置核查流程继续

#### 引用回写

每条生成的 Playwright 用例必须在 docstring / Allure 注解中**反向引用**命中的知识节点 id（例：`# Refs: knowledge/lessons/double-click-prevention.md`），便于后续 `knowledge-archive` skill 归档时追溯。

### 7.2 环境校验

正式进 Explore 前，**必须**在对话里向用户显式确认以下信息，缺一不可：

| 项目 | 说明 | 环境变量 |
| --- | --- | --- |
| PC Web 入口 URL | 例：`https://staging.pc.example.com` | `UI_BASE_URL_PC` |
| H5 / 移动 Web 入口 URL | 例：`https://staging.h5.example.com` | `UI_BASE_URL_H5` |
| 鉴权状态（如需要） | 项目私有 fixture、storage state 或手动准备后的浏览器状态 | 项目自行定义 |
| 测试租户 / 角色（可选） | 业务上下文 | `TEST_TENANT` / `TEST_ROLE` |

PC 与 H5 至少给出一个；都要测时两个都收。

### 自动校验

```
python <skill_dir>/lib/env_check.py --require-env
```

- 全部齐 → 退出 0，进入 Explore。
- 缺任一必填 → 非零退出，把缺哪个变量、`! export ...` 命令一字不差地告诉用户，等用户补齐。

### 7.3 前置信息核查（【硬门禁｜必须做】）

> **生成前必读**：在生成任何 UI 测试代码之前，必须按下表逐项核查输入信息是否齐全。**任何一项缺失或模糊，必须停止生成、列出"待确认问题清单"向用户书面确认，得到答复后再继续。** 严禁基于猜测、行业惯例或截图推断"自动补全"测试点（特别是字段限制、状态显隐、错误文案、跨视口行为）。

#### 核查清单

| 类别 | 必须明确的信息 | 缺失/模糊的判定标准 |
|------|---------------|-------------------|
| **目标环境** | 系统 URL、鉴权状态提供方式（如需要） | 仅给系统名称未给具体 URL；需要鉴权但未说明如何提供状态 |
| **测试场景** | 完整操作流程（含每一步的输入、点击、跳转） | 场景描述模糊如"测试某功能"未给具体步骤 |
| **元素定位** | 关键控件的 `data-testid` / 文案 / role | 仅口头描述"那个蓝色按钮"未给可定位特征 |
| **字段输入限制** | 数值/长度/格式/必填项的具体规则 | 输入框未明确字符数上限、日期范围 |
| **状态显隐规则** | 哪些元素在哪些条件下显示/隐藏（权限、状态、配置） | "管理员可见"未明确哪些角色不可见、是隐藏还是禁用 |
| **错误文案** | 校验失败、网络错误、权限不足时的具体提示文案 | 仅写"提示错误"未给文案 |
| **网络请求契约** | 关键操作触发的接口（URL、Method、参数） | 不知道该操作具体调哪个接口 |
| **跳转规则** | 操作成功/失败后的页面跳转目标 | 未明确"提交后回列表"还是"留在当前页" |
| **响应式断点** | 是否需要测多视口、断点尺寸 | 仅一句"做一下手机适配"未给断点 |
| **浏览器范围** | 测哪些浏览器（Chromium / Firefox / WebKit） | 默认仅 Chromium？需用户确认 |
| **数据准备** | 测试需要的种子数据（订单、用户、配置）从哪来 | 未说明依赖哪些前置数据 |
| **断言粒度** | 重点验证 UI 还是 UI+网络+DB 三方对账 | 不知道是否需要校验后端持久化 |

#### 待确认问题清单输出格式

发现缺失/模糊信息时，**先输出**以下结构，等用户回复后再生成：

```markdown
## 待用户确认（UI 测试生成已暂停）

为保证测试用例完整性，以下信息请补充：

### 测试场景
- [ ] "更新目标字段"——
  - 是绝对值变更还是相对当前值变更？
  - 应用范围：仅当前选中记录，还是全部匹配记录？
  - 涉及的租户/角色/测试数据列表？

### 字段限制
- [ ] 数值输入框：
  - 最小值 / 最大值？
  - 小数位数（2 位还是 4 位）？
  - 是否允许负数？

### 状态显隐
- [ ] "保存"按钮：
  - 哪些角色不可见？
  - 是隐藏还是 disabled？
  - 何种状态下不可点击（如未选房型时）？

### 错误文案
- [ ] 数值越界、保存失败、网络错误时的具体提示文案？

### 接口契约
- [ ] 关键操作调用的接口 URL、Method、参数结构？是否需要在测试中验证请求内容？

### 断言粒度
- [ ] 仅验证 UI 显示 vs 同时验证 `[网络]` 请求 vs 同时验证后端 DB？

请补充后回复，我会基于明确的契约生成可运行的测试代码。
```

> **触发条件**：发现 >= 1 项缺失立即输出清单并停止生成；不要"先生成已知部分"。

---

## §8. 阶段 1 — Explore（Agent 驱动浏览器跑通）

由 `<skill_dir>/lib/explorer.py` 提供的子命令组成；每条命令都是一次独立的 venv Python 子进程，状态通过 `_explore/storage_state.json` / `_explore/plan.json` / `_explore/selectors.json` 持久化。

### 8.1 子命令一览

```
python <skill_dir>/lib/explorer.py --dir _explore init    --cases cases.json [--url ...] [--channel chrome] [--device "iPhone 13"] [--headless]
python <skill_dir>/lib/explorer.py --dir _explore open    [--url ...] [--channel chrome] [--device ...] [--headless]
python <skill_dir>/lib/explorer.py --dir _explore step    --case <id> --idx <n> --action <click|fill|press|expect_visible|expect_text|expect_url|wait_timeout|goto> \
                                                          [--strategy role|label|placeholder|text|test_id|css] [--role ...] [--name ...] [--label ...] \
                                                          [--placeholder ...] [--text ...] [--test-id ...] [--css ...] [--value ...] [--url ...] [--args '<extra json>']
python <skill_dir>/lib/explorer.py --dir _explore mark    --case <id> --status passed|blocked|skipped [--reason ...]
python <skill_dir>/lib/explorer.py --dir _explore status
python <skill_dir>/lib/explorer.py --dir _explore close
```

每条命令打印**单行 JSON**，含 `ok` / 错误信息 / 截图路径 / hint 等字段。

### 8.2 探索循环（每条 case）

1. **解析输入** — `case_parser.py` 把脑图解析为结构化数组，按 P0 → P1 排序导出 `_explore/cases.json`，再 `explorer.py init` 写 `plan.json`。
2. **打开浏览器** — `explorer.py open` 启动 Playwright，导航到 PC 或 H5 入口。若目标页面需要鉴权，先确认项目已通过私有 fixture、手动浏览器状态或 storage state 提供状态。
3. **逐步骤执行** — 对脑图里"步骤描述"中的每一行：
   - Agent 把自然语言翻译成一条 `step` 调用（动作 + 定位策略 + 参数）；
   - 命中 → 截图 + 把 `(action, strategy, args)` 追加到 `selectors.json` 与 `trace.jsonl`；
   - 失败 → **同一步**按 `role → label/placeholder → text` 顺序换策略，最多重试 3 次。
4. **预期校验** — 每步执行后用 `expect_visible` / `expect_text` / `expect_url` 验证脑图里同编号的预期结果。
5. **3 次仍失败** → 调 `mark --status blocked --reason "..."`，跳到下一条 case；不要继续往下走。
6. **遇到验证码 / 扫码 / 支付 / 项目私有鉴权** → **暂停**，在对话里输出："请手动完成 X 后回复继续"。用户回复后，Agent 调 `step --action wait_timeout` 拉一拍再续探索。
7. **case 全部步骤通过** → `mark --status passed`。
8. **全部 case 走完** → `explorer.py close`，进入 Solidify。

### 8.3 Playwright MCP 探索模式

除 `explorer.py` 子命令方式外，也可以使用 Playwright MCP 工具（`browser_navigate`, `browser_click`, `browser_snapshot`, `browser_evaluate` 等）手动走通整个测试流程：

1. **准备状态**：导航到系统；如需要鉴权，由用户或项目私有 fixture 提供状态
2. **业务流程**：逐步执行用户描述的每个操作
3. **关键节点**：在每个关键步骤后用 `browser_snapshot` 记录页面结构

探索时重点记录：
- 页面 URL 变化模式（SPA hash 路由 vs 全页跳转）
- 表单交互方式（直接 fill vs 需要 type 逐字符输入）
- 弹窗/对话框处理方式
- Vue/React 组件实例访问方式（`__vue__` 等）

### 8.4 状态机

```
pending  --(全部步骤通过)-->  passed
pending  --(单步骤 3 次失败)-->  blocked
pending  --(用户决定不做)-->     skipped
```

只有 `passed` 的 case 会被 Solidify 阶段渲染成 .py。

---

## §9. 阶段 2 — Solidify（生成可执行脚本）

```
python <skill_dir>/lib/codegen.py --explore ui_cases/<一级模块>/_explore --module <一级模块> --out ui_cases/<一级模块>
```

- 读取 `_explore/plan.json` + `_explore/selectors.json`。
- 只对 `status == passed` 的 case 渲染：
  - `pages/<模块>_page.py`：每个二级模块一个 Page 类（保有 URL + open helper，业务动作内联在 cases 里，需要复用时再抽方法）；
  - `cases/test_<模块>.py`：每条用例一个 test 函数，步骤包 `@allure.step("【N】<原始描述>")`，里面是探索时**真实命中的 Playwright 调用**（`page.get_by_role(...).click()` / `expect(...).to_be_visible()` 等）；
  - `conftest.py` / `pytest.ini` / `pages/base_page.py` / `fixtures/data.json` / `README.md` 直接复制模板。
- **不再生成 `raise NotImplementedError` 骨架** — 探索通过的步骤就是终态代码。
- `blocked` / `skipped` 用例不写代码，但在 `testspec/changes/<change>/specs/ui_case/spec.md` 写 "待调试 + 阻塞原因" 或 "已跳过 + 原因"。

### 9.1 目录结构规范

codegen 按**二级模块**（脑图 `####` 节点）拆分 Page Object 和测试用例文件，统一放入 `pages/` + `cases/` 子目录：

```
ui_cases/<一级模块>/
├── conftest.py                # pytest fixture 配置（一级模块根目录）
├── pytest.ini                 # pytest 配置
├── requirements.txt           # Python 依赖清单
├── pages/                     # Page Object 目录（按二级子模块拆文件）
│   ├── __init__.py
│   ├── base_page.py           # 基类（goto 等通用方法）
│   └── <二级子模块>_page.py         # 每个二级子模块一个 Page 类（URL + open）
├── cases/                     # 测试用例目录（按二级子模块拆文件）
│   ├── __init__.py
│   └── test_<模块>.py         # 每个二级模块一个 Test 类，内含 N 条 test 方法
├── fixtures/
│   └── data.json              # 环境地址/数据占位（真实值走环境变量）
├── _explore/                  # 探索阶段产物（保留以便复盘 / 重跑）
│   ├── plan.json
│   ├── selectors.json
│   ├── trace.jsonl
│   ├── screenshots/
│   └── storage_state.json
├── allure-results/            # pytest 运行后产生
├── traces/                    # 回归失败时存放
└── README.md                  # 项目说明
```

> **规范要点**：
> - `pages/` 与 `cases/` 按**二级模块**拆文件，不做过度嵌套；同一二级模块下的多条用例合并到同一个 `test_<模块>.py`
> - `conftest.py`、`pytest.ini`、`requirements.txt` 等公共模块放在 `ui_cases/<一级模块>/` 根目录，所有测试脚本均可引用
> - Allure epic/feature/story 标签与模块拆分保持一致：feature = 一级模块，story = 二级子模块
> - 多 agent 拆分仍按一级模块切子 agent；子 agent 直接写本模块根目录下的 `pages/` + `cases/`，不再创建需求层或业务域子目录

### 9.2 核心模板文件

codegen 从 skill 的 `templates/` 和 `assets/` 目录复制/渲染以下文件到 `ui_cases/<一级模块>/`：

| 源文件 | 目标文件 | 说明 |
|----------|----------|------|
| `templates/conftest.py.tpl` | `ui_cases/<一级模块>/conftest.py` | pytest fixture，含 device emulation；项目私有鉴权由用户自行扩展 |
| `templates/pytest.ini.tpl` | `ui_cases/<一级模块>/pytest.ini` | pytest 配置 |
| `templates/README.md.tpl` | `ui_cases/<一级模块>/README.md` | 项目说明（替换一级模块占位） |
| `templates/pages/__init__.py.tpl` | `ui_cases/<一级模块>/pages/__init__.py` | Page Object 包初始化 |
| `templates/pages/base_page.py.tpl` | `ui_cases/<一级模块>/pages/base_page.py` | Page 基类 |
| `templates/cases/__init__.py.tpl` | `ui_cases/<一级模块>/cases/__init__.py` | 测试用例包初始化 |
| `assets/requirements.txt` | `ui_cases/<一级模块>/requirements.txt` | Python 依赖清单 |
| _(生成)_ | `ui_cases/<一级模块>/pages/<二级子模块>_page.py` | 按二级子模块渲染 Page 类 |
| _(生成)_ | `ui_cases/<一级模块>/cases/test_<二级子模块>.py` | 按二级子模块渲染 Test 类 |
| _(生成)_ | `ui_cases/<一级模块>/fixtures/data.json` | 环境地址/数据占位（真实值走环境变量） |

### 9.3 测试用例编写规范

每个测试用例文件遵循以下结构（**必须包含 `@allure.tag` 双标签 + docstring 归属注释**）：

```python
@allure.epic("系统名称")
@allure.feature("功能模块")
@allure.story("业务场景")
@allure.title("UC-789ABC 用例标题")
@allure.tag("FC-A1B2C3", "UC-789ABC")           # 双标签：FC + UC
@allure.severity(allure.severity_level.CRITICAL)
def test_approve_pass(page: Page) -> None:
    """
    CaseID: UC-789ABC
    FunctionCaseID: FC-A1B2C3
    Refs: function_case/<一级模块>/<二级子模块>.md#FC-A1B2C3
    """
    # 每个步骤用 @allure.step 封装
    step_1(page)
    step_2(page)
    ...
```

> `@allure.tag` 与 docstring 的 `CaseID/FunctionCaseID` 为**强制要求**，缺一不可。生成前必须先校验 FC 存在；找不到时停止生成。

> 如用例需要鉴权状态，请在项目私有 `conftest.py` 中提供 fixture，或在 `browser_context_args` 中注入 storage state；本 skill 不内置鉴权实现。

返回：`written` 文件清单 + `nodeids`（pytest nodeid + case 元数据，用于回写脑图与 spec.md）+ `passed_count` / `skipped` / `blocked`。

---

## §10. 阶段 3 — Regression（一次性回归）

```
python <skill_dir>/lib/regression.py --dir ui_cases/<一级模块> \
    --target cases/test_<二级子模块>.py \
    [--browser-channel chrome] [--device "iPhone 13"] [--marker p0]
```

- **只跑本轮生成的 .py**（codegen 返回的文件清单逐个传给 `--target`），不动其他一级模块或未在本轮生成的文件。
- 命令固定附加：`--alluredir=allure-results --tracing=retain-on-failure --screenshot=only-on-failure --video=retain-on-failure`。
- **失败处理**：
  - **不自动重试，不调 LLM 修补**。
  - 把每个失败用例的 nodeid + trace.zip 路径 + 屏幕截图打到 stdout，请用户人工排查。
  - 在 spec.md 把对应映射改成 "回归失败 + trace 路径"。
- **全部通过** → 写 spec.md 映射表 + 回写脑图（见 §3）。

### 环境要求

- Python 3.12+
- Playwright 版本必须与本地 chromium 匹配（如 playwright 1.55.0 → chromium-1208）
- 安装：`pip install -r requirements.txt && playwright install chromium`

### 执行命令

```bash
# 运行测试（有头模式，用户可观察浏览器操作）
python -m pytest test_xxx.py --alluredir=./allure-results --headed -v
```

如需生成或打开 Allure HTML 报告，读取 `api-report` skill，并按其统一的 `allure-results/`、`allure-report/`、`--clean`、端口与平台命令约定执行。`ui-playwright-test` 只负责生成 pytest UI 用例和 `allure-results/`，不维护 `allure generate/open` 命令。

> **注意**：不能直接 `python test_xxx.py`，必须用 `python -m pytest`。

---

## §11. Page Object Model 规范（生成结果对照）

### 11.1 `pages/base_page.py`

```python
from playwright.sync_api import Page, Locator, expect

class BasePage:
    def __init__(self, page: Page):
        self.page = page

    def goto(self, url: str):
        self.page.goto(url, wait_until="domcontentloaded")
```

### 11.2 `pages/<二级子模块>_page.py`（v3 简版）

每个二级模块一个 Page 类，构造接收 `Page`。**业务动作内联在 cases 中**；只有真正跨用例复用时才抽方法。

```python
class ListPage(BasePage):
    URL = "/items"

    def open(self):
        self.goto(self.URL)
```

### 11.3 `cases/test_<二级子模块>.py`（v3，真实选择器）

```python
import allure, pytest
from playwright.sync_api import Page, expect
from pages.list_page import ListPage

@allure.feature("示例功能")
@allure.story("列表筛选")
class TestListFilter:

    @allure.title("UC-789ABC 验证按关键字筛选列表")
    @allure.tag("FC-A1B2C3", "UC-789ABC")
    @allure.severity(allure.severity_level.CRITICAL)
    @pytest.mark.p0
    def test_验证按关键字筛选列表(self, page: Page, env):
        page_obj = ListPage(page)
        with allure.step('打开页面'):
            page_obj.open()
        with allure.step("【1】输入关键字"):
            page.get_by_label("关键字").fill("示例")
        with allure.step("【2】点击查询"):
            page.get_by_role("button", name="查询").click()
        with allure.step("【3】校验筛选结果"):
            expect(page.get_by_text("示例")).to_be_visible()
```

---

## §12. 定位策略优先级（探索阶段强约束）

| 优先级 | API | 适用场景 |
| --- | --- | --- |
| 1 | `page.get_by_role(role, name=...)` | 按钮、链接、复选框、单选框、表头 |
| 2 | `page.get_by_label(...)` / `page.get_by_placeholder(...)` | 表单输入框 |
| 3 | `page.get_by_text(...)` | 静态文案、提示信息 |
| 4 | `page.get_by_test_id(...)` | 项目带 `data-testid` 时优先用 |
| 5 | `page.locator(css_or_xpath)` | 兜底，必须在注释中说明为什么前 4 种不可用 |

详细对照见 `docs/playwright_locator_cheatsheet.md`。Explore 时**严格按优先级**逐个尝试；不要直接跳到 CSS。

---

## §13. 断言规范

- 使用 `from playwright.sync_api import expect`，自动重试直到超时（默认 5s）。
- 业务断言用 `expect(...).to_have_text(...)` / `to_be_visible()` / `to_have_count(n)` / `to_have_url(...)`。
- 涉及精确数据对比（金额、状态字段值）时用 `assert` 配合 `inner_text()`。
- 不要用 `time.sleep`；需要等异步加载用 `page.wait_for_response(...)` 或 `expect(...).to_be_visible(timeout=...)`。
- 关键操作应覆盖 `[DOM]` + `[网络]` 双断言（如有验证粒度要求，再补 `[DB]` / `[Storage]`）。
- 反向用例应同时校验 `[DOM]` 错误文案 + `[网络]` 请求未发出/被拒。

---

## §14. 移动 Web 执行接线

本节只定义移动 Web 的执行接线，不定义移动端测试策略。移动端触屏、横竖屏、软键盘、DPR、浏览器矩阵和视觉断言策略以 `ui-compatibility-test` skill 为唯一事实源；命中这些场景时必须读取该专项 skill。

`conftest.py` 暴露 `--device` 选项与 `browser_context_args` fixture：

```python
def pytest_addoption(parser):
    parser.addoption("--device", default=None, help="Playwright device descriptor")

@pytest.fixture(scope="session")
def browser_context_args(playwright, browser_context_args, request, env):
    device = request.config.getoption("--device")
    args = dict(browser_context_args)
    if device:
        args.update(playwright.devices[device])
    return args
```

用例侧：

```python
@pytest.mark.mobile
def test_mobile_only(page): ...
```

CI 命令：`pytest -m mobile --device "iPhone 13"`。

Explore 端：`explorer.py init/open` 加 `--device "iPhone 13"`。

---


## §15. 用例 ID 与关联管理（【硬门禁｜必须做】）

> **目的**：UI 用例必须显式归属于一个功能用例（1 FC : N UC），形成 FC ↔ UC 双向追溯。本节是 `gen-req-test-cases` / `api-test-case-generator` / `ui-playwright-test` 三方共用契约。

### 15.1 ID 规则

- UI 用例 ID：`UC- + sha1(module_slug + "/" + test函数名).hexdigest()[:6].upper()`，如 `UC-789ABC`。其中 `module_slug` 为二级模块的 slug 化名称（如"调价"→ `tiao_jia`），与 `cases/test_<module_slug>.py` 文件名一致。
- 同 hash 冲突时尾部追加 `-2`/`-3`。
- 重命名测试函数或模块重命名时**保留原 ID**（仅更新元数据），避免反向引用失效。

### 15.2 关联基数与归属

- 每条 UC **必须**有 `FunctionCaseID` 指向恰好 1 个已存在的 FC。
- 1 个 FC 可挂 N 条 UC（不同浏览器/不同视口/不同子流程可拆多条）。
- **找不到对应 FC**：停止生成，提示用户先跑 `gen-req-test-cases` skill 补全功能用例。

### 15.3 索引文件（必须同步维护）

项目根目录单一全局 `.case-index.json`：

```json
{
  "FC-A1B2C3": { "api_cases": ["..."], "ui_cases": ["UC-789ABC"] },
  "UC-789ABC": {
    "function_case": "FC-A1B2C3",
    "file": "ui_cases/<一级模块>/cases/test_<二级子模块>.py::test_approve_pass"
  }
}
```

- 生成 UC 时：写 UC 节点的 `function_case` + 把自己的 ID 追加到所属 FC 的 `ui_cases` 数组。
- 索引若与代码不一致，以 Python 代码为权威，索引可重建。

### 15.4 生成阶段（UI 用例视角）

1. **校验 FC 存在**：用户提供或自动从功能用例脑图匹配 FC ID；找不到 → 停止生成。
2. **算 UC ID** → 写入 Python 文件 docstring `CaseID/FunctionCaseID/Refs:` 三行。
3. **打 Allure 双标签**：`@allure.tag("FC-A1B2C3", "UC-789ABC")`，方便从报告反查归属。
4. **更新索引**：写 UC 节点 + 追加到 FC 的 `ui_cases`。
5. **回写功能用例脑图**：在对应 FC 节点的 `关联UI用例` 字段追加 `UC-XXXXXX（test_xxx）` + 把 `UI自动化` 改为"已生成"。

### 15.5 修改阶段

- **测试函数重命名**：保留原 UC ID，仅更新索引的 `file` 字段。
- **改归属 FC**：从旧 FC 的 `ui_cases` 移除，追加到新 FC 的 `ui_cases`；更新 docstring 的 `FunctionCaseID` + Allure tag；同步修改脑图。
- 修改完成后必须重新校验：脑图的 `关联UI用例` 与索引的 `ui_cases` 与代码中所有 `UC-` Allure tag 三方一致。

### 15.6 删除阶段

删 UC 时：
1. 读 `.case-index.json` 拿到 `function_case`（所属 FC）。
2. 从该 FC 的 `ui_cases` 数组中移除当前 UC ID。
3. 删除 Python 测试函数（若整文件仅此一条用例，连同空目录一并清理）。
4. 同步修改功能用例脑图，从对应 FC 的 `关联UI用例` 字段移除该 UC ID；若该 FC 已无任何 UC，把 `UI自动化` 改回"待生成"。
5. 删除索引中的 UC 节点。

### 15.7 执行阶段

- 所有 pytest UI 用例必须打 `@allure.tag("FC-...", "UC-...")` 双标签。
- Allure 报告须能按 FC 维度聚合 UI 覆盖率：每个 FC 是否至少被 1 条 UC 覆盖、各 UC 的执行结果。
- 失败的 UC 必须在报告 title 显示 UC ID + FC ID，方便测试人员定位功能用例。

---

## §16. 多 Agent 拆分策略（【硬门禁｜必须做】）

> **目的**：UI 用例上下文极重（页面结构、定位器、交互序列、断言），单一 agent 承载多个一级模块用例时极易污染。**主 agent 必须先做拆分评估，按一级模块切分子 agent。**

### 拆分触发条件

主 agent 接到生成任务后扫描 analysis.md / test_plan.md / 已有功能用例脑图，统计：

- **UI 用例总数 > 10** → 必须拆分
- **一级模块数 >= 2** → 必须拆分
- 满足以上任一即按一级模块切分子 agent

### 单子 agent 用例数上限

- **每个子 agent 生成的 UI 用例 <= 10 条**
- 超过 10 条时按二级子模块或业务流程二次拆分

### 主 agent 职责（拆分前）

1. 读取 analysis.md（含专项识别表）/ 功能用例脑图（确定 FC 归属）/ 已有项目根目录单一全局 `.case-index.json`
2. 输出**拆分计划**给用户：

   ```text
   UI 用例生成拆分计划
   - 一级模块 <模块A>（列表筛选）：6 条 → 子 agent #1
   - 一级模块 <模块B>（审批）：12 条 → 拆 2 个子 agent（#2 通过流程、#3 驳回流程）
   - 一级模块 <模块C>（订单）：5 条 → 子 agent #4
   主 agent 收尾：合并 .case-index.json + 跨模块 UC ID 唯一性校验 + 回写脑图 + 按 api-report skill 生成/打开 Allure 报告
   ```

3. 用户确认后 spawn 子 agent

### 子 agent 输入契约

每个子 agent 接收：

- 自己负责的**一级模块 + 该模块下的二级子模块/UI 测试场景列表**
- analysis.md 中**专项测试覆盖识别表（UI 侧）**对应行（命中的专项 skill 清单）
- 该模块下涉及的功能用例 FC ID 映射表
- 已有 `.case-index.json` 快照（只读）
- 必读的辅助 skill 路由清单（边界/并发/异常/权限/兼容/通用六选 N）

### 子 agent 输出契约

```json
{
  "module": "<一级模块>",
  "uc_ids": ["UC-789ABC", "UC-789ABD"],
  "files": ["ui_cases/<一级模块>/pages/<二级子模块>_page.py", "ui_cases/<一级模块>/cases/test_<二级子模块>.py"],
  "fc_links": {
    "FC-A1B2C3": ["UC-789ABC"]
  },
  "skills_used": ["ui-boundary-validation", "ui-concurrency-test"]
}
```

### 主 agent 职责（合并阶段）

1. **`.case-index.json` 唯一收敛**：所有子 agent 不直接写索引；主 agent 合并写入
2. **跨模块 UC ID 唯一性校验**：sha1 冲突时追加 `-2`/`-3`
3. **回写功能用例脑图**：把所有新 UC ID 追加到对应 FC 的 `关联UI用例` 字段，并把 `UI自动化` 字段改为"已生成"
4. **公共模块校验**：`ui_cases/<一级模块>/conftest.py` 由主 agent 维护，子 agent 仅引用不修改
5. **运行验证 + Allure 汇总**：主 agent 串跑全部 UI 用例；如需 HTML 报告，读取 `api-report` skill 并按其统一命令生成/打开

### 上下文隔离规范

- 子 agent **只读**自己负责一级模块的页面 URL / 元素结构 / 已有用例
- 子 agent **只写** `ui_cases/<一级模块>/pages/` 与 `ui_cases/<一级模块>/cases/` 下属于本轮二级子模块的 Python 文件
- 跨模块的 conftest / 索引由主 agent 收敛
- 客户端不支持 spawn 时，**降级为单 agent 顺序分批**：每批 <= 10 用例，跑完一批写一次索引

---

## §17. 专项标签预查（【硬门禁｜必须做】）

> **目的**：分析阶段应已在 analysis.md 的"专项测试覆盖识别 → UI 侧"表中为每个页面/组件打上专项标签。本节负责在生成阶段验证表存在且完整。

### 检查步骤

1. 读取 `testspec/changes/<change>/analysis.md`
2. 定位"专项测试覆盖识别 → UI 侧"表
3. 对每个本次待生成 UI 用例的页面/组件核对：
   - 是否在表中
   - 命中的专项列是否合理（如表单页必须勾选"边界"，提交按钮必须勾选"并发触发"等）

### 缺失/不完整的处理

发现以下任一情况，**立即停止生成**并提示：

- analysis.md 中无"专项测试覆盖识别 → UI 侧"表
- 本次涉及的页面/组件未列入
- 列入了但所有专项列均为空

提示模板：

```text
UI 专项标签预查未通过（生成已暂停）

以下页面在 analysis.md 的"专项测试覆盖识别 → UI 侧"表中未识别专项标签：
- 工资单审批页

请先回到 /tpsx:explore 或 /tpsx:propose 阶段补全识别表后再回来生成 UI 用例。
（识别表用于驱动 `ui-boundary-validation` skill、`ui-concurrency-test` skill、`ui-exception-handling` skill、`ui-permission-validation` skill、`ui-compatibility-test` skill 自动路由）
```

> 旧 change 无此表时，用户可手动确认"跳过本检查"，但需在生成报告中明确标注。

---

## §18. 按需调用辅助 Skill（【硬门禁｜必须做】）

> **强制要求**：在生成 UI 测试用例**之前**，必须按下表识别并**完整阅读**对应辅助 Skill 的全文，再基于该 Skill 的"适用场景 / 测试方法 / 验证点 / 注意事项"四段式策略生成具体用例。**未读策略 Skill 直接生成用例 = 生成不合格。**

### 触发条件 → Skill 路由表（UI 专项五件套 + 通用总册）

| 场景特征（触发条件） | 必读的辅助 Skill | 触发判定示例 |
|--------------------|----------------|-------------|
| 任何 UI 测试任务（基础验证总册） | `ui-validation-strategy` skill 通用约定 + 核心章节（一/二/四/五/六/八/九/十） | 必读通用 DOM/文本/交互/路由/网络成功路径/控制台/a11y/性能；输入、异常、兼容进入专项 skill |
| 页面含**表单输入字段**（数值/长度/时间/枚举/必填/默认值/格式） | `ui-boundary-validation` skill 全文 | 输入框边界、字符计数、必填校验、emoji/零宽、闰年 |
| 页面含**提交/审批/下单类按钮**或**异步加载** | `ui-concurrency-test` skill 全文 | 防双击防重、按钮 loading 锁定、Promise 竞态、防抖节流 |
| 页面**调用后端接口**且需验证错误分支 / 网络异常 | `ui-exception-handling` skill 全文 | 4xx/5xx、断网、慢网络、JS 报错、空状态、降级 |
| 页面**多角色 / 多租户 / 权限受控** | `ui-permission-validation` skill 全文 | RBAC、URL 直跳防护、跨租户隔离 |
| 页面要求**响应式 / 多视口 / 跨浏览器** | `ui-compatibility-test` skill 全文 | 移动端、平板、桌面、Chromium/Firefox/Webkit、DPR、字体 |
| 页面**调用后端接口**且需联动接口用例 | `api-test-case-generator` skill | 提交、保存、查询等触发 API 的操作 |
| 操作**触发后端状态变更**需前端配合防重复 | `api-idempotency` skill 状态幂等 | 防止双击重复提交、并发审批 |
| 后端接口**契约变更**导致前端需兼容老/新响应 | `api-compatibility` skill | 字段类型变更、枚举新增 |
| 需要**通用元素验证 / 文本断言 / URL 路由 / 可访问性 / 性能** | `ui-validation-strategy` skill 对应章节（一/二/五/九/十） | 见 ui-validation-strategy 各节 |

### 调用规则

1. **多 Skill 叠加**：UI 任务通常同时命中多个触发条件，必须**全部阅读**，不要因"已读过"跳过
2. **不确定时必读**：默认读取而非默认跳过
3. **通用总册不替代专项**：`ui-validation-strategy` 中的输入边界、异常处理、响应式兼容只保留路由指针；命中后必须读取对应专项 skill
4. **生成时引用回 Skill**：每条用例的注释或 `@allure.story` 标注对应的 Skill 章节（如 `# 验证点参考: ui-boundary-validation-文本长度上限`），便于追溯
5. **Skill 与 PRD 冲突**：以 PRD/用户确认为准；PRD 不明确时进入【前置信息核查】流程

---

## §19. 用户语意 → Playwright 代码对照表

| 用户描述 | 生成代码 |
| --- | --- |
| 打开目标页 | `page.goto("/target")` |
| 点击「提交」按钮 | `page.get_by_role("button", name="提交").click()` |
| 在「用户名」输入 xxx | `page.get_by_label("用户名").fill("xxx")` |
| 在「密码」输入 xxx | `page.get_by_label("密码").fill("xxx")` |
| 在搜索框输入并回车 | `box.fill("xxx"); box.press("Enter")` |
| 检查页面出现「欢迎」 | `expect(page.get_by_text("欢迎")).to_be_visible()` |
| 检查 URL 是 /home | `expect(page).to_have_url(re.compile("/home$"))` |
| 等待 3 秒（不推荐） | `page.wait_for_timeout(3000)` |
| 等待接口返回 | `with page.expect_response("**/api/x") as r: ...` |
| 上滑/下滑 | `page.mouse.wheel(0, 600)` |
| 滚动到元素可见 | `locator.scroll_into_view_if_needed()` |
| 选择日期 2025-11-03 | `page.get_by_label("日期").fill("2025-11-03")` |
| 提取并验证文本 | `text = locator.inner_text(); assert "..." in text` |
| 处理弹窗 | `page.on("dialog", lambda d: d.accept())` |
| 上传文件 | `page.get_by_label("上传").set_input_files(path)` |
| 切换 iframe | `page.frame_locator("iframe[name=x]").get_by_role(...)` |

---

## §20. 质量要求

- **不伪造脚本路径** —— 没生成的不要写进映射表；用 "待调试 + 阻塞原因"。
- **不改原功能用例语义** —— 回写脑图只追加/替换 `UI自动化` 那一行。
- **一个功能用例可对应多条 UI 测试** —— 在映射表中逐条列出 `pytest nodeid`。
- **优先级覆盖** —— P0 必覆盖；P1 选择性覆盖；P2 默认跳过，除非用户指定。
- **截图/trace 必须能复盘** —— 失败用例必须保留 trace（`--tracing=retain-on-failure`）。
- **凭据零落盘** —— 真实凭据只走项目私有配置；`fixtures/data.json` 永远是占位。示例凭据只能使用 `xxx/xxx`。
- **定位器禁止脆弱链** —— 禁止使用 `#app > div > div:nth-child(3)` 这类强依赖 DOM 结构的选择器。
- **异步禁用 sleep** —— 所有等待必须用 `expect()` 自动重试或显式的 `wait_for_*`。
- **测试用例独立可执行** —— 不依赖前一个用例的状态（必要时用 fixture 准备/清理数据）。
- **FC ↔ UC 双向追溯必须完整** —— Python 代码 / `.case-index.json` / 功能用例脑图三方关联信息必须一致。

---

## §21. 常见错误与对策

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| Explore 时单步 3 次都不中 | 选择器策略覆盖不到 / 元素被遮挡 | `mark --status blocked`，把当前截图路径写进 reason，让用户决定怎么改脑图 |
| `Locator.click: Timeout` | 选择器没命中或元素被遮挡 | 看 `_explore/screenshots/` 最新截图，按 role → label → text 降级 |
| `expect.to_be_visible: Timeout` | 异步加载未完成 | 加 `page.wait_for_response("**/api/...")` 或拉长 `expect(..., timeout=10000)` |
| 鉴权状态失效后仍停留在原页 | URL 误判或状态未刷新 | 检查目标路由匹配、等待状态刷新事件 |
| `wait_for_url` 超时 | SPA hash 路由不触发导航事件 | 改用轮询 `page.url` |
| `evaluate` 执行上下文销毁 | 页面正在导航 | try/except 包裹 |
| 切换租户弹窗不出现 | Vue 组件未找到 | 备选方案：直接 click 按钮 |
| 移动 Web 与桌面表现不一致 | viewport / hover 行为差 | 拆分用例 `@pytest.mark.mobile`，用 `--device` 跑 |
| headless 通过、headed 失败 | 动画/字体差异、弹窗位置 | 在 `conftest.py` 强制 `viewport`、关动画 `reduce_motion="reduce"` |
| `ModuleNotFoundError: pages` | 没把生成目录加入 sys.path | `pytest.ini` 里 `pythonpath = .` |
| `net::ERR_CERT_AUTHORITY_INVALID` | 测试环境自签证书 | `browser_context_args` 加 `ignore_https_errors=True`（模板已加） |
| chromium 版本不匹配 | playwright 与 chromium 版本不一致 | 降级/升级 playwright 到匹配版本 |
| 提交后不跳转 dashboard | 服务端返回业务错误 | 检查 `.el-message` 提示内容 |
| Regression 失败但 Explore 当时通过 | 环境数据漂移或并发用户操作 | 不自动修补；让用户先手动复现，再决定改脑图还是改数据 |

---

## §22. 与用户协作的默认姿态

- **Preflight 不齐就停下** —— PC/H5 URL 或必要测试数据缺失，立刻列出待补信息，不要假设默认值。
- **Explore 前先复述意图** —— 列出 "我打算先跑 N 条 P0 用例，主要 URL 是 X，鉴权状态由项目私有 fixture 提供" 让用户确认。
- **Explore 中遇到验证码/扫码/支付/项目私有鉴权，立即暂停** —— 不要尝试硬走过去；输出明确的"请手动完成 X 后回复继续"。
- **失败优先看截图** —— `_explore/screenshots/case<id>_step<n>_fail.png` 是最近一次失败的现场，先 Read 再决定换什么策略。
- **Solidify 前必须 Explore 全部走完** —— 还有 `pending` 的 case 不许进 Solidify。
- **Regression 失败不自动修补** —— 把 nodeid + trace 路径还给用户人工排查。
- **敏感信息保护** —— 凭据、cookie、token、storage state 不留在 git/对话日志/`fixtures/data.json`。
- **信息不全不得生成** —— 前置信息核查清单任一项缺失，必须先向用户确认，禁止凭"截图推断"或"行业惯例"自动补全。

---

## §23. 自检清单

**生成前必查**：
- [ ] 是否完成"前置信息核查清单"？任一项缺失是否已输出"待确认问题清单"并得到用户答复？
- [ ] 是否完成"知识图谱预查"？命中的 lessons/risks 是否已强制覆盖到本次 UI 用例？
- [ ] 是否完成"专项标签预查"？analysis.md 中"专项测试覆盖识别 → UI 侧"表是否完整？
- [ ] 是否按"触发条件 → Skill 路由表"识别并**完整阅读**了所有命中的辅助 Skill（特别是 `ui-validation-strategy` skill）？
- [ ] 是否用 Playwright MCP 或 explorer.py 实际探索过页面，确认了关键元素的可定位特征？
- [ ] **每个待生成 UI 用例都能找到对应的 FC ID**？找不到时是否已停止生成？
- [ ] 是否按拆分触发条件评估并执行了多 agent 拆分？

**生成后必查**：
- [ ] 每个测试方法都有 `@allure.tag("FC-XXXXXX", "UC-XXXXXX")` **双标签**？
- [ ] 每个测试方法的 docstring 第一段含 `CaseID/FunctionCaseID/Refs:` 三行？
- [ ] 每个测试用例是否标注了所参考的 Skill 章节（注释或 `@allure.story`）？
- [ ] 定位器是否优先使用 `get_by_role` / `get_by_label` / `get_by_test_id`，避免脆弱的 CSS / XPath？
- [ ] 是否所有异步断言都用 `expect()` auto-retry 而非 `sleep`？
- [ ] 反向用例是否同时校验 `[DOM]` 错误文案 + `[网络]` 请求未发出/被拒？
- [ ] 关键操作是否覆盖了 `[DOM]` + `[网络]` 双断言（如有验证粒度要求，再补 `[DB]` / `[Storage]`）？
- [ ] 是否在 fixture 中收集 `pageerror` / `console` 错误并在用例结尾断言无错误？
- [ ] **`.case-index.json` 已更新**：UC 节点写了 `function_case`，所属 FC 节点的 `ui_cases` 数组已追加本 UC ID？
- [ ] **功能用例脑图已回写**：对应 FC 节点的 `关联UI用例` 字段已追加本 UC ID + 函数名，`UI自动化` 改为"已生成"？

**删除/修改后必查**（如本次有删改）：
- [ ] 删 UC 时已从所属 FC 的 `ui_cases` 移除该 ID + 同步修改脑图的 `关联UI用例` 字段？该 FC 已无 UC 时是否把 `UI自动化` 改回"待生成"？
- [ ] 改归属 FC 时已三处同步（索引节点的 `function_case` / docstring 的 `FunctionCaseID` / Allure tag / 旧 FC 与新 FC 的 `ui_cases`）？
- [ ] 重命名测试函数时 UC ID **保持不变**？
- [ ] 操作完成后没有任何 UC 的 `FunctionCaseID` 指向不存在的 FC（孤儿引用 = 不合格）？

**多 Agent 拆分后必查**：
- [ ] 是否按拆分触发条件评估并执行了多 agent 拆分？
- [ ] 单子 agent 实际生成 UC 数量是否 <= 10？
- [ ] 主 agent 是否在所有子 agent 完成后做了 `.case-index.json` 合并 + 全局 UC ID 唯一性校验？

---

## §24. 约束

- **信息不全不得生成**：前置信息核查清单任一项缺失，必须先向用户确认，禁止凭"截图推断"或"行业惯例"自动补全。
- **必须先读策略 Skill 再写用例**：触发条件命中的辅助 Skill 必须完整阅读后再生成具体用例，特别是 `ui-validation-strategy` skill。
- **必须挂载功能用例**：每条 UC 必须有 `FunctionCaseID` 指向已存在的 FC；找不到 FC 时停止生成，禁止生成"无主"UI 用例。
- **FC ↔ UC 双标签强制**：`@allure.tag("FC-...", "UC-...")` 与 docstring 的 `CaseID/FunctionCaseID` 缺一不可。
- **双向索引必须同步**：Python 代码 / `.case-index.json` / 功能用例脑图三方关联信息必须一致。
- **定位器禁止脆弱链**：禁止使用 `#app > div > div:nth-child(3)` 这类强依赖 DOM 结构的选择器。
- **异步禁用 `sleep`**：所有等待必须用 `expect()` 自动重试或显式的 `wait_for_*`。
- **测试代码必须可直接运行**，无语法错误。
- **凭据、cookie、token、storage state 禁止硬编码或提交**。
- **测试用例独立可执行**，不依赖前一个用例的状态（必要时用 fixture 准备/清理数据）。
