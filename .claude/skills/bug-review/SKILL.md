---
name: bug-review
description: Full source review of this Terracotta project. Every run does four things — files new bugs as GitHub issues, files enhancement suggestions, updates or closes the existing issues against the current code, and fixes stale code comments while adding missing ones. Use whenever the user asks to (re)review the codebase for bugs, wants fresh findings filed to GitHub, asks to redo a past bug-hunt pass now that the code has changed, or asks for the issues or the code's comments to be brought up to date.
---

# Full-repo review → GitHub issues + up-to-date comments

This project tracks known bugs and suggestions as GitHub issues on `Loxding/civGame`, not
as a markdown file in the repo. This skill is the repeatable procedure for a review pass:
read the actual current source (never trust a past summary of it — the user edits code
between runs, sometimes substantially, and has committed *during* a run), reconcile it
against what's already on GitHub, and leave both the issue tracker and the code's own
comments describing the code as it is now.

**Load `github-issue-format` alongside this one** — it has the title/label/body
conventions every issue filed here must follow. This skill is the "go find things"
procedure; that one is the "how to write them up" reference.

## Every run delivers all four outputs

None of these is optional. A run that skips one isn't finished, and the final summary
reports on each — if one came up empty, say so and why.

| # | Output | Where it goes |
|---|---|---|
| 1 | **Bugs** — defects in the current code | new `bug` issues |
| 2 | **Enhancements** — suggestions that fit the existing architecture | new `enhancement` issues |
| 3 | **Old issues updated** — every open issue checked against the current code | closes, rewritten bodies/titles, comments |
| 4 | **Comments** — stale doc comments fixed, missing ones added, `BUG:` notes kept in step with the issues | the `.tc` files and `CLAUDE.md`, as uncommitted local edits |

## Procedure

1. **Check git state.** `git status` and `git log --oneline -15`. Note uncommitted work
   (don't overwrite it) and the commits since the last review pass (the newest `[Claude]`
   issues' dates roughly mark it). Those commits' diffs are where new bugs and newly fixed
   old ones most likely are. Re-check `git status`/HEAD right before editing any file.

2. **Invoke the `terracotta-lang` skill.** Claude has no training data on this language;
   don't guess at syntax or semantics. Its `references/project_patterns.md` was written
   from this repo, and its `actiondump.json`/`diamondfire_actions.md` settle what a
   DiamondFire action or tag really does (e.g. Kick only removes a player from the *plot*;
   Start Process's `With no targets` leaves the process with no default player).

3. **Read every `.tc` file under `src/` fresh, in full.** `Glob` `src/**/*.tc` first — the
   directory structure itself changes between runs. Don't rely on descriptions from an
   earlier conversation or on the doc comments already in a file: they go stale the moment
   the code changes under them, and that has happened repeatedly, including to comments
   written by past passes of this skill.

4. **Pull every GitHub issue, open and closed, before analyzing.** `list_issues` with no
   state filter. Ask for `number,title,state,labels,updated_at` first, then the bodies of
   the open ones. (A full-body listing can overflow the tool result and be saved to a file;
   split it per issue with a script and read every one.) **Read the comments** on anything
   updated recently or whose state looks off: later analysis, verification and the user's
   own notes often live in comments, not the body. You need to know:
   - what's already tracked (don't re-file it);
   - what's closed as fixed (confirm the fix is still in the code, but don't re-litigate
     unless you actually see the bug again);
   - what's still open, and whether the current code still reproduces it.

5. **Read `CLAUDE.md`** for documented intent. Things documented as intentional or planned
   aren't fresh bugs; if worth recording at all, fold them into a related issue as context.

6. **Bug pass (output 1).** Roughly in order of value:
   - Logic bugs found by reading: mismatched resets, dead code after `return` or an
     unconditional loop, inverted or short-circuited conditions, a param overwritten before
     use, state that's written but never read, or read but never written.
   - Cross-function interactions only visible by tracing a variable or a *target* across
     files; the best findings usually live here. Traps this project has hit: text codes like
     `%uuid`/`%default` resolve against the thread's **default** player, never the active
     selection; a process started `targetMode="With no targets"` has **no** default player,
     so anything defaulting to `default.uuid` quietly acts on nobody; a helper that leaves a
     selection active redirects the caller's next bare `player.*` call.
   - Side effects of recent fixes. Re-read the diff of every commit since the last pass: a
     fix for one issue is a common source of the next.
   - Stub or incomplete features already wired into a pipeline.
   - Low-confidence oddities: surface them, but **write them up honestly as unconfirmed**,
     with an in-game check the user can run. Query the actiondump or fetch the Terracotta
     docs to raise confidence first; if nothing covers it, say so.
   - Don't flag a pattern just because it looks unusual. Check closed issues first; it may
     have been settled on purpose.

