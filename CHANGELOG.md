# testspec

---

## 本地版本历史

> 本项目基于 [OpenSpec](https://github.com/Fission-AI/OpenSpec)（MIT）二次开发，独立维护版本号。  
> 安装包可通过 `npm pack` 生成，也可按后续发布流程推送到 npm 或 GitHub Releases。

### 0.1.13 — 2026-06-10

#### 开源准备

- **清理上游 OpenSpec 痕迹**：移除内部规划文档、上游品牌资源（assets/）、误署的维护者名单与失效外链（Discord、404 仓库链接）；CHANGELOG 只保留本地历史，补充对 [OpenSpec](https://github.com/Fission-AI/OpenSpec)（MIT）的来源署名。
- **修复高/中危问题**：
  - Junie 旧命令清理模式与当前生成路径自碰撞，会误删刚生成的命令文件。
  - 发布门禁脚本仍引用旧包路径，导致发布流程失败。
  - `testspec show <change>` 每次输出多余警告；`experimental --no-interactive` 在非交互场景被忽略。
  - `archive` 校验未全部通过时已写入部分 spec 却提示"未改动文件"，并加入变更名路径穿越校验。
  - 全局配置缺少 schema 校验，畸形 `workflows` 会导致崩溃。
- **文档与品牌统一**：重命名旧文档为 `docs/tpsx.md`；修正 README 工作流概览、技能清单、目录结构与工具 id（`github-copilot`）等与实际不符之处；补充环境要求、致谢与许可、更多文档章节。

**安装包**：`testspec-0.1.13.tgz`

---

### 0.1.5 — 2026-05-29

#### 改进

- **api-test-case-generator 强化架构分层**：让模型在生成接口测试代码前必须先创建 `core/`、`flow/`、`case/`、`data_layer/` 四层目录及对应模块子目录，禁止只生成 case 层。
  - 新增「目录架构」可视化结构示例与 `__init__.py` 占位要求。
  - 工作流程明确「按 core → data_layer → flow → case 顺序自底向上落地，4 个层级必须全部到位」。
  - 约束清单首项加上「架构分层不得遗漏」红线。
  - 输出文件清单按层级分组，便于核对是否有遗漏层。

**安装包**：`testspec-0.1.5.tgz`

---

### 0.1.4 — 2026-05-29

#### 新增功能

- **api-report skill 接入 init/update**：把 `api-report`（Allure 测试报告环境校验与生成）正式注册为 always-on skill，`testspec init` / `testspec update` 会把它一并写入到目标 IDE 的 skills 目录，与 `api-basic-validation` / `api-compatibility` / `api-idempotency` 同 列表，IDE 可直接识别和操作（生命周期：环境校验 → 执行测试 → 生成报告 → 预览报告）。

#### 改进

- **gen-req-test-cases 模板同步最新格式**：把 `skill-generation.ts` 中嵌入的功能用例模板与 `skills/gen-req-test-cases/SKILL.md` 对齐：
  - 步骤与预期结果改为成对缩进展示（`【N】操作` 紧跟 `【N】预期`）。
  - 示例与字段说明新增「优先级」字段。
  - Markdown 脑图：一级模块用中文数字（如「一、」），二级功能点用阿拉伯数字加点（如「1.1」）。
  - 自检清单扩展（步骤-预期编号一致与一一对应、缩进、模块编号格式、UI 自动化字段保留）。

**安装包**：`testspec-0.1.4.tgz`

