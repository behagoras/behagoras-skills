---
name: pw-pr-upload
description: Upload images to a GitHub or Forgejo pull request and get Markdown that embeds them. Use when a PR comment or description needs a screenshot or other image, since `gh` and `tea` cannot upload attachments.
---

# PW PR upload

[`scripts/upload.mjs`](scripts/upload.mjs) uploads each file and prints the Markdown that embeds it. Posting stays with `gh` or `tea`.

- **GitHub** has no attachment API, so the script drives the PR's own comment box in Chromium with Playwright, attaches each file the way drag and drop does, and reads the Markdown GitHub inserts.
- **Forgejo** uploads go through its API with the token of the `tea` login whose URL matches the PR. The file is attached to the PR itself, so everyone who can read the repository can see it.

## Steps

1. Upload the images and keep stdout.

   ```bash
   node <skill-dir>/scripts/upload.mjs [--account LOGIN] https://github.com/OWNER/REPO/pull/N shot.png [more.png]
   node <skill-dir>/scripts/upload.mjs http://FORGEJO_HOST/OWNER/REPO/pulls/N shot.png [more.png]
   ```

   On GitHub, pass `--account` with the login that can comment on the repository when it is not the default profile's account. `gh auth status` lists the logins, and `GH_TOKEN="$(gh auth token -u LOGIN)" gh repo view OWNER/REPO` shows whether one can see the repository. Forgejo ignores `--account`.

   Stdout holds one snippet per file. Stderr names the log file. A non-zero exit means the failing file has no snippet, so read its log and screenshot before you retry.

2. Post the snippets with the account that uploaded them.
   - GitHub comment: pipe them to `gh pr comment <url> --body-file -`, with `GH_TOKEN="$(gh auth token -u LOGIN)"` when you used `--account`.
   - GitHub description: read the current body with `gh pr view <url> --json body --jq .body`, append the snippets, and write it back with `gh pr edit <url> --body-file -` so the existing text survives.
   - Forgejo comment: `tea comment N --repo OWNER/REPO --login <tea login> "$(cat snippets.md)"`.

3. The work is done when `gh` or `tea` reports the comment or the edit, and the body you read back contains every asset URL from step 1.

## First run

Each GitHub account gets its own browser profile under `~/.local/state/pw-pr-upload/`: `profile` without `--account`, `profile-LOGIN` with it. When a profile has no GitHub session, the script reopens Chromium as a visible window on the GitHub sign-in page and waits five minutes. Ask the user to sign in there, with their own credentials and as the account the profile is for. Later runs reuse the session headless. With `--account`, a profile signed in as another account makes the run fail instead of posting as the wrong user.

## Logs

Each run writes `~/.local/state/pw-pr-upload/logs/<start-time>.jsonl`, one line per step with `ms` since start, the `step` name, and its details. GitHub steps are `start`, `launch`, `goto`, `sign-in needed`, `signed in`, `set file`, `uploaded`, `screenshot`, and `done`; Forgejo steps are `start`, `upload`, `uploaded`, and `done`. The `done` line records `ok`, `totalMs`, and `error` on failure. On GitHub, a screenshot of the last page sits beside the log under the same name. Setting `XDG_STATE_HOME` moves the whole folder.

## Requirements

- GitHub: `playwright-core`, resolved from the script's folder or from the global `@playwright/cli` install (`npm install -g @playwright/cli`), and its Chromium (`npx playwright-core install chromium`). The script avoids Google Chrome on purpose, because a managed Chrome can refuse automation with `DevTools remote debugging is disallowed by the system admin`.
- Forgejo: a `tea login` for the instance. The script reads its token from tea's `config.yml` and never logs it.
