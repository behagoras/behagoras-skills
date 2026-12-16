---
name: format-docs
description: Normalize markdown markers in an existing file — backticks vs bold, repair broken syntax, strip note-images. Run it by name on any doc you want cleaned.
disable-model-invocation: true
---

## Format docs

Normalize the markdown markers in the target file(s) **in place**. This is a cleanup pass on existing markup, not a rewrite. It is the single source of truth for markdown formatting rules — other skills chain to it.

## The one rule

**Fix existing markers only. Never add emphasis or backticks to plain text that isn't already marked.** Everything below applies to text that already carries some marker (backticks, `*`, `**`).

Additionally, **always prioritize surgical, atomic changes over complete file rewrites**. Use targeted string replacements or precise block updates to modify only the specific lines or markers requiring corrections. Avoid rewinding or re-generating the entire file content, which preserves token efficiency and prevents accidental regression.

## Marker rules

Apply to already-marked text:

- **`backticks`** — tools, languages, products (`Python`, `Cursor`, `Einstein`, `VSCode`), acronyms and technical abbreviations (`RAG`, `PII`, `API`, `CSP`, `SSRF`), and vulnerability/security categories (`OWASP Top 10`, `Broken Access Control`). When a term fits more than one category, backticks win — it is a technical concept.
- **bold** (`**text**`) — general emphasis: `**✅ Do**` / `**❌ Don't**`, key instructions, terms being defined.
- **Strip the marker** when the marked word fits no category above — a plain word wrongly emphasized (`` `example` ``, `` `gaming` ``) becomes unmarked text, not backticks or bold.
- Repair broken syntax (`**text*`, `*text`, `*text**`) into valid markdown (`**text**` or `` `text` ``).
- Strip note-image references (`![Note](...)`).
- Fix split and empty links (fetch artifacts). An empty link `[ ](url)` is deleted. A fragment link glued to the one before it — `[DarkBeam](url)[ ](url)`, `[DRMC](url)[.](url)`, `[Trainin](url)[g](url)` — folds back into a single link: merge the stray character into the first link's text and drop the duplicate (`[Training](url)`), or delete it if it is only whitespace or punctuation.
- **Quizzes and Checkboxes** — For Trailhead module notes and study guides, always format Quiz questions as a bold numbered heading, e.g., `**1. Question text?**`. Format the answer choices using interactive markdown checkbox items with standard capital letters: `- [ ] A) option` for incorrect answers, and `- [x] B) correct_option` for the correct answer. Never use regular bullet points or plain text lists for quiz selections when converting or formatting questions.

This is a marker pass, not a prose edit. Leave the wording alone — do not touch em dashes, ellipses, or sentence structure. (Those belong to `write-docs`, which David runs on his own writing.)

## Cautions

- **Tables:** formatting inside cells (`| **✅ Do** | **❌ Don't** |`) must not break the table structure. Verify the pipes and header separator survive.
- Prefer AST-based or careful regex replacement so you don't corrupt code fences or inline code.

## Done when

All three hold — check each before declaring complete:

- No word is highlighted that wasn't highlighted before.
- No mixed or broken markers remain (`**text*`, stray single `*`).
- Every table still renders (pipes and separators intact).
