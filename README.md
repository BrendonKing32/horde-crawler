# Horde Crawler

A top-down arcade dungeon crawler for the browser, in the spirit of the classic co-op horde crawlers. Your health drains every second, monsters pour out of spawners, and you push deeper floor by floor before you run dry.

The game name is a working title.

## Play

```sh
npm install
npm run dev
```

Open the URL Vite prints. Controls:

| Action | Keyboard | Touch |
|---|---|---|
| Move | WASD / arrows | Drag on the left side |
| Aim | Mouse pointer | Drag on the right side |
| Fire | Space / J / left mouse button | FIRE button |
| Class ability | E | Ability button |
| Potion (clears nearby enemies) | K / Q | POT button |
| Pick class | 1–4 | Tap |
| Pick upgrade | 1, 2, 3 | Tap |

For local area testing, run `npm run dev`, choose an area from the **Testing: start in** row, and start a run. The shortcuts start at the first floor of each area (see the table below) and are hidden in production builds. To test another depth, set `settings.startDepth` in `src/game/state.ts` locally before starting the dev server; a chosen area shortcut overrides it.
The start screen's settings are saved locally across reloads and runs: reduced motion, reduce flashing, high contrast, text size (100–200%), aim style and touch sensitivity. Reduced motion also follows the system reduced-motion preference and implies reduced flashing: no full-screen flashes, and blinking warnings are drawn steady. Gates and levers are numbered, trap warnings get a `!` marker, and the minimap labels everything, so nothing important is shown by colour alone. The sound setting is saved for future audio; the game currently has no sound.
Finished runs (out of health, or ending the run after a champion) are saved in this browser. Open **Run history** on the start or end screen to see the latest 50 runs and the top 10 scores. Ties keep their original order. History and your last class choice are local to the device and may be lost if browser storage is cleared or unavailable.

**Achievements** (start or end screen) lists 16 achievements for floors, champions, areas, classes, builds and challenges, each with its rule shown up front. Some unlock a cosmetic player trail or an opt-in starting modifier (Hunger: faster health drain; Empty flask: no starting potion). Rewards never raise combat stats, so a fresh profile plays exactly like everyone else, and modifiers are ignored in daily and weekly challenges. The same screen can copy a text backup of your settings, run history and achievements, and restore one on another device.

### Install and offline play

The production build is an installable web app: use your browser's **Install** / **Add to Home Screen**. After one visit online, the game loads and plays fully offline, with settings, run history and achievements intact. When a new version is deployed, the start and end screens say **A new version is ready** with a **Reload to update** button. The update downloads in the background and is never applied mid-run. Page loads go to the network first whenever you're online, so a fixed deploy always gets through even if the cached copy is broken.

### Seeds and challenges

