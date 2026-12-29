# Orbit.io

**Play:** https://zach-shirley.github.io/orbit-io/

You are a small planet in a glowing arena of 20 to 40 others. Pull in drifting asteroids to gain mass, swallow any planet you outweigh, and stay out of the gravity wells of the ones that outweigh you. Bots only: no server, no accounts.

## How it plays

- **Steer** with the mouse, or drag a thumb anywhere on a phone (a floating stick appears under it). `A`/`D` or the arrow keys also turn.
- **Asteroids** fall toward you once they're inside your pull range, which grows with you.
- **Swallow** a planet by running into it when you're at least 20% heavier. You get 85% of its mass. Near-equals bounce off each other.
- **Gravity is real.** Every planet pulls lighter ones toward it (a red dashed ring marks the danger zone of anything that can eat you). Big planets are heavy: slower, and slower to turn. Small ones are nimble.
- **Slingshot:** dive past a giant and curve away; the speed its pull gave you bleeds off only slowly. A clean one calls out SLINGSHOT.
- **🔥 Burn** (hold the mouse, `Space`, `W` or the button): faster, but it sheds mass as rubble behind you.
- **☾ Moons:** you start with one, a new one forms 12 seconds after your last is gone, and pale moonlets become more (3 at first, up to 5 as you grow). A moon saves you once if you're swallowed: it's eaten instead and you're thrown clear. It also blocks a flung moon. Or **fling** one (right-click, `F`, `E`, `Shift` or the button): it knocks mass off whatever it hits as rubble, and shatters any planet up to about a quarter of your mass outright. A dotted line shows where it will fly, with a ring around whatever it would hit (gold when it would shatter).
- **☄ Comets** streak across every ~50 s; a cyan arrow on the screen edge points to one you can't see. Catch one for a big bite.
- **🕳 Black holes** (one in Calm and Normal, two in Swarm) drift slowly round the arena and pull everything in. Skim one for a slingshot; fall in and half your mass sprays back out in two jets of rubble. Heavy, slow planets have the hardest time escaping, so they also keep giants honest.
- Big planets slowly lose mass: gently up to 4,000, then more firmly, and giants' gravity wells widen more slowly than they grow, so one giant can't run away with an arena (Swarm's biggest planet at 5 minutes fell from a median 21k to 10k in simulation).
- `P` pauses, `M` mutes. The game pauses itself when the tab is hidden.

**Arenas:** Calm (20 planets, gentler bots), Normal (30), Swarm (40, sharp bots). **Rounds:** Endless (until you're swallowed) or Timed (5 minutes, ranked at the bell). **Black holes:** On or Off.

**📅 Daily challenge:** one timed round a day on the same arena and starting field for everyone (the arena rotates Calm → Normal → Swarm), black holes on. Your best today and your streak of days played show on the menu.

Bots leave you alone for the first 20 seconds of each life in Calm and Normal (10 in Swarm), so you can find your feet. Bots are a little bold around you: they keep grazing near a bigger player unless it is coming at them, so a well-aimed chase can land.

**Looks:** 14 surfaces, 7 rings and 7 trails. Six surfaces, three rings and two trails are free; the rest unlock through 17 achievements (Achievements in the menu lists them).

## Tech

TypeScript + Vite, one 2D canvas, Web Audio (all sound and music synthesised; no audio files). Planet surfaces are generated textures that scroll inside a circle so planets turn. The simulation in `src/world.ts` has no DOM, so tests and balance simulations run in Node. Rocks sit in a flat spatial grid rebuilt each tick without allocation.

Saves live in `localStorage` under keys prefixed `orbit-io.`. The service worker only caches and clears its own `orbit-io-*` caches, and all paths are relative, so the build works at `/` or under `/play/orbit-io/`.

```
npm install
npm run dev
npm test        # 15 tests: gravity, swallowing, moons, flings, slingshots, burn, upkeep, field spread, bots, unlocks
BASE_PATH=/orbit-io/ npm run build
```

All rights reserved; source is public to read.
