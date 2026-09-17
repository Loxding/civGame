---
name: bug-review
description: Full source review of this Terracotta project that files bugs/suggestions as GitHub issues and reconciles them against what's already tracked. Use whenever the user asks to (re)review the codebase for bugs, wants fresh findings filed to GitHub, or asks to redo a past bug-hunt pass now that the code has changed.
---

# Full-repo bug review -> GitHub issues

This project tracks known bugs and suggestions as GitHub issues on `Loxding/civGame`, not
as a markdown file in the repo. This skill is the repeatable procedure for producing a
fresh batch of them: read the actual current source (never trust a past summary of it —
the user edits code between runs, sometimes substantially), reconcile against what's
already open/closed on GitHub, and file only what's new or changed.

**Load `github-issue-format` alongside this one** — it has the title/label/body
conventions every issue filed here must follow. This skill is the "go find things"
procedure; that one is the "how to write them up" reference.

## Procedure

1. **Invoke the `terracotta-diamondfire` skill first.** Claude has no training data on
   this language; don't guess at syntax/semantics.

2. **Read every `.tc` file under `src/` fresh, in full.** Don't rely on descriptions from
   an earlier conversation or on doc comments already in the file — those go stale the
   moment the user edits the code without updating the comment above it, and that has
   already happened at least once (comments claiming a file was "empty"/"broken" after the
   user had already fixed it). Use `Glob` for `src/**/*.tc` first — **the directory
   structure itself changes between runs** (this repo has already been reorganized once),
   so don't assume paths from a past pass are still correct.

3. **Pull the current GitHub issue list before analyzing anything**, both open and closed
   (`list_issues` with no state filter, or paged through all of it) so you know:
   - What's already tracked (don't re-file it).
   - What's already closed as fixed (check the *current* code still reflects the fix —
     don't assume a closed issue stays fixed forever, but don't re-litigate it either
     unless you actually see the bug again).
   - What's still open (check the current code still reproduces it — if the user fixed
     something without closing the issue, close it with `state_reason: completed` and say
     so, don't leave a stale open issue sitting there).

4. **Read `CLAUDE.md`** for documented intent/architecture — some things that look like
   bugs are documented as intentional (e.g. code disabled pending a planned redesign,
   fields deliberately left unset for a future feature). Don't file those as fresh bugs;
   if worth recording at all, they belong as context inside a relevant existing issue.

5. **Analyze for new findings.** Concretely useful categories, roughly in order of value:
   - Logic bugs found by reading (mismatched variable resets, dead code after `return`/an
     unconditional loop, inverted or short-circuited conditions, a param that's overwritten
     before use, global state that's written but never read back by anything).
   - Cross-function interactions that only show up when you trace a variable across
     multiple files (the highest-value findings usually live here — e.g. one command
     bumping a global that another command's assumptions depend on staying at its default).
   - Stub/incomplete features (empty function bodies already wired into a pipeline, menus
     built with zero real content, a collected-but-never-consumed data structure).
   - Suggestions that fit the existing architecture (name what pattern already in the repo
     the suggestion would reuse, not a new subsystem).
   - Low-confidence oddities (an action/pattern not documented anywhere you can check,
     used in exactly one place) — these are worth surfacing but must be **written up
     honestly as unconfirmed**, not asserted as bugs. It's fine to fetch a docs page
     (`WebFetch` the beta or old Terracotta docs) to raise confidence before filing; if the
     docs don't cover it either, say so in the issue rather than guessing.
   - Don't flag something as a bug just because a pattern looks unusual — check whether
     it's already covered by an existing closed issue (i.e. was already fixed this way on
     purpose) before assuming it's new.

6. **Do not use the standalone compiler to "verify the project"** — per CLAUDE.md, it only
   confirms the code compiles, which it already does; that tells you nothing about logic
   bugs. The compiler is only useful for a narrow, specific question about ambiguous
   syntax/semantics (operator precedence, variable scoping rules, whether a bare-expression
   statement mutates its receiver) — compile a minimal repro in the scratchpad directory and
   decode the DiamondFire block JSON if and only if reading the code truly can't settle it.

7. **File new issues** per `github-issue-format` conventions. Batch independent issues as
   parallel tool calls. Reread each one before filing to make sure the file:line references
   and quoted code are copy-pasted from what you actually just read, not reconstructed from
   memory.

8. **Reconcile stale issues**: update the body of any open issue whose described state no
   longer matches the code (e.g. a folder-structure proposal filed against paths that have
   since moved) rather than leaving it to rot, and close anything that's actually been fixed.

9. **Fix stale inline doc comments and CLAUDE.md references directly** (not as GitHub
   issues — these are yours to fix, not the user's backlog) wherever this review turns up
   documentation that now contradicts the code it's describing. This includes doc comments
   left by a past pass of this same skill.

10. **Report a short summary** at the end: new issues filed (with numbers/links), issues
    closed or updated (with why), and any doc/comment fixes made along the way. Don't leave
    the user to go re-derive what happened from the GitHub UI.

## What NOT to do

- Don't recreate a `CLAUDE-BUGS.md`-style tracking file — GitHub issues are the single
  source of truth now.
- Don't re-file something already tracked, open or closed, without checking first.
- Don't apply code fixes for the bugs you find unless the user separately asks for that —
  this skill's job is finding and filing, not fixing (the user has been fixing most of
  these themselves and closing the issues once done).
- Don't trust a folder path, a "this file is empty" claim, or a "this is broken" claim from
  an old doc comment without confirming it against the file as it exists right now.
