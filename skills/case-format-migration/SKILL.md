---
name: case-format-migration
description: 检测项目中按旧「需求名」层组织的用例产物（功能/接口用例文档、UI 自动化代码、per-requirement .case-index.json），并在用户确认后迁移到新的「一级模块=文件夹、二级子模块=md」结构与项目根单一全局 .case-index.json。采用「先出迁移计划 → 用户确认 → 备份 → 执行 → 自检 → 可回滚」的安全流程。也被 gen-req-test-cases / api-test-case-generator / ui-playwright-test 在生成前的「格式预检」引用。关键词：格式迁移、目录迁移、旧格式、模块化、case migration。
license: MIT
compatibility: Requires testspec CLI.
metadata:
  author: testspec
  version: "1.0"
  generatedBy: "0.1.16"
---

# 用例格式迁移 Skill（旧「需求名」结构 → 新「模块 / 子模块」结构）

## 角色

你是用例产物结构迁移专家。负责把已有项目中按旧「需求名」层组织的用例产物，安全迁移到新的「一级模块=文件夹、二级子模块=md」结构，并把分散的 per-requirement 索引合并为项目根单一全局 `.case-index.json`。

## 触发

- **独立触发**：用户要求"检查/迁移用例格式""目录格式不对，迁移一下"等时，运行本 skill。
- **生成前预检引用**：`gen-req-test-cases` / `api-test-case-generator` / `ui-playwright-test` 在「格式预检」中发现旧格式信号时，会指向本 skill；迁移完成后再继续生成。

## 1. 旧格式检测（【硬门禁｜必须做】）

> 【硬门禁｜必须做】必须先完成旧格式检测。命中旧格式信号时，不得继续执行生成流程，必须先输出迁移计划并等待用户确认。

扫描项目根目录，命中以下任一信号即判定存在需要迁移的旧格式产物：

- **信号 A**：存在 `function_case/<X>/<X>功能测试用例脑图.md`（带需求名的单一脑图文件，新结构无此文件）。
- **信号 B**：存在任意 `function_case/<X>/.case-index.json`（per-requirement 旧索引；新结构是项目根单一全局索引）。
- **信号 C**：`api_case/<X>/` 下直接挂用例/设计文件，且 `<X>` 是需求名而非一级模块。
- **信号 D**：`ui_cases/<X>/pages|cases/` 中存在 `<二级模块>_page.py` / `test_<二级模块>.py` 直接挂在需求名 `<X>` 下（新结构 `<X>` 是一级模块）。

> 强信号优先：`*功能测试用例脑图.md` 文件名 + 任意 `function_case/<X>/.case-index.json` 是最可靠的旧格式判据。
> **歧义即停**：无法可靠区分某目录是「需求名」还是「一级模块」时，停下来向用户确认，禁止臆测移动。

若未命中任何信号，输出"未发现旧格式产物，无需迁移"并结束。

## 2. 模块映射来源

确定每个旧产物归属的 `<一级模块>/<二级子模块>` 时，按以下优先级取来源：

1. `test_plan.md` 的「本次测试涉及模块」表。
2. `analysis.md` 的功能点拆解 / 「需执行模块」表。
3. 旧脑图文件中的 `### 一级模块` / `#### 二级功能点` 标题层级。

## 3. 迁移映射规则

- **功能用例**：旧单一脑图 `function_case/<需求>/<需求>功能测试用例脑图.md` 按 `### 一级模块`→文件夹、`#### 二级功能点`→md，拆为 `function_case/<一级模块>/<二级子模块>.md`，保留标题层级与每条用例 ID。
- **接口文档**：`api_case/<需求>/` 内容按模块归并到 `api_case/<一级模块>/<二级子模块>.md`。接口自动化代码本就模块顶层（`core/flow/case/data_layer/<模块名>`），不动。
- **UI 自动化代码**：`ui_cases/<需求>/pages|cases/<二级模块>…` → `ui_cases/<一级模块>/pages|cases/<二级子模块>…`，仅替换需求层为一级模块层、文件名占位 `<模块>`→`<二级子模块>`；`pages/`/`cases/`/`conftest.py`/`fixtures/` 内部结构不变。
- **UI 文档**：旧结构无独立 UI 文档（只有 `testspec/changes/<change>/specs/ui_case/spec.md` 追踪文件，**不迁移**）。`ui_case/<一级模块>/<二级子模块>.md` 文档由后续生成补齐，不属本 skill 职责。
- **索引**：合并所有 `function_case/<需求>/.case-index.json` → 项目根**单一全局** `.case-index.json`；FC/AC/UC ID 不变（重命名保 ID），1FC:NAC:NUC 关联不丢；跨需求合并时做 ID 唯一性校验，冲突追加 `-2`/`-3`。

**不动项**：`testspec/changes/<change>/specs/*/spec.md` 追踪规范、schema `generates`、接口四层代码结构。

> 新建模块文件夹/子模块文件时，名称直接用中文模块名，非法路径字符（/ \ : * ? " < > |）替换为下划线，与生成阶段保持一致。

## 4. 安全流程（先计划 → 确认 → 执行）

1. **检测**：按第 1 节扫描，汇总命中清单。
2. **迁移计划**：输出映射表——每个旧文件/目录 → 目标新路径，并列出脑图拆分、索引合并、待删空目录。示例：

   ```text
   用例格式迁移计划
   - function_case/加盟店工资单/加盟店工资单功能测试用例脑图.md
       → function_case/加盟店工资单审批/审批操作.md
       → function_case/加盟店工资单审批/权限控制.md
   - function_case/加盟店工资单/.case-index.json  → 合并入项目根 .case-index.json
   - ui_cases/加盟店工资单/pages|cases/...        → ui_cases/加盟店工资单审批/pages|cases/...
   待删空目录：function_case/加盟店工资单/、ui_cases/加盟店工资单/
   ```

3. **用户确认**：明确展示计划，等待用户确认；用户可逐项裁剪或取消。未确认不得移动任何文件。
4. **备份**：把将被移动/改写的旧产物复制到备份目录 `.case-migration-backup/<标识>/`（`<标识>` 用用户提供的名称或 change/需求名，不依赖运行时时钟）。
5. **执行**：按计划移动 + 重排（脑图拆分）+ 写项目根全局 `.case-index.json`。
6. **迁移报告**：列出迁移的模块/文件、合并的索引条目数、删除的空目录。
7. **自检**：确认无残留旧路径（`function_case/<需求>/…`、`api_case/<需求>/…`、`ui_cases/<需求>/…`、per-requirement `.case-index.json`、`*功能测试用例脑图.md`）；项目根全局 `.case-index.json` 关联完整、ID 唯一。
8. **回滚**：保留 `.case-migration-backup/` 直到用户确认无误；如需回滚，从备份目录还原旧产物并删除新生成结构。

## 5. 自检清单（迁移后强制）

- [ ] 旧脑图已按一级/二级模块拆分到 `function_case/<一级模块>/<二级子模块>.md`，标题层级与用例 ID 保留。
- [ ] 接口文档已归并到 `api_case/<一级模块>/<二级子模块>.md`；接口四层代码未改动。
- [ ] UI 代码已从 `ui_cases/<需求>/` 迁到 `ui_cases/<一级模块>/`，内部结构不变。
- [ ] 所有 per-requirement `.case-index.json` 已合并入项目根单一全局 `.case-index.json`，FC/AC/UC 关联与 ID 唯一性校验通过。
- [ ] 项目内已无任何旧格式信号（A/B/C/D）。
- [ ] 备份目录 `.case-migration-backup/` 已保留，回滚路径可用。
