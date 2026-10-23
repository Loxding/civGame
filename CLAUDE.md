# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Terracotta project — Terracotta is a text-based language that compiles to DiamondFire (a Minecraft plot-scripting game). This plot is "Society Simulator" (a civ game, development build): procedural terrain, a chat-command framework with inventory-menu UIs, custom text-display nametags, tab-list formatting, and player lifecycle handling. Everything under `src/` compiles into one plot (`plotIds: [202029]`, `plotSize: 300`). The plot is a **Mega** plot — a 1000×1000 build area, which is why the map corners run `0..1000` — but launch.json's `plotSize` is the *code-space* tier the codeline splitter uses, and Massive, Mega and World all use `300`. The two numbers don't contradict each other.

**Always invoke the `terracotta-lang` skill before writing or debugging `.tc` code.** Claude has no training data on this language and there are two incompatible syntax generations. The skill's `references/project_patterns.md` was written *from this repo* — it documents the idioms below in depth and treats this code as ground truth, so read it rather than re-deriving conventions. `actiondump.json` in the repo root is an older DiamondFire action/rank/argument dump. The skill carries the current 8.13 copy, plus tables generated from the compiler that give every action's exact Terracotta name and tags, so use those instead.

## Known issues and suggestions

Tracked as GitHub issues on this repo (not a markdown file in the tree) — issues opened by
Claude are prefixed `[Claude]`, see the `github-issue-format` project skill for the
conventions used when filing or updating one, and `bug-review` for the skill that runs a
full source review and files/reconciles issues from it on request.

## Build / run / verify

There is no CLI build, lint, or test command.

- **Compile + send to the plot:** VS Code Run/Debug (F5) → the **"Compile Project"** launch config in [.vscode/launch.json](.vscode/launch.json) (`exportMode: sendToMinecraft`, auto-switches dev/play mode). Requires the `Owlfroggy.terracotta` extension and the Terracotta client mod.
- **Do not run the standalone compiler exe to "verify" this project** — the code already compiles clean, so it only prints success. Verification is behavioural, in-game (chat output, boss bars, menus). Compile-probing is only useful for scratch syntax experiments in a scratchpad directory.
- **Formatting:** `node tools/format-tc.js <file.tc> [...]` — an indentation/whitespace-only formatter (2-space indent, dedents closing brackets, collapses blank lines; deliberately grammar-unaware). It runs on save via `editor.formatOnSave` for `[terracotta]` files, wired to a local extension `local.civgame-tc-formatter`. The "Format All" task in [.vscode/tasks.json](.vscode/tasks.json) still lists the old root-level file names and is stale.
- `.terracotta/` is the compiler's per-plot hash cache and is gitignored — never hand-edit it.

## Architecture

### Entry points and startup order

There is exactly one game-event entry point, [src/events/gameevents/startup.tc](src/events/gameevents/startup.tc). Order matters and other code depends on it:

1. `varsOnLoad()` ([src/vars/onLoad.tc](src/vars/onLoad.tc)) — **the single place every project-wide global is declared and initialized** (`declare global X: type = value;` inside the function body). Map corners/centre, `safeDistance`, `currentSeed`, the growth state (`genCount`, `Generating`), `COOLDOWN_ICONS`, `indicatorColors`, then `loadIcons()`, `createTabList()`, and `start dayNightCycle()`. Add new globals here, not inline.
2. `commandList()` + `textColors()` ([src/cmds/commandParcer.tc](src/cmds/commandParcer.tc)) — builds the command table and colour palettes.

Startup **does not generate terrain** (it did until 69f8efd). Generation is driven from joins: per-player initialization is `process onJoin` (same file), which declares the `"%uuid_…"` globals (cooldowns, icon states, quit-screen flags), calls `getRank()`, then starts `maxPlayers()`, the map-growth ladder (see World generation below), as a process with `targetMode="With no targets"`, so nothing inside it has a default player (`default.uuid`-based helpers like `spawnPlayer()` act on nobody there, which is why its post-regen re-spawn loops over `game.plotPlayerUUIDs` and passes each UUID). Because `genCount` is an unsaved global, the first join after every plot restart regenerates the map from scratch unless `@disablerg` has set `saved regenerateMapOnJoin = 1`.

