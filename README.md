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
| Pick class / upgrade | 1, 2, 3 | Tap |

The start screen has a **Testing: start in** row to jump straight to any area.
Completed runs (health depleted or victory claimed after a champion) are saved in this browser. Open **Run history** on the start or end screen to see the latest 50 runs and top 10 scores, including runs started in a testing area. Ties keep their original order. History and class/start-area choices are local to the device and may be lost if browser storage is cleared or unavailable.

## What's in it

- **Two classes.** Warden (slow, armored, heavy shots) can activate Bulwark to halve monster damage briefly; Ranger (fast, rapid fire, fragile) can Quickstep-dash and dodge monster hits.
- **Area champions.** Every fifth floor ends with a champion fight. Reach the exit after defeating it to claim victory or continue deeper.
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
- **Per-run leveling.** Kills and smashed spawners earn XP; each level pauses for a pick of three upgrades.
  - Explosive shots trade fire rate and piercing for area damage that can also destroy food or detonate floor potions; Ricochet trades damage for one wall bounce. These shot styles are mutually exclusive.
  - Rare Surefooted, Antitoxin and Blast shield upgrades protect against specific hazards. Scavenger trades spawner XP for a chance of food; Potion alchemist recharges the class ability when using a potion but reduces its blast radius.
- **Local potion blasts.** Using a potion clears enemies and hazards within 300 pixels of you, twice the radius of shooting a floor potion. Used potions damage spawners only within 150 pixels.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Dev server with hot reload |
| `npm run build` | Typecheck, then build to `dist/` |
| `npm run preview` | Serve the production build |
| `npm test` | Floor generator test suite (Vitest) |
| `npm run typecheck` | `tsc --noEmit` |

## Project layout

```
src/
  main.ts            boot + game loop
  gen/               pure floor generation (no DOM; tested directly)
    rng.ts           seeded PRNG
    layouts.ts       one layout function per area
    generator.ts     vaults, gates/levers, item placement, area features
  game/
    state.ts         the live floor (S) and newFloor()
    constants.ts     palette, area themes, class stats
    types.ts         shared types
    world.ts         collision, doors
    update.ts        per-frame simulation
    enemies.ts       enemy AI
    hazards.ts       area hazards and projectiles
    actions.ts       damage, kills, potions, spawning
    progression.ts   XP and upgrades
    render.ts        canvas drawing
    hud.ts, flow.ts, input.ts, narrator.ts, dom.ts
tests/
  generator.test.ts
```

## Deploying

`npm run build` produces a static site in `dist/` (relative asset paths, so it works from any subfolder).

It deploys to Cloudflare Workers as static assets via `wrangler.jsonc` (no Worker script). In the Cloudflare dashboard, set the build command to `npm run build` and the deploy command to `npx wrangler deploy`. From your own machine, `npm run deploy` builds and deploys in one step (run `npx wrangler login` once first).
