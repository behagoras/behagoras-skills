# Fixed forward tests

Use these three transcripts as the stable regression corpus for this skill. They were chosen because together they test technical explanation, architectural argument, and personal editorial judgment.

1. `WTF is a Software Factory.md`, the Syntax video on software factories. It tests whether the skill can turn a broad technical conversation into a useful enterprise argument without flattening disagreements or tradeoffs.
2. `Software Fundamentals Matter More Than Ever — Matt Pocock.md`. It tests whether the skill can build an architectural argument from technical examples without reducing them to generic advice.
3. `I hate that Theo was right.md`. It tests whether the skill can preserve a speaker's personality and tension while reasoning about ambition, verification, and product judgment without inventing David's experiences.

Supply the three transcripts as local Markdown files. Verify each file against the SHA-256 below. Read each transcript completely before every test round. Do not open the `resource:` links in their frontmatter because those synthesis notes can reveal an earlier thesis. Record this isolation in the test manifest.

## Corpus identity

- `WTF is a Software Factory.md`, SHA-256 `809b2185102aae31ffc5d6887e24b7e9feb5393eeb2f97b96e5de76d9667b332`.
- `Software Fundamentals Matter More Than Ever — Matt Pocock.md`, SHA-256 `c723b92a52b76bf668f0611032356f9a7dd6b67309620b3e821396320da4f899`.
- `I hate that Theo was right.md`, SHA-256 `16d2096d7c7fbcf5e1f1e8eeedd0cfb6558b6020851792157f7b2998e407993e`.

## Test prompt

Use `write-as-freddier` to turn this transcript into two self-contained blog posts for experienced software builders, one in Spanish and one in English. Choose the strongest thesis supported by the transcript. Distinguish the source's claims from David's conclusions. Do not invent personal experiences. Aim for 900 to 1,500 words per article and include a short sources section.

## Passing condition

Score all six articles with `references/evaluation-rubric.md`. Each voting reviewer must give every article at least 9.5. Keep the same transcripts and test prompt across rounds so revisions measure the skill rather than a changing test.

When the council request explicitly includes a grammar jester, run it once during round one. It reviews both languages for errors, unnatural translation, and style drift. Its feedback is diagnostic and does not replace the voting scores.
