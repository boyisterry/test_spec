# TestSpec CLI

TestSpec 是面向测试分析、用例规范和自动化落地的 CLI 工具。命令名为 `testspec`，初始化后在 AI 编码助手中提供完整的测试工作流技能，默认规范流程为：

```
测试分析 / 测试计划 → 功能用例 → UI 自动化用例 → 接口自动化用例 → 执行分析
```

---

## 环境要求

- **Node.js ≥ 20.19.0**（`node --version` 查看）
- 目标项目中安装有受支持的 AI 编码助手（Claude Code、Codex、Cursor、Gemini 等）

> 当前尚未发布到 npm，请按下方「从源码构建」或「tgz 离线安装」方式使用。

---

## 安装

### 方式一：从源码构建安装

```bash
# 克隆仓库后，在 test_spec 目录执行
npm install
npm run build
npm install -g .
```

### 方式二：从 tgz 离线安装

```bash
npm pack
npm install -g testspec-<version>.tgz
```

> 历史版本及更新内容见 [CHANGELOG.md](./CHANGELOG.md)。

验证安装：

```bash
testspec --version
```

---

## 初始化

在目标测试项目的根目录执行：

```bash
testspec init
```

交互式流程会引导选择要集成的 AI 工具。也可以通过 `--tools` 直接指定：

```bash
# 单工具
testspec init --tools claude

# 多工具
testspec init --tools claude,codex

# 所有支持的工具
testspec init --tools all
```

支持的工具值包括：`claude`、`codex`、`cursor`、`gemini`、`github-copilot`、`windsurf` 等近 30 种，运行 `testspec init --help` 查看完整列表。

### 初始化后生成的目录结构

```
<项目根目录>/
├── testspec/
│   ├── specs/               # 归档后的主规范（功能用例、UI 用例、接口用例）
│   └── changes/             # 进行中的测试变更
│       └── <变更名>/
│           ├── analysis.md      # 测试分析
│           ├── test_plan.md     # 测试计划
│           └── specs/           # 变更内的用例规范
├── knowledge/               # 业务知识图谱骨架（domains/entities/rules/processes...）
├── function_case/           # 功能测试用例 Markdown 脑图：<一级模块>/<二级子模块>.md
├── api_case/                # 接口用例规范与自动化设计：<一级模块>/<二级子模块>.md
├── ui_case/                 # UI 用例关联文档（生成 UI 用例时创建）
└── ui_cases/                # UI 自动化代码（生成 UI 用例时创建）：<一级模块>/pages|cases
```

> `knowledge/`、`function_case/`、`api_case/` 在 `init` 时创建；`ui_case/`、`ui_cases/` 在首次生成 UI 用例时按需创建。

### 初始化后生成的技能（以 Claude 为例）

`testspec init` 会向目标工具写入 20 个技能和 6 个 `/tpsx:*` 命令。技能位于 `.claude/skills/`：

```
.claude/skills/
├── gen-req-test-cases/          # 功能用例脑图生成
│
├── api-test-case-generator/     # 接口用例生成（主入口，按需调用下方策略）
├── api-basic-validation/        # 基础验证（边界值/格式/空值/枚举/分页/安全）
├── api-compatibility/           # 兼容性测试策略
├── api-idempotency/             # 幂等性测试策略
├── api-report/                  # Allure 报告环境校验与生成
│
├── ui-playwright-test/          # Playwright UI 自动化用例生成（主入口）
├── ui-validation-strategy/      # UI 专项测试策略调度
├── ui-boundary-validation/      # 边界值
├── ui-compatibility-test/       # 兼容性/响应式
├── ui-concurrency-test/         # 并发触发
├── ui-exception-handling/       # 异常处理
├── ui-permission-validation/    # 权限校验
│
├── testspec-propose/            # 与 /tpsx:propose 等命令配套的工作流技能
├── testspec-explore/
├── testspec-apply-change/
├── testspec-sync-specs/
├── testspec-archive-change/
│
├── knowledge-archive/           # 业务知识沉淀（/tpsx:archive-knowledge 调用）
└── case-format-migration/       # 旧版用例格式迁移
```

初始化完成后，**重启 IDE 或 Agent Session**，让技能被重新加载。

### UI 自动化鉴权说明

`ui-playwright-test` 不内置任何平台凭据、鉴权脚本或凭据配置。需要鉴权状态的项目应在项目私有 fixture、CI secret、浏览器 storage state 或本地环境变量中自行处理。示例凭据只能使用 `xxx/xxx`，不要提交 cookie、token、真实凭据或生成的会话文件。

---

## 使用

### 工作流概览

