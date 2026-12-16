---
name: write-docs
description: >-
  Write technical reference documentation. Use when David wants to document a concept, system,
  API, tool, or something he built or learned, or says "document this", "write docs for", "make a
  reference note", "write this up". Reads source material for context, interviews David to fill
  gaps, then writes a scannable reference doc and formats it. Not for personal-voice comms (use
  write-as-david) or fixing markup alone (use format-docs).
---

## Write docs

Produce a **reference doc**: something future-David reads in 3 months with no memory of the context, an onboarding teammate ramps on, and an exec skims. One structure serves all three, the **TL;DR on top, deep sections below**.

## Steps

**1. Read the source.**
David points at raw material (a file, transcript, daily-note dump, code, a Trailhead lesson). Read it for context. It is usually messy and may mix English and Spanish. Extract what the doc is actually about before asking anything.

**2. Interview David — always.**
The source gives facts; David gives the angle. Ask focused questions to fill what the source can't: *why does this matter, when does he reach for it, what tripped him up, what's the one thing a reader must not miss.* Ask only what changes the doc. Stop when another answer wouldn't move a sentence.

**3. Write the doc.**
Apply the structure and voice below. One focused draft.

**4. Format it.**
Invoke the `format-docs` skill on the file as the last step. That skill owns all markdown-marker rules — do not reimplement them here.

## Structure

- **TL;DR first** — 3 to 5 scannable lines at the very top: what this is and why it matters. Serves the exec and future-David in one glance.
- **Then depth**, ordered *what → why → how*. Foundation before advanced. Concept sections, then how-to and examples.
- **Examples** — include non-code examples and real-world use cases, not just code. Show when David actually uses the thing.
- **Headings** — no orphan `H3` under an `H2`; avoid deep `H4` nesting (turn it into a bulleted list); split any section that runs too long.
- **Lists** — every list gets a lead-in sentence. Bullets when unordered, numbers when the steps have an order.
- **Links** — descriptive link text that reads out of context ("see the writing style guide"), never "click here". Alt text on every image.
- **Output** — write to the path David passes (default `30 Knowledge/Wiki/`). English by default; keep the source's language if the raw material is Spanish.

## Voice: clarity plus a touch

The clarity layer of David's voice, in a professional-neutral register. No emoji, no warm openers — this is a reference doc, not a Slack message. A touch of his directness survives: an occasional first-person line where it helps ("I reach for this when...").

The three Cs carry it:

- **Clarity** — one idea per sentence, one idea per paragraph, each sentence chaining to the last. Replace vague "it / this / these" with the real noun when it could point at more than one thing. Introduce a new term before you lean on it. Active voice when who-does-what matters.
- **Conciseness** — 15 to 20 words per sentence. Strong verbs, not their noun forms ("review the PR", not "do a review of the PR"). Present tense by default. Shortest word that works.
- **Consistency** — one term per concept, no synonym-swapping. Uniform casing and formatting.

Hard bans (same as David's voice): **no em dashes, no ellipses, no corporate jargon** ("leverage", "circle back", "align", "bandwidth", "deep dive", "synergy"), and **no "not X but Y" antithesis** — state the point straight.

## Done when

- The TL;DR alone answers "what is this and why do I care".
- A fresh-eyes reread finds no broken flow, no redundancy, consistent terms and tense.
- `format-docs` has run and its checks pass.