**The readiness gate is `global Generating`**: `terrainGen()` holds it at `1` for its whole body, and `dayNightCycle()` and `maxPlayers()` wait while it's `1`. `playerevent join` and `respawn` only wait while `Generating == 1 && genCount < 1`, i.e. during the first full regen after a restart (since ff03aac; that also lets them spawn into a growth ring or an `@regenmap` wipe that's still building, GitHub issue #65). Anything that must not run against a half-built world should wait on it too. The wall and sky-clear processes a full regen starts keep running after it drops back to `0`. (The old `terrainGenerated`/`saved testFloor` flags are gone; `@delmapvar` still purges `testFloor` but is a no-op now.)

### Command framework (`src/cmds/`)

`commandParcer.tc` is a table-driven router, and every user-facing feature hangs off it:

- `commands` is a `dict[dict[any]]` keyed by command name; each entry has `permLvl`, `description`, `atlases` (aliases), optional `args`, `icon` (an `item`), and optional `pos` (fixed menu slot). **Aliases are generated** — `commandList()` iterates a *copy* and inserts `{"pointer": "true", "pointsTo": key}` entries for each alias. Add a command by adding one dict entry and one function of the same name; nothing else needs wiring.
- Dispatch is dynamic: `call "%var(command)"(commandArguments)`. The command name *is* the function name, so command functions live anywhere under `src/cmds/{default,special,max,dev}/` (grouped roughly by required `permLvl`). Names with special characters are quoted: `function "@heal"(args: list[str])` — the `@`-prefixed variants act on *another* player (`select playersByName(args[2])`).
- Permission levels are numeric and summed from `player.hasPlotPermission(...)`: `0` player, `+0.1` whitelisted, `1` dev-or-builder, `2` builder, `3` developer, `4` all. `validateCommand()` compares against the entry's `permLvl`.
- `event.commandArguments[1]` is the command word itself; real arguments start at `[2]`. Players type commands with `@`, not `/`.
- `notice(txt, colorIndex)` is the standard player-facing message helper (colour from `noticeColors`).

### Menus = items with tags

All inventory menus (commands list, `@doctor`, `@gamemode`, the emergency quit screen) follow one pattern: build items from the `commands` table's `icon`, `.setTag("command", name)`, show with `player.showInventoryMenu(...)`, and let the **single** `playerevent clickMenuSlot` handler ([src/events/playerevents/inventory/clickMenuSlot.tc](src/events/playerevents/inventory/clickMenuSlot.tc)) read the tag and feed it back into `commandRunner`. Shop entries use a second tag, `realitemtobuy`, which the same handler passes to `index()` (see Shops below). Filler slots use `litem("menuItems", "blank_slot")`. A live-updating menu (`doctor()`) loops on `player.openInventoryTitle == menuName`. `playerevent closeInventory` is a state machine keyed on `global "%uuid-emergencyQuitScreen"`.

### Item libraries (`items/*.tcil`)

Complex-NBT items referenced as `litem("<library id>", "<name>")` come from the JSON files in [items/](items/) — e.g. `menuItems`, `menuOpenerItems`, `commandItems`, `helpMenu`, `vipMenu`, `mobItems`, `icons`. These are managed in-game/by the extension; don't hand-write NBT into `.tc` files.

### World generation (`src/subjects/game/worldgen/`)