测试闭环由 `/tpsx:*` 斜杠命令驱动，命令在执行时会按需自动调用对应的**技能（skill）**完成具体工作：

```
/tpsx:explore   ← 探索模式：梳理测试目标、风险与用例思路（可选起点）
      │
/tpsx:propose   ← 一次性生成测试分析、测试计划，并产出三类用例：
      │              · 功能用例      → 调用 gen-req-test-cases
      │              · UI 自动化用例  → 调用 ui-playwright-test（+ ui-* 专项策略）
      │              · 接口测试用例   → 调用 api-test-case-generator
      │                                 （按需调用 api-basic-validation /
      │                                  api-compatibility / api-idempotency）
      │
/tpsx:apply     ← 执行接口/UI 自动化，分析结果，调试复测
      │
/tpsx:sync      ← 将用例增量同步到 testspec/specs 主规范
      │
/tpsx:archive   ← 归档已完成的变更，完成闭环
      │
/tpsx:archive-knowledge   ← （可选）将业务知识沉淀到根目录 knowledge/ 图谱
```

> `gen-req-test-cases`、`api-*`、`ui-*` 是**技能**，由命令或 Agent 按需自动调用，不通过斜杠命令手动触发。你也可以直接让 Agent 调用某个技能，单独生成或更新对应用例。

### 接口测试技能说明

| 技能 | 触发时机 |
|------|---------|
| `api-test-case-generator` | 需要生成接口测试用例或自动化代码时（主入口） |
| `api-basic-validation` | 为新接口或现有接口生成基础验证用例（边界值/格式/空值/枚举/分页/安全）|
| `api-compatibility` | 接口发生变更后，验证新老业务兼容性（入参/出参/类型/枚举/字段增删）|
| `api-idempotency` | POST/PUT/PATCH/DELETE 接口需验证重复提交防护或状态并发安全 |

`api-test-case-generator` 会根据任务类型自动按需调用 `api-basic-validation`、`api-compatibility`、`api-idempotency`，也可以直接单独调用这三个技能。

### 接口测试用例输出位置

- 变更追踪规范：`testspec/changes/<变更名>/specs/api_case/spec.md`
- 用例规范：`api_case/<一级模块>/<二级子模块>.md`
- 自动化代码：`core/<模块>/`、`flow/<模块>/`、`case/<模块>/test_<模块>.py`、`data_layer/<模块>/` 四层
- 归档后：`testspec/specs/api_case/spec.md`

---

## 更新

当 TestSpec 发布新版本时，重新安装后在项目目录执行：

```bash
testspec update
```

`update` 会检测当前项目中已安装的 AI 工具，仅更新有版本差异的技能文件，跳过已是最新的工具。强制覆盖所有工具：

```bash
testspec update --force
```

### 从源码更新并重新打包

```bash
# 在 test_spec 目录
npm run build
npm pack
# 生成 testspec-<version>.tgz

# 在需要更新的机器上
npm install -g testspec-<version>.tgz

# 在测试项目根目录
testspec update
```

---

## 常用命令速查

```bash
testspec init [--tools <工具>]    # 初始化项目
testspec update [--force]         # 更新已安装的技能文件
testspec list                     # 列出当前所有变更
testspec status                   # 查看当前变更状态
testspec archive                  # 归档当前变更
testspec --version                # 查看版本
testspec --help                   # 查看帮助
```

---

## 更多文档

更详细的参考文档位于 [`docs/`](./docs)（英文）：

| 文档 | 内容 |
|------|------|
| [getting-started.md](./docs/getting-started.md) | 上手指南与完整示例 |
| [concepts.md](./docs/concepts.md) | 核心概念：变更、规范、用例与知识图谱 |
| [tpsx.md](./docs/tpsx.md) | `/tpsx:*` 工作流详解 |
| [commands.md](./docs/commands.md) · [cli.md](./docs/cli.md) | 斜杠命令与 CLI 命令参考 |
| [customization.md](./docs/customization.md) | 自定义规范、模板与技能 |
| [supported-tools.md](./docs/supported-tools.md) | 支持的 AI 工具完整列表 |
| [multi-language.md](./docs/multi-language.md) | 多语言项目支持 |
| [migration-guide.md](./docs/migration-guide.md) | 旧版本迁移指南 |

---

## 致谢与许可

TestSpec 基于 [OpenSpec](https://github.com/Fission-AI/OpenSpec)（MIT 许可）二次开发，在其规范驱动工作流与技能机制的基础上，面向测试分析、用例生成与自动化落地做了重构和扩展。感谢 OpenSpec 项目及其贡献者。

本项目采用 [MIT 许可证](LICENSE)，并保留上游 OpenSpec 的原始版权声明。
