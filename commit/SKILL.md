---
name: commit
description: Commit working changes as granular Conventional Commits, one per logical concern, on a branch off main.
disable-model-invocation: true
---

# commit

Turn the current working changes into clean Conventional Commits.

## Steps

1. Run `git status` and `git diff` to see what actually changed. Stage only what you understand — never `git add .`.
2. If on `main`, branch first (`git checkout -b <type>/<short-name>`). Commit on the branch, not on `main`.
3. Split the changes into the **smallest logical commits** — one concern per commit (one recommendation, one fix), so review is granular. If it's genuinely one concern, one commit is right.
4. For each group: stage its files by path (`git add <file> ...`), then commit with a Conventional subject:
   - Types: `feat` `fix` `refactor` `style` `docs` `test` `chore`
   - Subject: `type: lowercase, specific, concise` summary.
   - Do **not** add any AI attribution trailer (no `Co-Authored-By` / `Generated with` lines).
5. `git log --oneline` to confirm the sequence reads as a clean story.

## Done when
Every intended change is committed, each commit is one concern with a Conventional subject, no AI attribution trailer, and nothing unintended was staged.
