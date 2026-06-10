# Supported Tools

TestSpec works with many AI coding assistants. When you run `testspec init`, TestSpec configures selected tools using your active profile/workflow selection and delivery mode.

## How It Works

For each selected tool, TestSpec can install:

1. **Skills** (if delivery includes skills): `.../skills/testspec-*/SKILL.md`
2. **Commands** (if delivery includes commands): tool-specific `tpsx-*` command files

By default, TestSpec uses the `core` profile, which includes:
- `propose`
- `explore`
- `apply`
- `sync`
- `archive`

You can enable expanded workflows (`new`, `continue`, `ff`, `verify`, `bulk-archive`, `onboard`) via `testspec config profile`, then run `testspec update`.

## Tool Directory Reference

| Tool (ID) | Skills path pattern | Command path pattern |
|-----------|---------------------|----------------------|
| Amazon Q Developer (`amazon-q`) | `.amazonq/skills/testspec-*/SKILL.md` | `.amazonq/prompts/tpsx-<id>.md` |
| Antigravity (`antigravity`) | `.agent/skills/testspec-*/SKILL.md` | `.agent/workflows/tpsx-<id>.md` |
| Auggie (`auggie`) | `.augment/skills/testspec-*/SKILL.md` | `.augment/commands/tpsx-<id>.md` |
| IBM Bob Shell (`bob`) | `.bob/skills/testspec-*/SKILL.md` | `.bob/commands/tpsx-<id>.md` |
| Claude Code (`claude`) | `.claude/skills/testspec-*/SKILL.md` | `.claude/commands/tpsx/<id>.md` |
| Cline (`cline`) | `.cline/skills/testspec-*/SKILL.md` | `.clinerules/workflows/tpsx-<id>.md` |
| CodeBuddy (`codebuddy`) | `.codebuddy/skills/testspec-*/SKILL.md` | `.codebuddy/commands/tpsx/<id>.md` |
| Codex (`codex`) | `.codex/skills/testspec-*/SKILL.md` | `$CODEX_HOME/prompts/tpsx-<id>.md`\* |
| ForgeCode (`forgecode`) | `.forge/skills/testspec-*/SKILL.md` | Not generated (no command adapter; use skill-based `/testspec-*` invocations) |
| Continue (`continue`) | `.continue/skills/testspec-*/SKILL.md` | `.continue/prompts/tpsx-<id>.prompt` |
| CoStrict (`costrict`) | `.cospec/skills/testspec-*/SKILL.md` | `.cospec/testspec/commands/tpsx-<id>.md` |
| Crush (`crush`) | `.crush/skills/testspec-*/SKILL.md` | `.crush/commands/tpsx/<id>.md` |
| Cursor (`cursor`) | `.cursor/skills/testspec-*/SKILL.md` | `.cursor/commands/tpsx-<id>.md` |
| Factory Droid (`factory`) | `.factory/skills/testspec-*/SKILL.md` | `.factory/commands/tpsx-<id>.md` |
| Gemini CLI (`gemini`) | `.gemini/skills/testspec-*/SKILL.md` | `.gemini/commands/tpsx/<id>.toml` |
| GitHub Copilot (`github-copilot`) | `.github/skills/testspec-*/SKILL.md` | `.github/prompts/tpsx-<id>.prompt.md`\*\* |
| iFlow (`iflow`) | `.iflow/skills/testspec-*/SKILL.md` | `.iflow/commands/tpsx-<id>.md` |
| Junie (`junie`) | `.junie/skills/testspec-*/SKILL.md` | `.junie/commands/tpsx-<id>.md` |
| Kilo Code (`kilocode`) | `.kilocode/skills/testspec-*/SKILL.md` | `.kilocode/workflows/tpsx-<id>.md` |
| Kimi CLI (`kimi`) | `.kimi/skills/testspec-*/SKILL.md` | Not generated (no command adapter; use skill-based `/skill:testspec-*` invocations) |
| Kiro (`kiro`) | `.kiro/skills/testspec-*/SKILL.md` | `.kiro/prompts/tpsx-<id>.prompt.md` |
| Lingma (`lingma`) | `.lingma/skills/testspec-*/SKILL.md` | `.lingma/commands/tpsx/<id>.md` |
| OpenCode (`opencode`) | `.opencode/skills/testspec-*/SKILL.md` | `.opencode/commands/tpsx-<id>.md` |
| Pi (`pi`) | `.pi/skills/testspec-*/SKILL.md` | `.pi/prompts/tpsx-<id>.md` |
| Qoder (`qoder`) | `.qoder/skills/testspec-*/SKILL.md` | `.qoder/commands/tpsx/<id>.md` |
| Qwen Code (`qwen`) | `.qwen/skills/testspec-*/SKILL.md` | `.qwen/commands/tpsx-<id>.toml` |
| RooCode (`roocode`) | `.roo/skills/testspec-*/SKILL.md` | `.roo/commands/tpsx-<id>.md` |
| Trae (`trae`) | `.trae/skills/testspec-*/SKILL.md` | Not generated (no command adapter; use skill-based `/testspec-*` invocations) |
| Windsurf (`windsurf`) | `.windsurf/skills/testspec-*/SKILL.md` | `.windsurf/workflows/tpsx-<id>.md` |

\* Codex commands are installed in the global Codex home (`$CODEX_HOME/prompts/` if set, otherwise `~/.codex/prompts/`), not your project directory.

\*\* GitHub Copilot prompt files are recognized as custom slash commands in IDE extensions (VS Code, JetBrains, Visual Studio). Copilot CLI does not currently consume `.github/prompts/*.prompt.md` directly.

## Non-Interactive Setup

For CI/CD or scripted setup, use `--tools` (and optionally `--profile`):

```bash
# Configure specific tools
testspec init --tools claude,cursor

# Configure all supported tools
testspec init --tools all

# Skip tool configuration
testspec init --tools none

# Override profile for this init run
testspec init --profile core
```

**Available tool IDs (`--tools`):** `amazon-q`, `antigravity`, `auggie`, `bob`, `claude`, `cline`, `codex`, `forgecode`, `codebuddy`, `continue`, `costrict`, `crush`, `cursor`, `factory`, `gemini`, `github-copilot`, `iflow`, `junie`, `kilocode`, `kimi`, `kiro`, `opencode`, `pi`, `qoder`, `lingma`, `qwen`, `roocode`, `trae`, `windsurf`

## Workflow-Dependent Installation

TestSpec installs workflow artifacts based on selected workflows:

- **Core profile (default):** `propose`, `explore`, `apply`, `sync`, `archive`
- **Custom selection:** any subset of all workflow IDs:
  `propose`, `explore`, `new`, `continue`, `apply`, `ff`, `sync`, `archive`, `bulk-archive`, `verify`, `onboard`

In other words, skill/command counts are profile-dependent and delivery-dependent, not fixed.

## Generated Skill Names

When selected by profile/workflow config, TestSpec generates these skills:

- `testspec-propose`
- `testspec-explore`
- `testspec-new-change`
- `testspec-continue-change`
- `testspec-apply-change`
- `testspec-ff-change`
- `testspec-sync-specs`
- `testspec-archive-change`
- `testspec-bulk-archive-change`
- `testspec-verify-change`
- `testspec-onboard`

See [Commands](commands.md) for command behavior and [CLI](cli.md) for `init`/`update` options.

## Related

- [CLI Reference](cli.md) — Terminal commands
- [Commands](commands.md) — Slash commands and skills
- [Getting Started](getting-started.md) — First-time setup
