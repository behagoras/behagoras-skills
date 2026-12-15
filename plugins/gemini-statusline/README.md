# Gemini Status Line

Gemini CLI status-line preset for operational session telemetry: model, context usage, token counts, memory files, active workspace directory, and sandbox status.

Gemini CLI configures its native Ink-rendered footer using the `ui` object in `~/.gemini/settings.json` (or `$GEMINI_HOME/settings.json`).

## Install / Manual Apply

Print the recommended JSON block without editing files:

```bash
node plugins/gemini-statusline/scripts/print-gemini-statusline-config.mjs
```

Apply the preset to `$GEMINI_HOME/settings.json`, or `~/.gemini/settings.json` when `GEMINI_HOME` is unset:

```bash
node plugins/gemini-statusline/scripts/apply-gemini-statusline.mjs
```

Use a specific config path:

```bash
node plugins/gemini-statusline/scripts/apply-gemini-statusline.mjs --config /path/to/settings.json
```

Preview without writing:

```bash
node plugins/gemini-statusline/scripts/apply-gemini-statusline.mjs --dry-run
```

Restore a backup:

```bash
node plugins/gemini-statusline/scripts/apply-gemini-statusline.mjs --revert ~/.gemini/settings.json.bak-YYYYMMDD-HHMMSS
```

## Preset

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

## Safety

`apply-gemini-statusline.mjs`:

- creates a timestamped backup before modifying an existing configuration file
- preserves all unrelated settings (e.g., `mcpServers`, `security`, `model`, `general`, `ui.theme`)
- creates the `ui` object if missing
- validates item IDs against the supported list before writing
- supports `--dry-run`, `--print`, `--revert <backup-path>`, and `--config <path>`
