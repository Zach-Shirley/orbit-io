import { describe, it, expect } from 'vitest';
import { World, MODES, Planet, radiusOf, cruiseOf, turnOf, accelOf, upkeepOf, maxMoonsOf, flingPowerOf, shatterOf, ARENA_R, START_MASS, MOON_REGROW, EAT_RATIO } from '../src/world';
import { SURFACES, RINGS, TRAILS, ACHIEVEMENTS, FREE_SURFACES, FREE_RINGS, FREE_TRAILS } from '../src/looks';

const empty = (seed = 1) => { const w = new World({ ...MODES[1], bots: 0, rocks: 0 }, seed); w.rocks.length = 0; w.nextComet = 1e9; return w; };
function put(w: World, p: Planet, x: number, y: number, mass: number) {
  p.x = x; p.y = y; p.vx = 0; p.vy = 0; w.setMass(p, mass); p.grace = 0; p.bot = false; p.thrust = false;
}

describe('orbit world', () => {
  it('big planets are slower and harder to steer', () => {
    expect(radiusOf(2000)).toBeGreaterThan(radiusOf(20) * 4);
    expect(cruiseOf(20)).toBeGreaterThan(cruiseOf(2000) * 2);
    expect(turnOf(20)).toBeGreaterThan(turnOf(2000) * 3.5);
    expect(accelOf(20)).toBeGreaterThan(accelOf(2000) * 3);
  });

  it('gravity pulls a small planet toward a big one, but near-equals barely tug', () => {
    const w = empty();
    const big = w.spawnPlayer('big'), small = w.spawnPlayer('small'), twin = w.spawnPlayer('twin');
    w.rocks.length = 0;
    put(w, big, 0, 0, 2000); put(w, small, 420, 0, 20); put(w, twin, -2000, 0, 2100);
    const d0 = Math.hypot(small.x - big.x, small.y - big.y), t0 = Math.hypot(twin.x - big.x, twin.y - big.y);
    for (let i = 0; i < 60; i++) w.step(1 / 60);
    expect(Math.hypot(small.x - big.x, small.y - big.y)).toBeLessThan(d0 - 60);
    expect(Math.abs(Math.hypot(twin.x - big.x, twin.y - big.y) - t0)).toBeLessThan(5);
  });

  it('a small planet can still escape a big one if it is not too close', () => {
    const w = empty();
    const big = w.spawnPlayer('big'), small = w.spawnPlayer('small');
    w.rocks.length = 0;
    put(w, big, 0, 0, 2000); put(w, small, radiusOf(2000) * 3.4, 0, 20);
    small.thrust = true; small.aim = 0;
    for (let i = 0; i < 180; i++) w.step(1 / 60);
    expect(small.alive).toBe(true);
    expect(small.x).toBeGreaterThan(radiusOf(2000) * 3.4);
  });

  it('a heavier planet swallows a lighter one on contact', () => {
    const w = empty();
    const a = w.spawnPlayer('a'), b = w.spawnPlayer('b');
    w.rocks.length = 0;
    put(w, a, 0, 0, 100); put(w, b, 10, 0, 20);
    w.step(1 / 60);
    expect(b.alive).toBe(false);
    expect(a.kills).toBe(1);
    expect(a.mass).toBeGreaterThan(100 + 20 * 0.8);
    expect(b.killedBy).toBe('a');
  });

  it('a moon saves you once from being swallowed', () => {
    const w = empty();
    const a = w.spawnPlayer('a'), b = w.spawnPlayer('b');
    w.rocks.length = 0;
    put(w, a, 0, 0, 100); put(w, b, 10, 0, 20);
    b.moons.push({ ang: 0 });
    w.step(1 / 60);
    expect(b.alive).toBe(true);
    expect(b.moons.length).toBe(0);
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeGreaterThan(radiusOf(a.mass));
    expect(w.events.some(e => e.type === 'shield' && e.v === 1)).toBe(true);
  });

  it('near-equal planets bounce instead of eating each other', () => {
    const w = empty();
    const a = w.spawnPlayer('a'), b = w.spawnPlayer('b');
    w.rocks.length = 0;
    put(w, a, 0, 0, 100); put(w, b, 30, 0, 100 / EAT_RATIO + 2);
    a.vx = 100; b.vx = -100;
    for (let i = 0; i < 20; i++) w.step(1 / 60);
    expect(a.alive && b.alive).toBe(true);
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(radiusOf(100) + radiusOf(b.mass) - 2);
  });

  it('the aim line names the planet a flung moon really hits', () => {
    let hits = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const w = new World(MODES[0], seed), a = w.spawnPlayer('a'), b = w.spawnPlayer('b');
      for (const p of w.planets) if (p !== a && p !== b) { p.alive = false; p.respawnAt = 1e9; }
      a.x = a.y = 0; a.vx = a.vy = 0; b.x = 500; b.y = seed * 4 - 24; b.vx = b.vy = 0; a.grace = b.grace = 0; w.setMass(b, seed % 2 ? 4 : 60);
      a.moons.push({ ang: 0 }); a.aim = 0; a.thrust = b.thrust = false;
      const f = w.flingAim(a); w.fling(a);
      let got: string | null = null;
      for (let i = 0; i < 60 && !got; i++) { w.rocks.length = 0; w.step(1 / 60); for (const e of w.events) if (e.a === a && (e.type === 'hit' || e.type === 'shatter')) got = e.type; }
      if (f.target) { hits++; expect(f.target).toBe(b); expect(got).toBe(f.shatters ? 'shatter' : 'hit'); }
    }
    expect(hits).toBeGreaterThan(6);
  });

  it('moonlets become moons up to a limit, then count as mass', () => {
    const w = empty();
    const p = w.spawnPlayer('p'); w.rocks.length = 0;
    put(w, p, 0, 0, 100);
    for (let i = 0; i < 5; i++) w.spawnRock(0, 0, 3, 1);
    w.step(1 / 60);
    expect(p.moons.length).toBe(maxMoonsOf(100));
    expect(p.mass).toBeCloseTo(100 + 3 * (5 - maxMoonsOf(100)), 0);
  });

  it('a flung moon shatters a small planet and chips a big one', () => {
    const w = empty();
    const o = w.spawnPlayer('o'), small = w.spawnPlayer('small'), big = w.spawnPlayer('big');
    w.rocks.length = 0;
    put(w, o, 0, 0, 300); put(w, small, 400, 0, 20); put(w, big, 0, 1200, 3000);
    o.moons.push({ ang: 0 }, { ang: 0 });
    expect(shatterOf(300)).toBeGreaterThanOrEqual(75);   // about a quarter of your mass shatters outright
    expect(w.fling(o, 0)).toBe(true);
    for (let i = 0; i < 40 && small.alive; i++) w.step(1 / 60);
    expect(small.alive).toBe(false);
    expect(o.shatters).toBe(1);
    // the big one loses mass as rubble, and the rubble is there to eat
    o.flingCd = 0;
    o.x = 0; o.y = 1200 - radiusOf(3000) - 260; o.vx = o.vy = 0;
    const m0 = big.mass, rocks0 = w.rocks.length;
    w.fling(o, Math.PI / 2);
    for (let i = 0; i < 30; i++) w.step(1 / 60);
    expect(big.alive).toBe(true);
    expect(big.mass).toBeLessThan(m0 - flingPowerOf(o.mass) * 0.8);
    expect(w.rocks.filter(r => !r.dead).length).toBeGreaterThan(rocks0);
  });

  it('diving past a giant and curving away is a slingshot', () => {
    let slings = 0;
    for (const seed of [1, 2, 3]) {
      const w = empty(seed);
      const big = w.spawnPlayer('big'), s = w.spawnPlayer('s');
      w.rocks.length = 0;
      put(w, big, 0, 0, 3000); put(w, s, -900, radiusOf(3000) * 1.9, 20);
      s.thrust = true; s.aim = 0; s.vx = cruiseOf(20);
      for (let i = 0; i < 60 * 6 && s.alive; i++) {
        // pass by, then turn away from the giant
        if (s.x > 0) s.aim = Math.atan2(s.y - big.y, s.x - big.x) * 0.5;
        w.step(1 / 60);
      }
      if (s.alive && s.slings > 0) slings++;
    }
    expect(slings).toBeGreaterThanOrEqual(2);
  });

  it('burning is faster and sheds mass as rubble', () => {
    const w = empty();
    const a = w.spawnPlayer('a'), b = w.spawnPlayer('b');
    w.rocks.length = 0;
    put(w, a, 0, -1000, 200); put(w, b, 0, 1000, 200);
    a.thrust = b.thrust = true; a.aim = b.aim = Math.PI / 2 * 0; a.burn = true;
    for (let i = 0; i < 120; i++) w.step(1 / 60);
    expect(a.x).toBeGreaterThan(b.x * 1.3);
    expect(a.mass).toBeLessThan(b.mass - 3);
    expect(w.rocks.filter(r => !r.dead).length).toBeGreaterThan(10);
  });

  it('upkeep is gentle for mid sizes and firmer for giants', () => {
    expect(upkeepOf(300)).toBe(0);
    expect(upkeepOf(2000) * 60).toBeLessThan(80);              // under 4% a minute at 2,000
    const g = upkeepOf(10000) * 60 / 10000;
    expect(g).toBeGreaterThan(0.04); expect(g).toBeLessThan(0.08); // 4-8% a minute at 10,000: grow by eating, not by drifting
  });

  it('the field restocks and stays spread across the arena', () => {
    const w = new World(MODES[1], 5);
    for (let i = 0; i < 60 * 40; i++) w.step(1 / 60);
    const live = w.rocks.filter(r => !r.dead && r.kind === 0);
    expect(live.length).toBeGreaterThan(MODES[1].rocks * 0.85);
    const ring = [0, 0, 0];
    for (const r of live) { const k = Math.hypot(r.x, r.y) / ARENA_R; ring[k < 0.577 ? 0 : k < 0.816 ? 1 : 2] += r.m; }
    expect(Math.min(...ring) / Math.max(...ring)).toBeGreaterThan(0.4);
  }, 30000);

  it('bots win and lose, stay in the arena, and come back at a range of sizes', () => {
    const w = new World(MODES[2], 9);
    let deaths = 0, eats = 0, comets = 0;
    for (let i = 0; i < 60 * 120; i++) {
      w.step(1 / 60);
      for (const e of w.events) { if (e.type === 'die') deaths++; if (e.type === 'eat' || e.type === 'shatter') eats++; if (e.type === 'comet') comets++; }
      if (i % 60 === 0) for (const p of w.planets) if (p.alive) expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(ARENA_R + 1);
    }
    expect(deaths).toBeGreaterThan(5);
    expect(eats).toBeGreaterThan(5);
    expect(comets).toBeGreaterThanOrEqual(1);
    const ms = w.leaderboard().map(p => p.mass);
    expect(ms[0]).toBeGreaterThan(ms[ms.length - 1] * 8);
    const sizes: number[] = []; for (let i = 0; i < 300; i++) sizes.push(w.respawnMass());
    expect(sizes.filter(m => m < 40).length).toBeGreaterThan(120);
    expect(Math.max(...sizes)).toBeGreaterThan(200);
  }, 60000);

  it('new players start small but safe for a moment', () => {
    const w = new World(MODES[1], 3);
    const me = w.spawnPlayer('me');
    expect(me.mass).toBe(START_MASS);
    expect(me.grace).toBeGreaterThan(w.time + 5.5);
    for (const p of w.planets) if (p !== me && p.mass > me.mass) expect(Math.hypot(p.x - me.x, p.y - me.y)).toBeGreaterThan(radiusOf(p.mass) * 2);
  });

  it('every cosmetic past the free ones has an achievement that unlocks it', () => {
    for (const [list, free, type] of [[SURFACES, FREE_SURFACES, 'surface'], [RINGS, FREE_RINGS, 'ring'], [TRAILS, FREE_TRAILS, 'trail']] as const)
      for (const it of list.slice(free)) expect(ACHIEVEMENTS.some(a => a.unlock.type === type && a.unlock.id === it.id), it.id).toBe(true);
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(15);
    expect(new Set(ACHIEVEMENTS.map(a => a.id)).size).toBe(ACHIEVEMENTS.length);
    // and every achievement unlocks something of its own
    expect(new Set(ACHIEVEMENTS.map(a => a.unlock.type + ':' + a.unlock.id)).size).toBe(ACHIEVEMENTS.length);
  });

  it('black holes swallow a planet that falls in and spray half of it back out', () => {
    const w = new World(MODES[2], 9);
    expect(w.holes.length).toBe(2);
    expect(new World(MODES[0], 9).holes.length).toBe(1);
    const h = w.holes[0], me = w.spawnPlayer('t');
    (w as unknown as { setMass(p: Planet, m: number): void }).setMass(me, 1000);
    me.grace = 0; me.x = h.x + 10; me.y = h.y; me.thrust = false;
    const before = w.rocks.length;
    w.step(1 / 60);
    expect(me.alive).toBe(false);
    expect(me.killedBy).toBe('a black hole');
    expect(w.rocks.length - before).toBeGreaterThan(20);
  });

  it('a new moon forms for the player when the last is gone, one at a time; bots only catch theirs', () => {
    const w = new World(MODES[0], 5), me = w.spawnPlayer('t'), bot = w.planets.find(q => q !== me)!;
    w.planets = [me, bot]; w.rocks = []; w.holes = [];
    me.x = me.y = 0; bot.x = 2500; bot.y = 0; me.moonIn = MOON_REGROW; bot.moons = [];
    const run = (s: number) => { for (let i = 0; i < s * 60; i++) { w.rocks = []; me.x = me.y = 0; bot.x = 2500; bot.y = 0; me.grace = bot.grace = w.time + 9; w.step(1 / 60); } };
    run(MOON_REGROW - 1); expect(me.moons.length).toBe(0);
    run(2); expect(me.moons.length).toBe(1);
    run(MOON_REGROW * 2); expect(me.moons.length).toBe(1); expect(bot.moons.length).toBe(0);
  });

  it('a planet frozen at the bell stays exactly as it was: it eats nothing and nothing eats it', () => {
    const w = new World(MODES[1], 4), me = w.spawnPlayer('t');
    w.setMass(me, 300); me.grace = 0; me.frozen = true;
    const big = w.planets.find(q => q !== me)!; w.setMass(big, 5000); big.grace = 0; big.x = me.x; big.y = me.y;
    for (let i = 0; i < 30; i++) w.spawnRock(me.x + 5, me.y, 2);
    for (let i = 0; i < 120; i++) w.step(1 / 60);
    expect(me.alive).toBe(true);
    expect(me.mass).toBe(300);
  });
});