Every run has a seed, shown on the pause and run-end screens with a **Copy link** button. The same seed always builds the same floors. Type a seed (a number, or any text) on the start screen, click **Replay last** (your last free run; challenge seeds aren't offered there), or open a link with `?seed=1234` to replay one.

**Daily** and **Weekly challenge** runs use a seed derived from the UTC date, so everyone gets the same floors, and always start on floor 1. Finished challenge runs go on a local top-10 board per day or week, ranked by score, then depth, then time, then whoever finished first. Runs that are abandoned before they end are not recorded.

## What's in it

- **Four classes.** Warden (slow, armored, heavy shots) can activate Bulwark to halve monster damage briefly; Ranger (fast, rapid fire, fragile) can Quickstep-dash and dodge monster hits; Arcanist (steady mid-range bolts) casts Nova, a ring of 16 piercing double-damage bolts that rewards standing in the middle of a horde; Sapper (weak shots, short cooldown) lays up to three Blast mines that arm after a moment and blow when monsters step close. Nova bolts are ordinary shots (shields block them, reapers ignore them); mines hurt monsters and spawners but never you or the food.
- **Area champions.** Every fifth floor ends with a champion fight. Reach the exit after defeating it to claim victory or continue deeper. Champions cycle through three patterns by area: the **brute** charges after a telegraphed wind-up (Crypt, Plague Ward, ...), the **brood mother** calls in capped biter broods (Caverns, Carnival, ...), and the **warlock** keeps its distance and fires rings of bolts that walls block (Catacombs, Sunken Archive, ...). All three enrage at half health and attack faster.
- **Life-force doors and Generals.** From floor 3, about 45% of regular floors seal the way to the exit with a green life-force door. It opens only once you slay the floor's Generals: one up to floor 11, two up to floor 24, three after that. Generals are placed once (never spawned), notice you from 20 tiles away instead of the usual 16, hit hard on contact, telegraph a ground slam you can back out of, and take 25 damage from a potion instead of dying to it. The door's number shows how many are left, and the minimap marks it `LF` and each General `!`.
- **Floor events.** About 60% of regular floors hold one optional event, always on open floor you can reach before any door or gate: a **blood shrine** trades 120 health for an upgrade, a **supply cache** gives 80 health and a potion, and a **cursed idol** pays 400 points but speeds up every spawner on the floor. Events never appear on champion floors and never change the rest of the layout for a seed.
- **Procedural floors** spanning 66 x 48 tiles, with rooms, spawners, supplies and hazards scaled to maintain density across 2.25 times the original map area. Layout algorithm and theme change every five floors:

  | Floors | Area | Layout | Area hazard | Enemy twist |
  |---|---|---|---|---|
  | 1–5 | Crypt | Rooms + straight corridors | Breakable coffins | Some grunts rise again unless you stomp their bones |
  | 6–10 | Caverns | Winding tunnels, ragged chambers | Cave-ins (hurt monsters too) | Biters burrow and pop up beside you |
  | 11–15 | Catacombs | 2-wide maze with walled chambers | Timed spike strips | Reapers drift through walls |
  | 16–20 | Plague Ward | Packed cells (binary space partition) | Bile pools that slow and burn | Lobber bombs leave poison clouds |
  | 21–25 | Carnival | Fenced plots, striped tents | Lights out: only eyes show | Wind-up biters; lobbers throw homing balloons |
  | 26–30 | Sunken Archive | Long library rooms and aisles | Rising water slows the player | Drowned grunts emerge from shelves and move faster at high tide |
  | 31–35 | Clockwork Foundry | Packed factory halls | Reversing conveyors and timed crushing presses | Conveyors move monsters too |
  | 36–40 | Fungal Hollow | Winding root tunnels and ragged chambers | Disturbed spores release poisonous clouds | Monsters leave spore patches behind |
  | 41–45 | Astral Observatory | Chamfered chambers and narrow bridges | Rotating beam reveals hidden shortcuts | Monsters move faster in the beam |
  | 46–50 | Shifting Desert | Open plots divided by quicksand | Quicksand blocks movement but not shots | Spawners produce faster; archers fire across quicksand |

  After floor 50 the cycle repeats, harder.
- **Scaling monsters.** Floor 1 keeps base stats; each later floor adds 10% of base mob health and 5% of base mob damage, without resetting between areas or after floor 50. Champions use the same curve instead of their old health bonus every five floors. Melee hits, arrows, bombs, balloons and reaper drains scale; environmental damage and potion effects do not. Reapers remain immune to shots and vanish after feeding on 180 health.
- **More horde enemies.** Shieldbearers block shots from the direction they face, so flank them; summoners telegraph before calling in weak grunts, so focus them down.
- **Every floor is guaranteed winnable.** The exit is in a locked vault, colored gates open from matching levers, and each lever, food and a potion for every reaper are reachable in the right order. The test suite plays hundreds of floors to check this.
- **Per-run leveling.** Kills and smashed spawners earn XP; each level pauses for a pick of three upgrades. Upgrades belong to **Firepower**, **Survival**, **Mobility** or **Utility** archetypes, and each card shows its archetype, rank change, tradeoff and the exact values it changes (for example `Fire delay 0.220s → 0.187s`). The run-end screen names your build from the archetype you invested in most.
  - Explosive shots trade fire rate and piercing for area damage that can also destroy food or detonate floor potions; Ricochet trades damage for a wall bounce. These shot styles are mutually exclusive and are never offered together.
  - Rare synergies unlock from what you already hold: Chain reaction (Explosive) widens explosions, Bank shot (Ricochet) adds a bounce, Iron gut (Hearty eater + Slow burn) makes food heal half as much again, and Momentum (two ranks of Fleet feet) speeds up your class ability.
  - Rare Surefooted, Antitoxin and Blast shield upgrades protect against specific hazards. Scavenger trades spawner XP for a chance of food; Potion alchemist recharges the class ability when using a potion but reduces its blast radius.
- **Local potion blasts.** Using a potion clears enemies and hazards within 300 pixels of you, twice the radius of shooting a floor potion. Used potions damage spawners only within 150 pixels.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Typecheck, then build to `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Test suite (Vitest): generator guarantees, combat, classes, upgrades, champions, events, challenges and a small difficulty sweep |
| `npm run sweep` | Full difficulty sweep (about 80 seconds): a scripted bot plays seeds × depths × classes × upgrade paths and prints survival and death sources. CI runs it as a separate `sweep` job; the report is in that job's log |
| `npm run typecheck` | `tsc --noEmit` |

## Project layout

```
src/
  main.ts            boot + game loop
  pwa.ts             service-worker registration, offline / update messages
  gen/               pure floor generation (no DOM; tested directly)
    rng.ts           seeded PRNG
    layouts.ts       one layout function per area
    generator.ts     vaults, gates/levers, item placement, area features
    events.ts        optional floor events, overlaid after validation
  game/
    state.ts         the live floor (S) and newFloor()
    constants.ts     palette, area themes, class stats and abilities
    difficulty.ts    mob scaling curves, champion and General tuning
    types.ts         shared types
    world.ts         collision, doors
    update.ts        per-frame simulation
    enemies.ts       enemy AI, including champion patterns
    abilities.ts     class abilities (Bulwark, Quickstep, Nova, Blast mines)
    floor-events.ts  shrine, cache and idol effects
    challenge.ts     seeds, daily/weekly challenges, local leaderboard
    hazards.ts       area hazards and projectiles
    actions.ts       damage, kills, potions, spawning
    progression.ts   XP, upgrades, archetypes and build names
    render.ts        canvas drawing
    hud.ts, flow.ts, input.ts, narrator.ts, dom.ts
tests/
  *.test.ts          Vitest suites
  sim.ts             headless bot for difficulty sweeps
```

### Balancing

Champion timers and damage live in `BOSS` in `src/game/difficulty.ts`; mob scaling curves sit next to it. Class stats are `CLASSES` in `constants.ts`; upgrades and their rarities are `UPGRADES` in `progression.ts`. Every hit on the player is tallied by source in `S.hurtBy`. After changing a value, run `npm run sweep` before and after and compare the reports. The bot has no pathfinding, so read its survival rates relative to each other, not as absolutes.

## Deploying

`npm run build` produces a static site in `dist/` (relative asset paths, so it works from any subfolder). The build also writes `dist/sw.js`: `build/pwa.ts` fills `build/sw-template.js` with the list of built files and a cache version hashed from their contents, so each deploy gets a fresh cache and old ones are deleted. `public/` holds the web app manifest, icons (`icons/icon.svg` is the source; the PNGs are rendered from it) and `_headers`, which tells Cloudflare to revalidate the page, manifest and worker on every load and to cache the hashed `assets/` forever. The service worker only registers in production builds, so `npm run dev` is never cached.

It deploys to Cloudflare Workers as static assets via `wrangler.jsonc` (no Worker script). In the Cloudflare dashboard, set the build command to `npm run build` and the deploy command to `npx wrangler deploy`. From your own machine, `npm run deploy` builds and deploys in one step (run `npx wrangler login` once first).
