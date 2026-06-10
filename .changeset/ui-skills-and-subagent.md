---
"testspec": patch
---

### New Features

- 新增 5 个 UI 专项 skill，对齐 API 三件套结构：`ui-boundary-validation`、`ui-concurrency-test`、`ui-exception-handling`、`ui-permission-validation`、`ui-compatibility-test`，覆盖输入边界、并发防重、异常处理、权限矩阵、跨端兼容五大维度。
- `ui-playwright-test` 加入"触发条件 → UI 专项 Skill 路由表"，按场景特征强制路由 5 个新 UI 专项 + 既有 `ui-validation-strategy`。
- 测试分析阶段（`analysis.md` 模板）加入"专项测试覆盖识别"双表（接口侧 + UI 侧），让分析阶段就为每个接口/页面打上专项标签。
- 三个用例生成 skill（`gen-req-test-cases` / `api-test-case-generator` / `ui-playwright-test`）加入"多 Agent 拆分策略"章节，主 agent 按一级模块拆分子 agent，单 agent 上限：接口 ≤20、UI ≤10、功能 ≤30。
- 三个用例生成 skill 加入"专项标签预查"硬门禁：`analysis.md` 缺识别表或留空白行时，停止生成并提示用户回到探索/方案阶段补表。
- `/tpsx:propose` 加入步骤 3.5（强制完成专项识别表）+ 约束条款；`/tpsx:explore` 探索重点追加专项标签初步识别要求。

### Internal

- 新增 `loadPackagedSkillTemplate(dirName)` 辅助函数，让 5 个 UI 专项 skill 直接从 `skills/<dirName>/SKILL.md` 加载，避免在 `skill-generation.ts` 中重复维护内容。