7. **Enhancement pass (output 2).** Always look, and file at least one well-grounded
   suggestion whenever anything fits. Good sources:
   - data that's collected but never consumed (a table field nothing reads, a loaded glyph
     set nothing renders);
   - hand-written repetition that a loop or a named constant would make safer to tune;
   - UX gaps the code makes visible (state admins can't see, a destructive action with no
     confirmation, a feature with no way to find it in-game);
   - proposals stranded in comments on issues you're about to close: carry them forward
     into their own issue.

   Each suggestion names the existing pattern it reuses (`notice()`, the `commands` table,
   `var.exists` run-once flags, `dayNightCycle()`'s clock, …) rather than a new subsystem.

8. **Don't use the standalone compiler to "verify the project".** It only confirms the code
   compiles, which it already does. Compile a minimal repro in the scratchpad (and decode
   the block JSON) only for a narrow syntax/semantics question the source can't settle.

9. **File the new issues (outputs 1 and 2)** per `github-issue-format`, as parallel tool
   calls. Reread each before filing: file:line references and quoted code must be copied
   from what you just read. File *before* the comment pass so the new comments can cite the
   real issue numbers.

10. **Update the old issues (output 3).** For every open issue:
    - **Fixed:** comment with the commit (and file:line) that fixed it, then close with
      `state_reason: completed`. If the fix caused a side effect, still close the original
      once its reported symptom is gone, and file the side effect as a new issue that links
      back.
    - **Partly fixed or drifted:** rewrite the body, and the title if it no longer describes
      what's left, against the current code. Lead with `**Updated YYYY-MM-DD for <commit>:**`
      saying what changed, and refresh file:line references and quoted code while there.
      Don't leave an open issue whose text no longer matches the code.
    - **Still accurate:** leave it; don't churn issues just to bump line numbers.
    - **A closed issue whose bug is back:** reopen it or file anew, linking the old one.

11. **Comment pass (output 4).** Comments are yours to fix directly, not the user's
    backlog, but this pass is **comment-only**: never change code in it.
    - Fix every doc comment and `CLAUDE.md` statement the review showed to be wrong or
      stale: paths, numbers, "not referenced yet" claims, descriptions of old behaviour.
      That includes comments written by past passes of this skill.
    - Remove or rewrite `BUG:` notes whose bug is fixed. Add a short
      `BUG: … See GitHub issue #N.` note at the code of every bug filed this run. Update
      issue numbers in notes when issues are closed, split or superseded.
    - **Add doc comments where they're missing**: every `function`, `process`,
      `playerevent`/`entityevent`/`gameevent`, and every global declared in `varsOnLoad()`.
      `node .claude/skills/bug-review/scripts/find_undocumented.js` lists the gaps.
    - Match the house style: `/** … */` directly above the declaration with ` * `
      continuation lines, a one-line `/** … */` for params and globals, issues cited as
      "GitHub issue #N". Describe what the code does *now*, and never let a comment claim
      more than the code does.
    - Then run `node .claude/skills/bug-review/scripts/check_comment_edits.js`. It confirms
      every changed `.tc` file differs from `HEAD` only in comments and is already
      formatter-clean (`tools/format-tc.js`). Fix anything it reports. Leave the edits
      uncommitted unless the user asks for a commit.

12. **Report a summary organised by the four outputs:** new issues (numbers and links),
    issues closed or updated (and why), comment/`CLAUDE.md` fixes (which files, what was
    stale), plus anything that couldn't be verified from source and the in-game check that
    would settle it. Don't leave the user to re-derive it from the GitHub UI.

## What NOT to do

- Don't recreate a `CLAUDE-BUGS.md`-style tracking file. GitHub issues are the single
  source of truth.
- Don't re-file something already tracked, open or closed, without checking first.
- Don't fix the bugs you find unless the user separately asks. This skill finds, files and
  documents; the user has been fixing issues themselves and closing them once done. Comment
  edits are the only source changes it makes.
- Don't commit or push unless asked.
- Don't cite an issue number in a code comment unless you filed or read that issue this run.
- Don't trust a folder path, a "this file is empty"/"broken"/"not referenced anywhere"
  claim, or a number (radius, threshold, count) in an old comment without checking it
  against the current file.
