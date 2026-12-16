---
name: pr
description: Open a GitHub pull request with a simple English description. Use when work needs to be published as a ready or draft PR.
---

# pr

Open a pull request with `gh pr create`. Accept an optional `draft` boolean argument, which defaults to `true`.

## Steps

1. Prepare the branch:
   - Base: use `develop` when `git ls-remote --heads origin develop` returns a ref. Otherwise ask the user which base branch to use. Run `git fetch origin <base>` so `origin/<base>` is current.
   - Work branch: a branch off the base, never the base itself or `main`.
   - Branch name: `feature/`, `bugfix/`, `hotfix/`, `chore/` or `refactor/` followed by a short kebab-case description, or `release/<version>`. When the current name doesn't match, propose one and rename with `git branch -m` before the first push, once the user agrees.
   - Invoke the `commit` skill if anything is uncommitted, then push with `git push -u origin HEAD`.
2. Offer a screenshot when the change is visible and you can run it. Visible means a person sees it in a UI, a rendered page or document, or terminal output. Ask with the harness's question tool, `AskUserQuestion` in Claude Code or `request_user_input` in Codex, whether to add a screenshot of the implementation to the PR. Offer "Add a screenshot (Recommended)" first and "Skip" second. On yes, run the change and capture it as a PNG, with the `playwright` skill for a web page. Save the PNG outside the repository, for example in `$TMPDIR`, so no commit picks it up. The step is done when you have opened that PNG and it shows the change. On Skip, or when the change is not visible, go straight to step 3.
3. Invoke `writing-for-agents` to structure the body, `write-as-david` to draft it in David's English voice, and `unslop` for the final pass. Use the committed diff to write concise, conversational prose under these headings in this order:
   - `## Summary`: one short paragraph on the problem or limitation, then one short paragraph on what the PR does. End the section with a `**Merge danger:**` line that names the door, one-way or two-way, and the blast radius in a few words.
   - `## Changes`: a one-line bullet for each logical change. When the change reshapes structure or flow, add one visual after the bullets: a `diff` of the file tree or call tree, or a Mermaid diagram. Keep only the nodes that make the point. A simple change gets one bullet and no visual.
   - `## How to test (optional)` with `<!-- Steps to verify the changes. -->` and `## Preview (optional)` with `<!-- Screenshot or site/app URL. -->`. Keep both headings and comments, and leave their text to the user. Step 5 adds the screenshot under Preview.
   - Use the terms from the repo's `GLOSSARY.md` when the file exists.
   - Do not add an AI attribution footer.
4. Open the PR in **English** with `gh pr create --base <base>` and the body from step 3:
   - When `draft=true` or the argument is omitted, add `--draft`.
   - When `draft=false`, leave it out so the PR is ready for review.
   - Title: Conventional-style, concise (e.g. `feat: URL-driven wizard + UX clarity pass`).
   - Assignees: pass `--assignee` for `@me` and for every other commit author on the branch (`git log origin/<base>..HEAD --format='%an <%ae>' | sort -u`). Skip the user's own `git config user.email`, since `@me` covers it. Map each other author to a GitHub login: a `<id>+<login>@users.noreply.github.com` email gives the login directly. Ask the user for any you can't map. Ask whether someone covers for the user while they're away, and assign that person too.
   - Labels: pass `--label` for each label from the standard set that exists in the repo (`gh label list`) and fits the diff: `backend`, `bug`, `spike`, `test`, `ui`, `rename` for rename-only changes, and `work in progress` for a draft.
   - No reviewers or ticket links unless the user asks.
5. When step 2 saved a screenshot, invoke `pw-pr-upload` with the new PR URL and the PNG, and append the snippet it prints to the PR description the way that skill describes. Preview is the last heading, so the image lands under it. The step is done when `gh pr view <url> --json body --jq .body` contains the asset URL.
6. Return the PR URL.

## Stop and ask

If a technical decision would materially change scope or approach, stop and ask before opening the PR.