`terrainGen(playerCount, withinCount?)` (in [terrainGen.tc](src/subjects/game/worldgen/terrainGen.tc)) is the live generator, called by `maxPlayers()` and `@regenmap`. (Older revisions of this doc referred to a separate `"terrainGen-beta"` file as the live generator — that file no longer exists; don't go looking for it.) Its first argument is a growth **step**, not a head count: it sets `safeDistance = MAP_INCREASE * step` (step 0 counts as 1, i.e. 25 blocks).

- **Step 0 = full regen:** removes tagged mobs → `clearMap()` + `genFloor()` → generate the whole circle → reset `TIME` → `start genWalls()` and `start clearMap()` (the process overload that clears the sky, Y 50–255).
- **Any other step = grow one ring:** `withinCount` is the previous step, and `withinArea()` skips everything inside `MAP_INCREASE * withinCount`, so only the new outer ring is filled.

Pipeline for both: `getBounds()` turns centre + `safeDistance` into `PlaySpaceCorner1/2` → `genMap()` (gradient-noise height map per column, `generateColumn()` holds the noise knobs with comments) → `genOres()` → `genTrees()` → `genFoliage()` → `genCaves()` (an empty stub).

`maxPlayers()` ([src/vars/onLoad.tc](src/vars/onLoad.tc)) is the trigger. It runs a step-0 regen whenever `genCount == 0` (i.e. the first join after a restart), then grows one 25-block ring per step: step `k + 1` once `game.playerCount` reaches `2k` (2, 4, 6 … 24 players), up to step 13, radius 325 (still inside `getBounds()`' unclamped 499 limit). `@increasemap <n>` runs the same check with `n` standing in for the player count, and `@disablerg`/`@enablerg` switch the whole thing off and on (`saved regenerateMapOnJoin`, where `1` means off). Open problems with it are tracked on GitHub.

Two constraints every worldgen loop honours:
- **Yield manually.** Every `grid()`/`path()` walk carries a counted budget (`count++; if (count >= N) { wait(1); count = 0; }`), charging expensive iterations more. Without this DiamondFire's LagSlayer kills the thread.
- **`game.applyTransaction()` is asynchronous.** Batch `writeTransaction()` per row, apply once, then `doClearWait()` (`while (game.activeBlockTransactions > 0) wait(1);`) before the next row and after the last. `endIfPlaingDone()` is a helper that `break`s the *caller's* loop when transactions finish.

Transactions have a documented 1,000,000-block cap **per call**; an in-game test showed two ~520k writes before one apply both landed, so the cap is not cumulative across calls — but size a single `writeTransaction` region (`stepX * stepZ * stepY`) under it.

### Player lifecycle and nametags

`join` → `start onJoin` (which also runs the map-growth check a second later), tab update, spectator (held there only while the first regen after a restart runs), `spawnPlayer()` (random point in the safe circle, raised to open air), `playerSettings()`, `start joinNameTags`. `leave` saves the inventory; `join` restores it. `move`/`placeBlock` enforce the map boundary (`outOfMap()`, `breakPlacedBlock`); `move` skips all of it while the global `DEBUG_CAMERA` exists, which `@loadchunkswplayer` sets. `onJoin` also declares the player's `"%uuid_skills"` dict and starts their `XPCheck()` level-up loop (see Skills below). `respawn` counts recent deaths (`diedRecently`) and shows the quit screen after 4 in 20s.

Nametags ([src/subjects/player/nametags/](src/subjects/player/nametags/)) are text-display entities that `ride` the player, identified purely by entity tags (`ownerPlayer` = uuid, `nameTag` = index) and re-selected with `entitiesByCondition`. Their style comes from per-player globals `"%uuid_COLOR_1/2"`, `"%uuid_ICON_BEFORE/AFTER"` set by `getRank()` (plot permission tiers, VIP, and a sponsor tier for UUIDs in the global `sponsors` list, which nothing fills yet, GitHub issue #94); the same globals drive chat formatting and the tab list, so rank appearance is changed in `getRank()`. The exception is `@credits`, whose badge list copies the rank icons by hand (GitHub issue #90). Sneak/unsneak shrink the tag into a `<head:%default>` badge.

### Day/night loop and the systems hanging off it

`dayNightCycle()` ([src/misc/daylightcycle/daylightCycle.tc](src/misc/daylightcycle/daylightCycle.tc)) is the project's only recurring clock, started once from `varsOnLoad()`. It pauses while `Generating == 1`, advances the global `TIME` (steps of 20, wrapped with `wrap(0, 24020)` so it reads 24000 for one step before 0; **uppercase** — `@time` and full regens write it too) and fires everything schedule-driven off exact values: passive mobs at dawn (1000), hostile mob top-ups through the night (13000, 17500, 22000), the wandering trader spawning at 6000, relocating at 8000/10000 and despawning at 12500. (The trader also relocates whenever it takes damage: `entityevent takeDamage` in [src/events/entityevents/takedamage.tc](src/events/entityevents/takedamage.tc) cancels the damage and calls `moveTrader()`. The only other entity events are `entityevent explode` (creeper block damage, see below) and `entityevent damageEntity` in `src/events/entityevents/damagePlayer.tc`, an empty placeholder.) It also kicks `persec()` per player each second, which drives the status boss bar (clock/compass HUD, plus raw skill numbers while carrying the `debug_show_raw_skill_data` item from `items/debug.tcil`) and the edge-proximity warning colour. Each loop also advances the `TIMERS()` counters behind the `sec2`/`sec5` globals ("this is an every-N-seconds loop") and starts `TIMED_ITEMS()` per player (see Held-item tools).

Smaller subsystems worth knowing exist:
- **Font-head icons.** `loadIcons()` ([src/misc/text/loadIcons.tc](src/misc/text/loadIcons.tc)) reads glyphs out of the lore lines of custom head items in `items/icons.tcil` and binds each to a global, so code can write `%var(clock_icon_middle)`. Large sets (clock, mana, shop level) pass a list of names to `foxheadmaker_extraction_list()`; small ones pass the names as variadic arguments to `foxheadmaker_extraction()`. The clock HUD, compass, shop title, skill viewer, `@credits` (the `ranks-*` role glyphs) and `@seticon`/`@addicon` all depend on these names. The mana, count10, `shop_icon_*` and `twitter-verified` glyphs are loaded but not used yet.
- **Shops.** `playerevent rightClick` → `shopMenus()` → `startShop(n)` → `shopN()`, with the openers coming from `items/menuOpenerItems.tcil`. `drop`/`pickUpItem`/`placeBlock` all share `illegalBlocks()` to keep openers from leaving a player's inventory. Each `shopN()` builds a `shopNItems` table (key = the total skill level that unlocks the entry, then `display`/`real`/`cost` items from `items/shopDisplayItems.tcil` and `items/buyableItems.tcil`) and hands it to `shopItems()` in `shops.tc`, which draws the menu with cost lines and tags each unlocked entry `realitemtobuy` = its `real` key. Clicking one runs `index()` ([src/subjects/player/shop/index.tc](src/subjects/player/shop/index.tc)), which looks that key up in its own `indexedItems` table (item to give, then the cost items), checks and takes the cost, and gives the item. Only `shop1()` exists, with three entries (skill scroll, warm pocket, movement gem). Every price is written in both tables by hand; they match today, but nothing keeps them in step (GitHub issue #81).
- **Mob spawning.** `passiveSpawn()` and `hostileSpawn()` ([src/subjects/entity/spawn.tc](src/subjects/entity/spawn.tc)) each describe their mobs as a table (mob name → `chance` weight plus optional equipment and a `lootTable`, with the allowed ground blocks under `safeBlocks`) and pass it to `spawnMobs()`, which tops the `PassiveMob`/`HostileMob`-tagged population up to `ceil(safeDistance / 2)`. Add a mob with one table line. The tables are cached in globals on first use, so edits apply after a plot restart (GitHub issue #88). The old `spawnMobs_legacy()`/`spawnHostileMobs_legacy()` processes in the same file are unused.
- **Creeper explosions.** `entityevent explode` ([src/events/entityevents/explode.tc](src/events/entityevents/explode.tc)) starts `creeperGoBoom()`, which breaks the collision-less blocks (plants, torches) a blast reaches and marks the rest as weak for 5 s (a crack animation, tracked in the global `weakBlocks`), so that a second blast breaks them. Whether the second-blast break drops each block twice is unconfirmed (GitHub issue #91).
- **Tree felling and damage numbers.** `playerevent breakBlock` cascades through connected leaves using vanilla `distance`/`persistent` block state; `playerevent takeDamage` spawns a short-lived text-display entity via `indicator()`.
- **Skills.** Five skills (farming, mining, forging — really foraging — fishing, combat) live in the per-player `global "%uuid_skills"` dict: a level and a `<skill>_XP` per skill. [src/subjects/player/skills.tc](src/subjects/player/skills.tc) adds XP from `breakBlock` (`…Skills(1)`), subtracts it on `placeBlock` (`…Skills(2)`), and handles combat (`damagePlayer`/`damageEntity`) and fishing (`fish`); `XPCheck()` in `onLoad.tc` converts XP into levels every 10 s, caps each skill at 10, and keeps the total in `"%uuid-level-progress"` (0-50), which is what the shop's level locks and title glyph read. `@level` sets a level by hand. Open problems (reset on rejoin, misfiring triggers) are tracked on GitHub.
- **Held-item tools.** Tool items are identified by an item tag (`wrench`, `movementgem`, `skillviewer`, `skillscroll`, `housebuilder`, plus `nodrop`). The interaction events (`leftClick`, `rightClick`, `sneak`, `changeSlot`, `swapHands`, `dropItem`, `clickInventorySlot`, and `consumeItem` as type `"eat"`) all call `ITEM_TRIGGER(type, item)` ([src/items/itemTriggers.tc](src/items/itemTriggers.tc)), which stores the interaction in `local` variables and calls each matching `ITEM<name>()` handler under [src/items/](src/items/). Add a tool by tagging its item and adding one line there. Items that act on a clock instead go in `TIMED_ITEMS()` in the same file, which `dayNightCycle()` starts per player every second; so far that's the hot pockets (bundles tagged `hotpocket` 1-4, [src/items/hotpocket.tc](src/items/hotpocket.tc)), which cook or smelt one item of their contents per tick: every 5 s (`sec5`) for tags 1-3, every 2 s (`sec2`) for tag 4.
- **Screens.** `screenUI(ID, uuid, content?, …)` ([src/subjects/player/displayScreenText.tc](src/subjects/player/displayScreenText.tc)) toggles a text display pinned in front of a player's eyes and styles it by dynamically calling `CSS<ID>()` (e.g. `CSSskills()` in `src/subjects/player/screens/stylesheets/`). The skill viewer is its only user.

### Conventions worth knowing before editing

- **Per-player state is a global with an interpolated name** (`global "%uuid_Heal"`), always written with the scope keyword. Cooldowns are generic processes that take the variable *name* as a string (`countDownVarTimer(seconds, "%uuid_Heal")`).
- **Dynamic MiniMessage is built as a `str` with `%var()` placeholders and converted with `txt.parseExpression()`**; `s"..."` literals are compile-time and can't pick colours at runtime.
- **Dynamic dispatch by name is a deliberate pattern, not a missing reference.** `call "%var(command)"(args)` in `commandRunner()`, `call "shop%var(shop)"()` in `startShop()` and `call "CSS%var(ID)"()` in `screenUI()` resolve their target at runtime, so grepping for the callee finds nothing at the call site — the function name *is* the data. (An older revision of this doc described `checkVIP()`/`hasVIP`/`vip_code`/`testlevel`/`BuildSchematic` as out-of-repo functions called this way to keep secrets out of git. None of those exist any more: VIP now uses DiamondFire's own `player.hasVIP()` and `game.vipStoreLink`.)
- Fonts: `fontChanger(msg, font, oldfont)` maps characters through the parallel strings in `fonts` (declared lazily inside `fontChanger()` itself; `numFontChanger()` and its `numFonts` table do the same for digits only); index 3 (small caps) is the default and is what the `"%uuid-mini"` name uses.
