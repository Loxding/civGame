# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Terracotta project — Terracotta is a text-based language that compiles to DiamondFire (a Minecraft plot-based visual scripting game). This repo is a "civ game" plot: procedural terrain generation plus map-clearing utilities, driven by a single startup event.

**Always invoke the `terracotta-lang` skill before writing or debugging `.tc` code.** Claude has no training data on this language, and there are two incompatible syntax generations (old vs. current beta) — the skill's reference docs distinguish them and must be checked rather than guessed. `actiondump.json` in the repo root is the ground-truth dump of DiamondFire's own action names, rank requirements, and argument shapes (confirmed patch 8.9) — check it before assuming an action name or its constraints.

## Build / compile / run

There is no CLI build or test command — compilation and execution both happen through the DiamondFire plot itself:

- Compiling and sending code to the plot is done via the **"Compile Project" launch config** in [.vscode/launch.json](.vscode/launch.json) (Terracotta VS Code extension, `exportMode: sendToMinecraft`, targets `plotIds: [202029]`, `plotSize: 300`). Run this via VS Code's Run/Debug (F5), not a terminal command.
- There is no automated test suite. Verification happens by running the compiled template in-game and observing behavior (progress bars, boss bars, in-game chat/`print` output).
- `.terracotta/templateHash_*` is the compiler's own cache of per-function/event hashes (functions, processes, events) — it's generated output, not something to hand-edit.

## Architecture

Execution starts from a single DiamondFire game event and fans out into a few standalone functions:

- **[main.tc](main.tc)** — declares the two global corner variables (`Corner1`, `Corner2`, both `loc`) that define the plot's clearable/generatable bounding box. These are the only cross-file globals declared up front; other globals (e.g. `roofCount`, `waitBy`, `realWait`, `currentSeed`) are declared inline inside the functions that own them.
- **[startup.tc](startup.tc)** — the `gameevent startup` entry point. Sets `Corner1`/`Corner2` to the plot bounds, does one initial `clearMap()`, then loops 10x: generate terrain (`terrianGen`), wait, clear, wait — timing the loop into a `performance` list. Also has the `playerevent join` handler (forces spectator mode).
- **[terrianGen.tc](terrianGen.tc)** — procedural terrain generator. Walks a `grid(Corner1, Corner2)` of locations, computes a height via layered gradient noise (`num.getGradientNoise` with frequency/marbling/octaves/lacunarity/gain/warping/resonance/domain params — see the inline comments for what each knob does), and sets blocks accordingly. Self-throttles based on `game.cpuUsage`, dynamically adjusting its own wait interval (`realWait`) rather than running at a fixed rate — read this loop closely before changing timing/perf-related code elsewhere, since other code may assume its pacing.
- **[clearMap.tc](clearMap.tc)** — clears the plot's surface region. Iterates a 2D grid via nested `path()` loops (outer over one axis, inner over the other) and batches `game.writeTransaction()` calls per row before a single `game.applyTransaction()`.

### Known gotcha: DiamondFire's per-transaction block cap

`game.applyTransaction()` has a hard **1,000,000 block cap per transaction** (per the action dump). Any code that batches multiple `writeTransaction()` calls before applying — as `clearMap.tc` does per grid row — must keep the *cumulative* queued volume for all calls since the last `applyTransaction()` under that cap, or DiamondFire silently drops the overflow instead of erroring. When sizing loop steps (`spacing`) or the write region's thickness, compute the actual block volume (`stepX * stepZ * stepY`, per call and cumulative per apply) rather than assuming it fits.
