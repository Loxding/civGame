# Bug / Cleanup / Structure Review

Compiled by reading every `.tc` file under `src/` and, for anything where Terracotta's
behavior wasn't obvious from the docs, compiling minimal repros with the local
`1.0.0-beta.7` compiler and inspecting the decoded DiamondFire block JSON (see the
`terracotta-lang` skill's "Step 2.5"). Findings that were compile-verified are marked
**[verified]**; the rest are read-through logic bugs that don't need a running server to see.

---

## 1. Player-count-based map growth — currently a no-op, but this is by design (planned refactor)

**Per the project owner: this is known and intentional, not an oversight.** The
player-count-driven growth trigger is being redesigned and won't keep its current shape,
which is exactly why it's commented out rather than wired up to something. Recording the
current state here anyway so it's clear what's stubbed vs. working while that refactor is
pending, and so nothing below gets "fixed" back into the old design by mistake.

- **`safeDistance` is never updated after startup today.** [vars/onLoad.tc](../src/vars/onLoad.tc)
  sets `global safeDistance: num = MAP_INCREASE;` (line 10, i.e. `25`) once, and that's
  currently the *only* assignment to it anywhere in `src/` outside the commented-out block
  below. `safeDistance` is what every worldgen/boundary function (`getBounds`, `withinArea`,
  `outOfMap`, `move.tc`, `terrainGen`) uses as "the current radius of the playable map" — so
  until the new trigger lands, the map stays fixed at a 25-block radius regardless of
  player count.
- **The old trigger shape, kept commented out on purpose:** [vars/onLoad.tc:97-103](../src/vars/onLoad.tc#L97-L103):
  ```terracotta
  /*
  wait(1);
  if (maxPlayerCount < game.playerCount || var.exists(line "override")) {
    if !(var.exists(line "override")) {maxPlayerCount = game.playerCount;}
    global safeDistance: num = MAP_INCREASE * maxPlayerCount;
    call "terrainGen-beta"(...);
  } */
  ```
  This also calls `"terrainGen-beta"`, a function name that no longer exists anywhere in
  the repo (superseded by `terrainGen()` in [worldgen/terrainGen.tc](../src/worldgen/terrainGen.tc),
  which already folds in `genMap`/`genOres`/`genTrees`/`genFoliage`) — another sign this
  block is a leftover from the pre-refactor design, not something to just re-enable as-is.
- **`@increasemapsize` ([cmds/max/map.tc:12-15](../src/cmds/max/map.tc#L12-L15)) is a no-op
  today for the same reason** — it bumps `maxPlayerCount` and starts `onJoin(1)`, banking on
  the commented-out block above to act on the override. Will need to be re-pointed at
  whatever the new trigger mechanism ends up being.
- **`generated_with_player_count`** (set in [vars/onLoad.tc:7](../src/vars/onLoad.tc#L7),
  [cmds/max/map.tc:2](../src/cmds/max/map.tc#L2), [worldgen/terrainGen.tc:29](../src/worldgen/terrainGen.tc#L29))
  is written but never read anywhere yet — looks like it was meant to gate "don't
  regenerate for a player count already grown to." Worth deciding whether the new trigger
  design still wants this, or replaces it with something else.

**What's already reusable once the new trigger is designed:** `terrainGen()` and
`withinArea()` (both in `worldgen/terrainGen.tc`) already do the actual incremental-growth
work correctly — `withinArea()` takes a player count and returns whether a location is in
the newly-grown ring vs. already generated. Whatever the new trigger mechanism is, it likely
just needs to update `safeDistance` and call `terrainGen(...)` directly (the way
`@regenmap` already does), rather than routing through `onJoin`/`terrainGen-beta`.

---

## 2. `@settings` has no matching dispatch target — will error if run

`commandRunner` always dispatches by exact, case-sensitive name: it lowercases the typed/
tagged command word and does `call "%var(command)"(commandArguments)`.
[cmds/commandParcer.tc](../src/cmds/commandParcer.tc)'s `commands` table registers
**`@settings`** (line 50, aliases `!`, `setting`, `shelp`, permLvl 0 — available to every
player), but [cmds/default/settings.tc](../src/cmds/default/settings.tc) is **completely
empty**, and `grep -rn "function settings"` over all of `src/` finds nothing at all. This is
a dynamic call (`call "%var(command)"(...)`) to a function that doesn't exist — not one of
the intentionally-external dynamic calls documented in CLAUDE.md.

**Fix:** implement `function settings(args: list[str])`, or remove the command entry until
it exists.

~~`@clearmap` had the same class of bug~~ — **fixed.** It was registered (permLvl 4) with no
`function clearmap(...)`; the real implementation was `function clearMap()` (capital M) in
[worldgen/clearMap.tc](../src/worldgen/clearMap.tc), which the lowercased dispatch could
never reach. Resolved with a thin wrapper in [cmds/max/map.tc](../src/cmds/max/map.tc):
```terracotta
function clearmap() {
  call clearMap();
}
```

---

## 3. Clicking *any* menu item is broken (commandRunner ignores its own `command` param)

[cmds/commandParcer.tc:95-96](../src/cmds/commandParcer.tc#L95-L96):
```terracotta
function commandRunner(command: str, playerUUID: str, commandArguments: list[str], permLvl?: num) {
  command = commandArguments[1].setCase(case="lowercase");
```
The very first line throws away the `command` argument and recomputes it from
`commandArguments[1]`. That's fine for the normal chat-command path
([playerevents/command.tc](../src/playerevents/command.tc)), where `commandArguments[1]` is
already the typed command word. But [playerevents/clickMenuSlot.tc:5](../src/playerevents/clickMenuSlot.tc#L5)
— the **single shared handler for every inventory menu in the project** (commands list,
`@doctor`, `@gamemode`, the emergency quit screen) — calls it as:
```terracotta
commandRunner(command, player.uuid, [], getPermissions());
```
passing an **empty list** for `commandArguments`. `commandRunner` immediately tries to read
`commandArguments[1]` off that empty list, discarding the real command name that was just
read off the clicked item's tag. Whatever DF does with an out-of-range list index here (empty
string, `0`, or a hard stop), the actual clicked command is never used — so no menu button
in the game currently does what it's supposed to.

**Fix (root cause, one-line):** stop overwriting the parameter — the caller already lower-cased-or-not
matters less than actually using it:
```terracotta
function commandRunner(command: str, playerUUID: str, commandArguments: list[str], permLvl?: num) {
  command = command.setCase(case="lowercase");
```
This keeps working for the chat path (`event.command` and `event.commandArguments[1]` are the
same value there) and fixes the menu path without needing every caller to fabricate a fake
args list.

---

## 4. `getBounds()`'s distance clamp does nothing **[verified]**

[worldgen/getBounds.tc:3](../src/worldgen/getBounds.tc#L3):
```terracotta
function getBounds(CENTER: loc, DISTANCE: num): loc, loc {
  line DISTANCE.clamp(0, 499);
```
This reads as "clamp `DISTANCE` to [0, 499]," but it's a bare expression statement, not an
assignment. I compiled this exact pattern and decoded the output: the compiler emits a
`ClampNumber` action whose result is written to a **throwaway temp variable**
(`@__TC_TMP_0`), while `DISTANCE` itself is left untouched. Every following use of `DISTANCE`
in the function uses the original, unclamped value — the clamp is entirely cosmetic.

**Fix:**
```terracotta
DISTANCE = DISTANCE.clamp(0, 499);
```

---

## 5. Dead code after `return` in `refreshNameTag()` **[verified pattern]**

[misc/nametags/spawnTag.tc:42-57](../src/misc/nametags/spawnTag.tc#L42-L57):
```terracotta
function refreshNameTag(text: str): str {
  ...
  return text
    .replace("{gradient}", ...)
    .replace("{icon_before}", ...)
    .replace("{icon_after}", ...);

  if !(global "%uuid_ICON_AFTER" == "") {
    player.setChatTag(txt.parseExpression(global "%uuid_ICON_AFTER"));
  } else {
    player.setChatTag(txt.parseExpression(global "%uuid_ICON_BEFORE"));
  }
}
```
Everything after the `return` is unreachable — DF/Terracotta doesn't warn on this the way a
typical linter would. No visible symptom today, because no rank currently sets
`%uuid_ICON_AFTER` (getRank.tc only ever sets `ICON_BEFORE`/`COLOR_1`) — **per the project
owner, `ICON_AFTER` + `COLOR_2` are reserved for a planned leaderboard feature**: top-ranked
players are meant to get a trailing icon (and matching second gradient color) once a
leaderboard exists to source the ranking from. That makes this dead block a **blocker for
that feature**, not just cosmetic cleanup — it's the only place that would ever apply
`ICON_AFTER` as the chat tag, so it needs fixing before/while that leaderboard work lands.

**Fix:** move the chat-tag logic before the `return`, e.g.:
```terracotta
function refreshNameTag(text: str): str {
  line gr1: str = global "%uuid_COLOR_1";
  line gr2: str = global "%uuid_COLOR_2";

  if !(global "%uuid_ICON_AFTER" == "") {
    player.setChatTag(txt.parseExpression(global "%uuid_ICON_AFTER"));
  } else {
    player.setChatTag(txt.parseExpression(global "%uuid_ICON_BEFORE"));
  }

  return text
    .replace("{gradient}", "<gradient:" + gr1 + ":" + gr2 + ">")
    .replace("{icon_before}", global "%uuid_ICON_BEFORE")
    .replace("{icon_after}", global "%uuid_ICON_AFTER");
}
```

---

## 6. Dead code after an unconditional infinite loop in `dayNightCycle()`

[misc/daylightcycle/daylightCycle.tc:1-25](../src/misc/daylightcycle/daylightCycle.tc):
```terracotta
process dayNightCycle() {
  declare global time: num = 900;
  repeat {
    ...
  }

  player.setBossBar(s"", 1, 1, 4, color="White", skyEffect="Create fog");
  player.setFogDistance(2);
}
```
`repeat { }` with no count and no `break` inside never exits, so the trailing
`setBossBar`/`setFogDistance` calls can never run. Given CLAUDE.md describes join as
"fog effect via a slot-4 boss bar," these two lines look like they were meant to **clear**
that join-time fog boss bar once the day/night cycle takes over — instead they're inert.
Also worth double-checking: this process is `start`ed once globally
([vars/onLoad.tc:81](../src/vars/onLoad.tc#L81)) with no per-player context, so `player.*`
calls here are targeting whichever "default" player context exists at that moment, not
"every player" — even if reachable this probably wants `allPlayers.*` to match the rest of
the function.

**Fix:** move that fog-clearing logic to wherever it's actually meant to run (e.g. right
after terrain becomes ready in `join.tc`, using `allPlayers`/`selected` instead of a bare
`player` inside a global process), and delete it from after the infinite loop.

---

## 7. Proximity chat doesn't actually restrict who receives the message

[playerevents/chat.tc](../src/playerevents/chat.tc):
```terracotta
playerevent chat {
  event.cancel();
  if (allPlayers.isNearLocation(player.location, 50, shape="Sphere")) {
    allPlayers.sendMessage(...);
  }
}
```
Per `project_patterns.md`, `isNearLocation` run against a *condition* target checks that
target against a location — but here the target is `allPlayers` (which always includes the
sender, who is trivially 0 blocks from their own `player.location`). So this `if` is either
an effective no-op (true whenever *any* player, including the sender, is within 50 blocks —
i.e. always true) or requires *every* player be within 50 blocks depending on DF's default
AND/OR selection mode for a multi-target condition — neither reading makes it a real
50-block-radius local chat. And even if the condition were fixed, the body still calls
`allPlayers.sendMessage(...)`, broadcasting globally regardless.

**Fix**, if the intent is local/proximity chat:
```terracotta
playerevent chat {
  event.cancel();
  select playersByCondition(player.isNearLocation(event.location, 50, shape="Sphere"));
  selected.sendMessage(txt.parseExpression(...) + event.message);
  select reset;
}
```
If global chat was actually intended (the 50-block check being vestigial from an earlier
design), just delete the `if` and send to `allPlayers` unconditionally.

---

## 8. Minor logic/text nits

- **Quit-screen death count is off by one in the message text.** [playerevents/respawn.tc:16-19](../src/playerevents/respawn.tc#L16-L19)
  triggers `showQuitScreen()` at `>= 4` deaths in 20s (matches CLAUDE.md's documented "4 in
  20s"), but the notice text says *"You have died **five or more** times in the last 20
  seconds"* ([playerevents/respawn.tc:35](../src/playerevents/respawn.tc#L35)). Either the
  threshold or the copy is wrong — pick one and match it.
- **Stray `!` makes a cooldown-icon guard always true.** [cmds/default/helpful.tc:29](../src/cmds/default/helpful.tc#L29):
  ```terracotta
  if (!global "%var(resetVar)_icon" != i2 && global "%var(resetVar)" <= (seconds * 0.5)) {...}
  ```
  I compile-verified that `!` binds tighter than `!=` in this language (`!a != b` parses as
  `(!a) != b`, not `!(a != b)`), so this evaluates `(!icon)` (a string coerced through the
  "bare value means `!= 0`" rule, then negated) against `i2` — a numeric-vs-color-string
  comparison that's always true. It happens to be harmless here (worst case the icon gets
  redundantly reassigned every second instead of once), but it's not doing what it reads like
  it's doing. Simplify to `global "%var(resetVar)_icon" != i2 && ...`.

---

## 9. Stub / incomplete features (not bugs, but worth tracking so they aren't mistaken for finished work)

- **`@help` shows an empty menu.** [cmds/default/help.tc](../src/cmds/default/help.tc) opens
  a 27-slot menu filled entirely with `blank_slot` filler and never populates any real content.
  Meanwhile [items/helpMenu.tcil](../items/helpMenu.tcil) exists and is **never referenced
  anywhere in `src/`** (`grep -rn "helpMenu" src` finds nothing) — the item library for this
  screen was built but never wired up.
- **`vip` command opens a blank menu.** [playerevents/viewVIPPerks.tc](../src/playerevents/viewVIPPerks.tc):
  `player.showInventoryMenu();` is called with zero item arguments, so `@vip` opens an empty
  9-slot inventory with no perks shown.
- **`genCaves()` is a no-op stub** ([worldgen/terrainGen.tc:159-161](../src/worldgen/terrainGen.tc#L159-L161))
  that's already wired into the generation pipeline (`terrainGen()` calls it every run) — it's
  just an empty function body, so no caves ever generate.
- **`diedDueToStupid()` ([player/outOfMap.tc:9-19](../src/player/outOfMap.tc#L9-L19)) is never
  called from anywhere** (confirmed by project-wide grep). It looks like the "drop your
  inventory and eject it skyward when you fall out of the map" companion to `outOfMap()`
  (which just damages/kills the player) — currently only the kill half of that behavior exists.
- **Two empty event files sit in the tree with no content**: [playerevents/breakBlock.tc](../src/playerevents/breakBlock.tc)
  and [entityevents/move.tc](../src/entityevents/move.tc). Neither declares its event block at
  all. If nothing needs to hook these yet, consider deleting them rather than leaving
  zero-byte placeholders — right now there's no way to tell "intentionally not needed" from
  "forgotten," and CLAUDE.md's "exactly one entry point per event type" rule means leaving
  them empty currently but present costs nothing functionally, just clarity.

---

## 10. Suggested new features that fit naturally here

- **Wire `@help` to `items/helpMenu.tcil`** — the asset already exists; this is a matter of
  building the menu items from that library the same way `commands()` builds the commands
  menu from the `commands` dict, rather than a new subsystem.
- **A `@doctor`-style "growth status" readout for admins** (`@mapstatus` or folded into
  `@increasemapsize` with no args) that prints `safeDistance` and whatever state the new
  growth trigger ends up tracking — worth keeping in mind while designing that refactor
  (§1), since right now there's no way to see the current map radius without reading source.
- **Actually finish `genCaves()`** using the same `num.getGradientNoise` pattern already
  established in `generateColumn()` (3D noise, carve air below a threshold) — the pipeline
  slot and the noise-parameter idiom are already there, it just needs a body.

---

# Folder structure

The current tree groups files by a mix of "kind of DF hook" (`playerevents/`, `entityevents/`,
`gameevents/`) and loose topic (`misc/`, `player/`), and `misc/` in particular has become a
catch-all for six unrelated subsystems that are each substantial enough to stand on their own
(nametags, tab list, day/night cycle, health indicators, camera/chunk-loading, font text). That
makes it hard to find things by feature — e.g. everything to do with "how a player looks/is
represented to others" is split across `misc/nametags/`, `misc/tablist/`, `misc/healthindicators/`,
`player/`, and `playerevents/join.tc`.

Two structural problems specifically, then a proposal:

1. **`cmds/{default,special,max,dev}` names its tiers by vibe, not by the permission model
   that actually governs them.** `getPermissions()` computes levels from named DF permission
   checks (`Whitelisted`, `Developer or builder`, `Builder`, `Developer`), but the folder names
   (`default`/`special`/`max`/`dev`) don't map onto those in an obvious or consistent order —
   e.g. `special/` (permLvl 1) sits below `dev/` (permLvl 2) alphabetically and semantically
   despite "special" reading as more privileged than "dev" at a glance.
2. **`misc/` hides real subsystems.** Six independent, non-trivial systems live one level
   under a folder whose name promises nothing about what's inside.

Proposed layout (same files, reorganized; nothing here requires code changes beyond updating
any relative doc links, since Terracotta projects compile every `.tc` file regardless of path):

```
src/
  gameevents/
    startup.tc

  vars/
    onLoad.tc

  cmds/
    commandParcer.tc
    public/          # permLvl 0            (was default/)
      commands.tc, help.tc, helpful.tc, leave.tc, settings.tc
    builder/         # permLvl 1-2          (was special/ + dev/)
      admin.tc, gamemode.tc, spawnmobs.tc, testMap.tc, time.tc
    developer/       # permLvl 3-4          (was max/)
      map.tc, delMapVar.tc

  playerevents/      # unchanged — this grouping (by DF hook) already works well
    breakBlock.tc, chat.tc, clickMenuSlot.tc, closemenu.tc, command.tc,
    damage.tc, death.tc, join.tc, leave.tc, move.tc, placeBlock.tc,
    respawn.tc, sneak.tc, viewVIPPerks.tc

  entityevents/
    move.tc

  worldgen/          # absorbs the world-facing half of misc/
    getBounds.tc, clearMap.tc, genFloor.tc, genWalls.tc, terrainGen.tc
    daylightCycle.tc     # was misc/daylightcycle/
    loadChunks.tc        # was misc/camera/

  player/            # everything about a player's identity/lifecycle/HUD
    lifecycle/
      distributePlayers.tc, outOfMap.tc, checkVIP.tc
    nametags/            # was misc/nametags/
      getRank.tc, spawnTag.tc, returntoplayer.tc
    tablist/             # was misc/tablist/
      createtab.tc, tabupdate.tc
    healthindicators/    # was misc/healthindicators/
      indicators.tc

  entity/
    spawn.tc           # spawnMobs/spawnHostileMobs — consider renaming to mobs.tc

  text/                # was misc/text/ — promoted since it's used project-wide, not "misc"
    fontChanger.tc
```

Other small conventions worth picking one way and applying everywhere while you're moving
files:
- **Filename casing.** Mostly camelCase (`getBounds.tc`, `delMapVar.tc`) but a few all-lowercase
  outliers (`createtab.tc`, `tabupdate.tc`, `loadchunks.tc`'s folder). Pick camelCase-matching-
  the-primary-function-name (already the majority convention) and rename the rest.
- **`commandParcer.tc` is a typo** for "Parser" — cosmetic, but you'll be touching this file's
  path anyway if you restructure `cmds/`, so it's a free fix.
- **One feature, one file, where reasonable.** `helpful.tc` currently holds six unrelated
  commands (`die`, `heal`, `feed`, `saturate`, `doctor`, `all`) plus two shared cooldown
  processes. That's fine size-wise, but the name doesn't hint at "healing/cooldown commands" —
  consider `restoreCommands.tc` or splitting the two generic `resetVarTimer`/`countDownVarTimer`
  processes out into a shared cooldown utility file, since CLAUDE.md documents them as a
  generic pattern other commands are expected to reuse.
