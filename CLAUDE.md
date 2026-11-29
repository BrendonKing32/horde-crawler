# Horde Crawler: notes for Claude

Browser horde dungeon crawler. Vite + TypeScript, hand-rolled Canvas 2D renderer, no game engine, no runtime dependencies.

## Commands

- `npm run dev`: dev server
- `npm test`: Vitest suite; must stay green
- `npm run sweep`: full difficulty sweep (~80s); compare reports before/after balance changes
- `npm run typecheck`: strict `tsc --noEmit`
- `npm run build`: typecheck + production build

CI (`.github/workflows/ci.yml`) runs typecheck, tests and build on every push and PR, plus the full difficulty sweep as a separate `sweep` job.

## Architecture

- `src/gen/` is pure and DOM-free. `buildFloor(seed, depth)` returns 48 rows of 66 chars; the legend is at the top of `generator.ts`. Layouts per area live in `layouts.ts`; shared placement (vaults, gates, items, area features) in `generator.ts`.
- **RNG call order defines the map for a seed.** Reordering `rand.*` calls changes every seeded floor. That's allowed, but intentional only.
- Generation is validate-and-retry: `generate()` returns `null` when it can't meet the guarantees, and `buildFloor` retries with derived seeds. Keep new constraints in that style rather than patching maps afterwards.
- Floor events (`gen/events.ts`) are overlaid after a floor passes, from their own RNG stream, so they never change a seed's base layout (a test checks this). Keep it that way.
- `src/game/state.ts` exports the live floor as `S` (an ES live binding reassigned by `newFloor`). Game modules read and mutate `S` directly; that's the intended pattern.
- Areas: `areaOf(depth)` maps floors to `AREA` ids every five floors. Area themes are in `constants.ts` (`AREAS`, same index order). Area-specific behavior checks `S.area.style` or the `plague` / `carnival` flags.
- Damage: `hurt(n)` is monster damage (scaled by armor, shows the red edge glow). `hurt(n, true)` is raw: health drain, poison, bile and reapers ignore armor. Pass a `DamageSource` as the third argument so `S.hurtBy` and the difficulty sweep can attribute it.
- Classes declare their ability (`ClassStats.ability`); ability code lives in `abilities.ts`. Don't infer the class from its colour.
- Champion tuning is `BOSS` in `difficulty.ts`; the pattern per area comes from `bossPattern(depth)`. General tuning is `GENERAL` there too.
- The life-force door is placed last in `generate()`, so floors without one keep their seeded layout. It opens in `killEnemy` once `S.generalKills` reaches `S.lifeNeed`.

## Guarantees the tests enforce

Every floor: exactly one start and exit; exit vault key reachable; at least one gate; each gate has one lever reachable before it; food reachable before each gate; potions at least equal to reapers; area features only in their own area; at most one floor event, never on boss floors, on open floor reachable before any door or gate. A life-force door (`W`, eligible floors from `lifeDoorNeed`) cuts off the exit even with the treasure vault open, and comes with exactly `lifeDoorNeed(depth)` Generals (`N`) reachable before it in its own region. Boss floors have exactly one champion with clear tiles around it. Add a test when you add a guarantee.

## Conventions

- Narrator lines: `say()` for one-offs, `sayOnce(key, text)` for first-time explanations of a mechanic.
- Prefer adding an area mechanic as a function in `hazards.ts` (environment) or a branch in `enemies.ts` (enemy twist), keyed off `S.area`.
- Colors come from `C` / `AREAS` in `constants.ts`, mirroring the CSS variables in `styles.css`.
