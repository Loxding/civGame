---
name: github-issue-format
description: Formatting conventions for filing GitHub issues on Loxding/civGame. Use whenever creating a new issue for a bug found while reading/reviewing code, or for a feature/refactor suggestion — including batches of findings from a code review pass.
---

# GitHub issue formatting for civGame

This repo tracks known bugs and suggestions as GitHub issues, not as a markdown file in
the repo (a `.claude/CLAUDE-BUGS.md` doc used to serve that purpose and was removed once
its contents were ported over — don't recreate that pattern; file issues directly instead).

## Title

- **Every issue Claude files must start with the literal prefix `[Claude] ` (with the
  trailing space).** This distinguishes issues found via automated code review from ones
  the project owner filed by hand (those have no prefix).
- Keep the rest short and specific: name the function/command and the concrete symptom,
  not a vague category. Good: `[Claude] getBounds()'s distance clamp does nothing`. Bad:
  `[Claude] Bug in worldgen`.
- Append `[verified]` to the title if the finding was confirmed by compiling a minimal
  repro and inspecting the output, rather than by reading the code alone.

## Labels

Use the repo's existing labels — don't invent new ones:
- `bug` — behavior is wrong *today* (dead code, broken dispatch, a logic error, an
  inverted condition).
- `enhancement` — a missing/stub feature, a suggested new feature, or a structural
  cleanup/refactor that isn't fixing broken behavior.

## Body structure

1. **If the project owner has already given context that changes how this should be
   read** (e.g. "this is planned, not a bug — it's mid-refactor"), lead with a bolded
   one-line callout saying so, so the issue doesn't get mistaken for a fresh defect or
   re-litigated.
2. **Point at exact locations**: `src/path/to/file.tc:12-15`, path from the repo root
   (not relative to `src/` or wherever you happened to be reading from).
3. **Quote the relevant code in a fenced block tagged `terracotta`** — never a bare
   ` ``` ` fence:
   ````
   ```terracotta
   function example() { ... }
   ```
   ````
4. **Explain why it's wrong/incomplete in plain terms**: what a reader would expect to
   happen vs. what actually happens, and why (root cause, not just symptom).
5. **If there's a concrete fix, add a `**Fix:**` heading** followed by another
   `terracotta`-fenced block with the corrected code. If the "fix" is a design decision
   with more than one reasonable answer (e.g. "implement this, or delete the stub"),
   say so instead of picking one arbitrarily.
6. **Be self-contained.** Assume the reader hasn't read any other doc or issue — GitHub
   issues are the single source of truth for known problems/suggestions now, there's no
   companion markdown file to cross-reference.

It's fine — expected, even — for these issues to be more detailed and technical than a
one-line, plain-language issue the project owner files by hand (see e.g. #5-#9). Claude's
issues come from reading the actual source, so cite it precisely; don't compress a real
finding down to a vague one-liner just to match that style.

## Before filing

- **Search first** (`search_issues` / `list_issues`) to avoid duplicating an existing
  open or closed issue.
- **Don't file an issue for something the project owner has said is intentional**
  (e.g. code commented out pending a redesign, a field deliberately left unset for a
  planned feature). If it's worth recording at all, fold it into a relevant open issue
  as context rather than opening a new one that reads like an active defect.
