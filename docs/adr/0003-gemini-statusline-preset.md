# ADR 0003: Gemini Status-Line Preset

## Status

Accepted

## Context

Following the status-line plugins for Claude Code (`plugins/statusline`) and Codex CLI (`plugins/codex-statusline`), a status-line preset is required for Gemini CLI to provide consistent operational session telemetry.

Gemini CLI renders its terminal user interface (footer) natively via Ink. Its configuration is defined in `$GEMINI_HOME/settings.json` or `~/.gemini/settings.json` under the `ui` object.

The footer configuration supports:
- `ui.hideFooter`: boolean
- `ui.footer.items`: string array (`model`, `context`, `tokens`, `memory`, `cwd`, `sandbox`, `status`)
- `ui.footer.showLabels`: boolean
- `ui.footer.hideCWD`, `ui.footer.hideSandboxStatus`, `ui.footer.hideModelInfo`, `ui.footer.hideContextPercentage`: booleans

Unlike Claude Code's command-backed `statusLine` hook, Gemini CLI uses native configuration properties, similar to Codex CLI's `tui.status_line`.

## Decision

Ship a Gemini CLI extension and plugin named `gemini-statusline` that packages:

- an extension manifest at `plugins/gemini-statusline/gemini-extension.json`
- a skill under `plugins/gemini-statusline/skills/gemini-statusline/SKILL.md` that applies, audits, and reverts the preset
- a no-dependency JSON config applicator (`scripts/apply-gemini-statusline.mjs`) for `$GEMINI_HOME/settings.json` or `~/.gemini/settings.json`
- a print-only helper (`scripts/print-gemini-statusline-config.mjs`)
- comprehensive unit tests for safe JSON editing and backup/revert capabilities

The recommended preset configures:

```json
{
  "ui": {
    "hideFooter": false,
    "footer": {
      "items": [
        "model",
        "context",
        "tokens",
        "memory",
        "cwd",
        "sandbox"
      ],
      "showLabels": true,
      "hideCWD": false,
      "hideSandboxStatus": false,
      "hideModelInfo": false,
      "hideContextPercentage": false
    }
  }
}
```

## Consequences

1. The distribution integrates cleanly into the Behagoras marketplace and skill ecosystem.
2. The applicator script safely modifies `settings.json`, creating timestamped backups before writing, preserving all other top-level keys (`mcpServers`, `security`, `model`, `general`, etc.) and `ui` keys (`ui.theme`).
3. Users can apply, audit, or revert the configuration autonomously or via the `gemini-statusline` skill.
