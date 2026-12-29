// Orbit.io simulation: planets, drifting asteroids, gravity, moons, slingshots and comets.
// Pure logic, no DOM, so it runs in tests and in Node simulations.

export const ARENA_R = 4200;
export const START_MASS = 20;
export const G = 20000;                 // planet-on-planet gravity strength
export const EAT_RATIO = 1.2;           // you must be this many times heavier to swallow a planet
/** can a planet of mass `big` swallow one of mass `small`? */
export const canEat = (big: number, small: number) => big >= small * EAT_RATIO;
// black holes: they drift round the arena, pull everything in and spit swallowed planets back out as jets of rubble
export const HOLE_R = 46;               // event horizon
export const HOLE_RANGE = 1000;         // reach of its pull
export const HOLE_PULL = 800;           // pull at the horizon (falls off to 0 at the edge of its reach)
export interface Hole { x: number; y: number; orbit: number; ang: number; speed: number; fed: number; flare: number }
export const MAX_GRAVITY = 700;         // px/s², so nothing is ever yanked in instantly
export const BURN_MULT = 1.7;           // burn speed vs cruise
export const MIN_BURN_MASS = 25;
export const FLING_SPEED = 950;
export const SHARD_LIFE = 1.4;
export const SLING_RATIO = 1.45;        // speed above cruise that counts as a slingshot
export const BOLD = 0.45, BOLD_CLOSING = 0.8;   // how far bots flee from a bigger player, vs from a bigger bot (1)
export const COMET_EVERY = 50;          // seconds between comets (±20%)
const CELL = 160;
const GRID_N = Math.ceil((ARENA_R * 2) / CELL) + 2;

export const radiusOf = (m: number) => 8 + Math.sqrt(m) * 3.2;
/** cruise speed: small planets are quick, giants lumber */
export const cruiseOf = (m: number) => 300 * Math.pow(START_MASS / Math.max(m, START_MASS), 0.22);
/** how fast the heading swings toward where you aim (rad/s): heavy bodies are slow to steer */
export const turnOf = (m: number) => 6 * Math.pow(START_MASS / Math.max(m, START_MASS), 0.33);
/** how fast speed builds toward cruise (px/s²) */
export const accelOf = (m: number) => 650 * Math.pow(START_MASS / Math.max(m, START_MASS), 0.3);
/** asteroids within this range fall toward you */
export const pullOf = (m: number) => radiusOf(m) * 2.4 + 100;
/** most moons a planet can hold */
export const maxMoonsOf = (m: number) => 3 + (m >= 400 ? 1 : 0) + (m >= 3000 ? 1 : 0);
/** mass knocked off by a flung moon */
export const flingPowerOf = (m: number) => 10 + m * 0.12;
/** a flung moon shatters any planet up to this mass outright (about a quarter of yours) */
export const shatterOf = (m: number) => Math.max(flingPowerOf(m) * 0.9, m * 0.25);
/** slow mass loss for big planets: gentle up to 4,000, then firmer so one giant can't run away with the arena */
export const upkeepOf = (m: number) => m <= 400 ? 0 : m <= 4000 ? (m - 400) * 0.0006 : 2.16 + (m - 4000) * 0.0012;
/** how far a planet's gravity reaches: wells widen more slowly for giants */
export const wellOf = (r: number) => Math.min(r * 7, 300 + r * 3.5) + 200;
/** mass per second while burning */
export const burnCostOf = (m: number) => Math.max(1.5, m * 0.02);

export type Kind = 0 | 1 | 2;   // rock, moonlet, comet
export interface Rock { x: number; y: number; vx: number; vy: number; m: number; kind: Kind; hue: number; dead: boolean; born: number; src: number; srcUntil: number }   // src: the planet it came off, which can't pull it straight back
export interface Moon { ang: number }
export interface Shard { x: number; y: number; vx: number; vy: number; owner: Planet; power: number; shatter: number; life: number; hue: number }

export interface Planet {
  id: number; name: string; bot: boolean; skill: number;
  x: number; y: number; vx: number; vy: number;
  mass: number; alive: boolean;
  aim: number; thrust: boolean; burn: boolean;
  moons: Moon[]; moonSpin: number;
  kills: number; eaten: number; moonsCaught: number; slings: number; comets: number; shatters: number;
  grace: number; respawnAt: number; born: number; killedBy: string; bestMass: number;
  /** out of play (the round ended for it): it coasts to a stop and nothing touches it */
  frozen: boolean;
  look: { surface: number; ring: number; trail: number; hue: number };
  spin: number;
  slingCd: number; nearBig: number; flingCd: number;
  /** seconds until a new moon forms when there is none; -1 for planets that don't grow them (bots catch theirs) */
  moonIn: number;
  // bot brain
  think: number; goal: number; goalX: number; goalY: number; wantBurn: boolean;
}

export interface Mode { id: string; label: string; bots: number; skill: [number, number]; rocks: number; seedMass: number; holes: number; /** seconds bots leave a fresh player alone */ newcomer: number; timed?: number }
export const MODES: Mode[] = [
  { id: 'calm', label: 'Calm', bots: 20, skill: [0.15, 0.5], rocks: 1500, seedMass: 160, holes: 1, newcomer: 20 },
  { id: 'normal', label: 'Normal', bots: 30, skill: [0.3, 0.8], rocks: 1800, seedMass: 260, holes: 1, newcomer: 20 },
  { id: 'swarm', label: 'Swarm', bots: 40, skill: [0.5, 1], rocks: 2100, seedMass: 360, holes: 2, newcomer: 10 },
];
export const ROUND_SECS = 300;

/** seconds for the player's next moon to form after the last one is gone */
export const MOON_REGROW = 12;
export type EventType = 'regrow' | 'hole' | 'rock' | 'moon' | 'eat' | 'die' | 'shield' | 'fling' | 'hit' | 'shatter' | 'sling' | 'comet' | 'cometEaten' | 'bounce';
export interface WorldEvent { type: EventType; a: Planet | null; b?: Planet; v?: number; x?: number; y?: number }

const NAMES = ['Kepler', 'Nova', 'Halo', 'Dusty', 'Pebble', 'Titan', 'Lumen', 'Zephyr', 'Orbix', 'Quasar', 'Bolide', 'Vesta', 'Cinder', 'Moonpie', 'Gravy', 'Stardust', 'Nimbus', 'Rocky', 'Ember', 'Frosty', 'Pulsar', 'Comet Kid', 'Big Bang', 'Wobble', 'Io-nic', 'Marble', 'Boulder', 'Space Bean', 'Ringo', 'Astra', 'Crater', 'Plinko', 'Glimmer', 'Meteor Mo', 'Ceres', 'Spinny', 'Dark Matter', 'Tumble', 'Sol Jr', 'Nebby', 'Gloop', 'Vortex', 'Polaris', 'Biscuit', 'Lunar Lou'];

export function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}

export class World {
  mode: Mode;
  rand: () => number;
  time = 0;
  tick = 0;
  planets: Planet[] = [];
  rocks: Rock[] = [];
  shards: Shard[] = [];
  holes: Hole[] = [];
  events: WorldEvent[] = [];
  nextComet: number;
  rockTarget: number;
  private nextId = 1;
  private nameBag: string[] = [];
  // spatial grid of rocks (rebuilt each tick, CSR layout, no allocation)
  private cellStart = new Int32Array(GRID_N * GRID_N + 1);
  private cellFill = new Int32Array(GRID_N * GRID_N);
  private cellItems = new Int32Array(4096);
  private rockCell = new Int32Array(4096);
  /** total rock mass per cell, for bots looking for a meal */
  cellMass = new Float32Array(GRID_N * GRID_N);

  constructor(mode: Mode = MODES[1], seed = 1234) {
    this.mode = mode;
    this.rand = rng(seed);
    this.rockTarget = mode.rocks;
    for (let i = 0; i < this.rockTarget; i++) this.spawnRock();
    this.nextComet = 25 + this.rand() * 15;
    for (let i = 0; i < mode.holes; i++) {
      const orbit = 1500 + this.rand() * 1200;
      this.holes.push({ x: 0, y: 0, orbit, ang: (i / mode.holes) * 6.283 + this.rand(), speed: (this.rand() < 0.5 ? -1 : 1) * 40 / orbit, fed: 0, flare: -9 });
    }
    this.moveHoles(0);
    for (let i = 0; i < mode.bots; i++) {
      const p = this.spawnBot();
      // a spread of sizes so the leaderboard has a shape from the first second
      this.setMass(p, i < 2 ? mode.seedMass * (0.7 + this.rand() * 0.6) : START_MASS + Math.pow(this.rand(), 2.2) * mode.seedMass * 0.8);
    }
  }

  // ---------- spawning ----------
  randomPoint(margin: number) {
    const a = this.rand() * Math.PI * 2, d = Math.sqrt(this.rand()) * (ARENA_R - margin);
    return { x: Math.cos(a) * d, y: Math.sin(a) * d };
  }
  /** a free spot: far from big planets */
  safePoint(r: number) {
    let best = this.randomPoint(300), bestD = -1;
    for (let k = 0; k < 12; k++) {
      const p = this.randomPoint(300);
      let near = 1e9;
      for (const o of this.planets) if (o.alive) near = Math.min(near, Math.hypot(o.x - p.x, o.y - p.y) - radiusOf(o.mass) * 3);
      for (const h of this.holes) near = Math.min(near, Math.hypot(h.x - p.x, h.y - p.y) - HOLE_RANGE * 0.9);
      if (near > r + 400) return p;
      if (near > bestD) { bestD = near; best = p; }
    }
    return best;
  }
  spawnRock(x?: number, y?: number, m?: number, kind: Kind = 0): Rock {
    let px = x, py = y;
    if (px === undefined || py === undefined) {
      // refill where the field is thinnest: pick the emptiest of a few random spots
      let best = this.randomPoint(80), bestC = 1e9;
      for (let k = 0; k < 3; k++) {
        const p = k ? this.randomPoint(80) : best;
        const c = this.cellMass[this.cellOf(p.x, p.y)] ?? 0;
        if (c < bestC) { bestC = c; best = p; }
      }
      px = best.x; py = best.y;
    }
    let mass = m;
    let k = kind;
    if (mass === undefined) {
      const r = this.rand();
      if (r < 0.012) { k = 1; mass = 3; }
      else if (r < 0.07) mass = 2.5 + this.rand() * 2.5;
      else mass = 0.8 + this.rand() * 1.2;
    }
    const a = this.rand() * 6.283, s = 6 + this.rand() * 14;
    const rock: Rock = { x: px, y: py, vx: Math.cos(a) * s, vy: Math.sin(a) * s, m: mass, kind: k, hue: Math.floor(this.rand() * 6), dead: false, born: this.time, src: 0, srcUntil: 0 };
    this.rocks.push(rock);
    return rock;
  }
  private takeName() {
    if (!this.nameBag.length) {
      this.nameBag = NAMES.slice();
      for (let i = this.nameBag.length - 1; i > 0; i--) { const j = Math.floor(this.rand() * (i + 1)); [this.nameBag[i], this.nameBag[j]] = [this.nameBag[j], this.nameBag[i]]; }
    }
    return this.nameBag.pop()!;
  }
  private makePlanet(name: string, bot: boolean): Planet {
    const p = this.safePoint(40);
    const [lo, hi] = this.mode.skill;
    return {
      id: this.nextId++, name, bot, skill: lo + this.rand() * (hi - lo),
      x: p.x, y: p.y, vx: 0, vy: 0, mass: START_MASS, alive: true,
      aim: this.rand() * 6.283, thrust: true, burn: false,
      moons: [], moonSpin: this.rand() * 6,
      kills: 0, eaten: 0, moonsCaught: 0, slings: 0, comets: 0, shatters: 0,
      grace: this.time + 2.5, respawnAt: 0, born: this.time, killedBy: '', bestMass: START_MASS, frozen: false,
      look: { surface: Math.floor(this.rand() * 6), ring: this.rand() < 0.35 ? 1 + Math.floor(this.rand() * 2) : 0, trail: 0, hue: Math.floor(this.rand() * 6) },
      spin: this.rand() * 6, slingCd: 0, nearBig: -9, flingCd: 0, moonIn: -1,
      think: 0, goal: 0, goalX: 0, goalY: 0, wantBurn: false,
    };
  }
  spawnBot() { const p = this.makePlanet(this.takeName(), true); this.planets.push(p); return p; }
  spawnPlayer(name: string) {
    const p = this.makePlanet(name, false);
    p.skill = 1; p.grace = this.time + 6;
    this.planets.push(p);
    // a short trail of rocks ahead so the first seconds feel alive
    for (let i = 0; i < 18; i++) {
      const d = 80 + i * 26, a = p.aim + (this.rand() - 0.5) * 0.5;
      this.spawnRock(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, 0.9 + this.rand() * 0.6);
    }
    return p;
  }
  setMass(p: Planet, m: number) { p.mass = m; p.bestMass = Math.max(p.bestMass, m); }
  /** bots come back across a real range of sizes, so there is always someone to chase or flee */
  respawnMass() {
    const lead = this.planets.reduce((b, p) => p.alive && p.mass > b ? p.mass : b, 0);
    const r = this.rand();
    if (r < 0.1) return Math.min(2500, Math.max(this.mode.seedMass, lead * 0.5)) * (0.4 + this.rand() * 0.6);
    if (r < 0.4) return START_MASS + this.rand() * this.rand() * Math.min(900, Math.max(this.mode.seedMass, lead * 0.3));
    return START_MASS + this.rand() * 15;
  }
  leaderboard() { return this.planets.filter(p => p.alive).sort((a, b) => b.mass - a.mass); }

  // ---------- grid ----------
  cellOf(x: number, y: number) {
    const cx = Math.min(GRID_N - 1, Math.max(0, Math.floor((x + ARENA_R) / CELL) + 1));
    const cy = Math.min(GRID_N - 1, Math.max(0, Math.floor((y + ARENA_R) / CELL) + 1));
    return cy * GRID_N + cx;
  }
  private rebuildGrid() {
    const R = this.rocks, n = R.length;
    if (this.cellItems.length < n) { this.cellItems = new Int32Array(n * 2); this.rockCell = new Int32Array(n * 2); }
    const st = this.cellStart, fill = this.cellFill, cm = this.cellMass;
    st.fill(0); cm.fill(0);
    for (let i = 0; i < n; i++) { const c = this.cellOf(R[i].x, R[i].y); this.rockCell[i] = c; st[c + 1]++; cm[c] += R[i].m; }
    for (let c = 0; c < GRID_N * GRID_N; c++) st[c + 1] += st[c];
    fill.set(st.subarray(0, GRID_N * GRID_N));
    for (let i = 0; i < n; i++) this.cellItems[fill[this.rockCell[i]]++] = i;
  }
  /** visit rocks near (x, y) */
  forRocksNear(x: number, y: number, rad: number, fn: (r: Rock) => void) {
    const c0x = Math.max(0, Math.floor((x - rad + ARENA_R) / CELL) + 1), c1x = Math.min(GRID_N - 1, Math.floor((x + rad + ARENA_R) / CELL) + 1);
    const c0y = Math.max(0, Math.floor((y - rad + ARENA_R) / CELL) + 1), c1y = Math.min(GRID_N - 1, Math.floor((y + rad + ARENA_R) / CELL) + 1);
    for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) {
      const c = cy * GRID_N + cx;
      for (let k = this.cellStart[c], e = this.cellStart[c + 1]; k < e; k++) { const r = this.rocks[this.cellItems[k]]; if (!r.dead) fn(r); }
    }
  }
  /** total rock mass in the 3x3 cells around (x, y) */
  massNear(x: number, y: number) {
    const c = this.cellOf(x, y); let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += this.cellMass[c + dy * GRID_N + dx] ?? 0;
    return s;
  }

  // ---------- the tick ----------
  step(dt: number) {
    this.time += dt; this.tick++;
    this.events.length = 0;
    this.rebuildGrid();
    for (const p of this.planets) if (p.alive && p.bot && this.time >= p.think) this.botThink(p);
    for (const p of this.planets) if (p.alive) this.move(p, dt);
    this.moveHoles(dt);
    this.holeGravity(dt);
    this.pullRocks(dt);
    this.planetContacts();
    this.updateShards(dt);
    this.updateRocks(dt);
    // comets streak across now and then
    if (this.time >= this.nextComet) { this.spawnComet(); this.nextComet = this.time + COMET_EVERY * (0.8 + this.rand() * 0.4); }
    // keep the field stocked
    let live = 0; for (const r of this.rocks) if (!r.dead && r.kind === 0 && r.m < 2.1) live++;
    for (let k = 0; k < 6 && live < this.rockTarget; k++, live++) this.spawnRock();
    if (this.tick % 30 === 0) this.rocks = this.rocks.filter(r => !r.dead);
    // bots come back after a short pause
    for (const p of this.planets) if (!p.alive && p.bot && this.time >= p.respawnAt) this.respawn(p);
  }

  respawn(p: Planet) {
    const fresh = this.makePlanet(p.name, true);
    fresh.id = p.id; fresh.look = p.look;
    Object.assign(p, fresh);
    this.setMass(p, this.respawnMass());
    p.bestMass = p.mass;
  }

  private move(p: Planet, dt: number) {
    if (p.frozen) { const k = Math.exp(-2 * dt); p.vx *= k; p.vy *= k; p.x += p.vx * dt; p.y += p.vy * dt; p.spin += dt * 0.3; p.moonSpin += dt * 1.7; return; }
    const m = p.mass;
    // gravity: bigger bodies pull smaller ones in
    let gx = 0, gy = 0, bigNear = false;
    for (const o of this.planets) {
      if (o === p || !o.alive || o.mass < m * 1.1 || this.time < p.grace) continue;   // a fresh spawn can't be dragged anywhere
      const dx = o.x - p.x, dy = o.y - p.y, d2 = dx * dx + dy * dy, ro = radiusOf(o.mass), range = wellOf(ro);
      if (d2 > range * range) continue;
      const d = Math.sqrt(d2) || 1;
      const ramp = Math.min(1, (o.mass / m - 1.1) / 0.4);              // near-equals barely tug
      const fall = 1 - Math.max(0, (d - range * 0.7) / (range * 0.3));  // fades out at the edge of the well
      const a = Math.min(MAX_GRAVITY, G * o.mass / (d2 + ro * ro)) * ramp * fall;
      gx += dx / d * a; gy += dy / d * a;
      if (d < ro * 3.2) bigNear = true;
    }
    p.vx += gx * dt; p.vy += gy * dt;
    if (bigNear) p.nearBig = this.time;

    // steering: the heading swings toward the aim; speed builds toward cruise; extra speed bleeds off slowly
    const burning = p.burn && m > MIN_BURN_MASS;
    const target = p.thrust ? cruiseOf(m) * (burning ? BURN_MULT : 1) : 0;
    let s = Math.hypot(p.vx, p.vy), h = s > 1 ? Math.atan2(p.vy, p.vx) : p.aim;
    if (p.thrust) {
      let da = p.aim - h; da = Math.atan2(Math.sin(da), Math.cos(da));
      const tr = turnOf(m) * (s > cruiseOf(m) * 1.2 ? 0.75 : 1) * dt;   // a little harder to turn when flying fast
      h += Math.max(-tr, Math.min(tr, da));
    }
    if (s < target) s = Math.min(target, s + accelOf(m) * (burning ? 1.8 : 1) * dt);
    else s = target + (s - target) * Math.exp(-(p.thrust ? 0.55 : 1.6) * dt);
    p.vx = Math.cos(h) * s; p.vy = Math.sin(h) * s;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.spin += dt * (0.25 + 8 / radiusOf(m));

    // burning sheds mass as a trail of rubble
    if (burning) {
      const cost = burnCostOf(m) * dt;
      p.mass -= cost;
      p.flingCd = Math.max(p.flingCd, 0);
      if (this.rand() < dt * 14) {
        const r = radiusOf(p.mass), a = h + Math.PI + (this.rand() - 0.5) * 0.6;
        const rock = this.spawnRock(p.x + Math.cos(a) * (r + 8), p.y + Math.sin(a) * (r + 8), burnCostOf(m) / 14 * 0.8);
        rock.hue = p.look.hue; rock.vx = Math.cos(a) * 60; rock.vy = Math.sin(a) * 60; rock.src = p.id; rock.srcUntil = this.time + 1.5;
      }
    }
    // upkeep
    p.mass -= upkeepOf(p.mass) * dt;
    p.bestMass = Math.max(p.bestMass, p.mass);

    // slingshot: well above cruise right after a close pass by a bigger body
    p.slingCd -= dt;
    if (p.slingCd <= 0 && s > cruiseOf(m) * (burning ? BURN_MULT : 1) * SLING_RATIO && this.time - p.nearBig < 1.2) {
      p.slings++; p.slingCd = 3;
      this.events.push({ type: 'sling', a: p, v: s });
    }

    // the arena edge is a soft wall
    const r = radiusOf(p.mass), d = Math.hypot(p.x, p.y), lim = ARENA_R - r;
    if (d > lim) {
      const nx = p.x / d, ny = p.y / d;
      p.x = nx * lim; p.y = ny * lim;
      const vn = p.vx * nx + p.vy * ny;
      if (vn > 0) { p.vx -= nx * vn * 1.6; p.vy -= ny * vn * 1.6; }
    }
    // moons
    p.moonSpin += dt * 1.7;
    p.flingCd -= dt;
    if (p.moonIn >= 0) {
      if (p.moons.length) p.moonIn = MOON_REGROW;
      else if ((p.moonIn -= dt) <= 0) { p.moons.push({ ang: 0 }); p.moonIn = MOON_REGROW; this.events.push({ type: 'regrow', a: p, x: p.x, y: p.y }); }
    }
  }

  moonPos(p: Planet, i: number) {
    const n = Math.max(1, p.moons.length), r = radiusOf(p.mass) * 1.45 + 16;
    const a = p.moonSpin + (i / n) * Math.PI * 2;
    return { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r };
  }

  private pullRocks(dt: number) {
    for (const p of this.planets) {
      if (!p.alive || p.frozen) continue;
      const r = radiusOf(p.mass), range = pullOf(p.mass);
      this.forRocksNear(p.x, p.y, range, rock => {
        const dx = p.x - rock.x, dy = p.y - rock.y, d2 = dx * dx + dy * dy;
        if (d2 > range * range || (rock.src === p.id && this.time < rock.srcUntil)) return;
        const d = Math.sqrt(d2) || 1;
        if (d < r + 4) { this.absorb(p, rock); return; }
        const a = (220 + 1100 * (1 - d / range)) * (rock.kind === 2 ? 0.35 : 1);
        rock.vx += dx / d * a * dt; rock.vy += dy / d * a * dt;
      });
    }
  }

  private absorb(p: Planet, rock: Rock) {
    rock.dead = true;
    if (rock.kind === 1 && p.moons.length < maxMoonsOf(p.mass)) {
      p.moons.push({ ang: 0 }); p.moonsCaught++;
      this.events.push({ type: 'moon', a: p, x: rock.x, y: rock.y });
      return;
    }
    p.mass += rock.m; p.eaten += rock.m;
    p.bestMass = Math.max(p.bestMass, p.mass);
    if (rock.kind === 2) { p.comets++; this.events.push({ type: 'cometEaten', a: p, v: rock.m, x: rock.x, y: rock.y }); }
    else this.events.push({ type: 'rock', a: p, v: rock.m });
  }

  private spawnComet() {
    const a = this.rand() * 6.283, from = { x: Math.cos(a) * (ARENA_R - 150), y: Math.sin(a) * (ARENA_R - 150) };
    const aim = a + Math.PI + (this.rand() - 0.5) * 0.9;
    const c = this.spawnRock(from.x, from.y, 45 + this.rand() * 30, 2);
    c.vx = Math.cos(aim) * 420; c.vy = Math.sin(aim) * 420; c.hue = 5;
    this.events.push({ type: 'comet', a: null, x: c.x, y: c.y });
  }

  private updateRocks(dt: number) {
    for (const r of this.rocks) {
      if (r.dead) continue;
      r.x += r.vx * dt; r.y += r.vy * dt;
      if (r.kind === 2) {
        // comets glide; they burn out after 30 s
        r.vx *= Math.exp(-0.05 * dt); r.vy *= Math.exp(-0.05 * dt);
        if (this.time - r.born > 30) r.dead = true;
      } else {
        // drift settles down; it never quite stops
        const s = Math.hypot(r.vx, r.vy);
        if (s > 22) { const k = Math.exp(-1.4 * dt); r.vx *= k; r.vy *= k; }
      }
      const d = Math.hypot(r.x, r.y);
      if (d > ARENA_R - 20) {
        if (r.kind === 2 && this.time - r.born > 3) { r.dead = true; continue; }
        const nx = r.x / d, ny = r.y / d, vn = r.vx * nx + r.vy * ny;
        if (vn > 0) { r.vx -= nx * vn * 2; r.vy -= ny * vn * 2; }
        r.x = nx * (ARENA_R - 20); r.y = ny * (ARENA_R - 20);
      }
    }
  }

  // ---------- planets meeting planets ----------
  private planetContacts() {
    const P = this.planets;
    for (let i = 0; i < P.length; i++) {
      const a = P[i]; if (!a.alive || a.frozen) continue;
      for (let j = i + 1; j < P.length; j++) {
        const b = P[j]; if (!b.alive || !a.alive || b.frozen) continue;
        const ra = radiusOf(a.mass), rb = radiusOf(b.mass);
        const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy, lim = ra + rb;
        if (d2 > lim * lim) continue;
        const d = Math.sqrt(d2) || 0.01;
        const [big, small] = a.mass >= b.mass ? [a, b] : [b, a];
        const rBig = Math.max(ra, rb), rSmall = Math.min(ra, rb);
        if (canEat(big.mass, small.mass) && this.time >= small.grace && this.time >= big.grace) {
          if (d < rBig - rSmall * 0.3 + 2) this.swallow(big, small);
          continue;   // overlap is allowed while it sinks in
        }
        // near-equals bounce off each other
        const nx = dx / d, ny = dy / d, push = (lim - d) / 2 + 0.5;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rv < 0) {
          const ma = a.mass, mb = b.mass, imp = -1.5 * rv / (1 / ma + 1 / mb);
          a.vx -= nx * imp / ma; a.vy -= ny * imp / ma; b.vx += nx * imp / mb; b.vy += ny * imp / mb;
          if (rv < -120) this.events.push({ type: 'bounce', a, b, x: a.x + nx * ra, y: a.y + ny * ra });
        }
      }
    }
  }

  // ---------- black holes ----------
  private moveHoles(dt: number) {
    for (const h of this.holes) { h.ang += h.speed * dt; h.x = Math.cos(h.ang) * h.orbit; h.y = Math.sin(h.ang) * h.orbit; }
  }

  /** pull at distance d from a hole (0 beyond its reach) */
  holePull(d: number) { return d >= HOLE_RANGE ? 0 : HOLE_PULL * Math.pow(1 - d / HOLE_RANGE, 2) * (HOLE_R * 4 / Math.max(HOLE_R * 4, d) + 0.6); }

  private holeGravity(dt: number) {
    for (const h of this.holes) {
      for (const p of this.planets) {
        if (!p.alive || p.frozen || this.time < p.grace) continue;
        const dx = h.x - p.x, dy = h.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (d > HOLE_RANGE) continue;
        const a = this.holePull(d);
        p.vx += dx / d * a * dt; p.vy += dy / d * a * dt;
        if (d < 420) p.nearBig = this.time;   // a close pass counts as a slingshot
        if (d < HOLE_R + radiusOf(p.mass) * 0.35) this.intoHole(h, p);
      }
      this.forRocksNear(h.x, h.y, 600, r => {
        if (r.dead || r.kind === 2) return;
        const dx = h.x - r.x, dy = h.y - r.y, d = Math.hypot(dx, dy) || 1;
        if (d < HOLE_R) { r.dead = true; return; }
        // rocks spiral in: pulled and swept sideways
        const a = this.holePull(d) * 0.6;
        r.vx += (dx / d * a - dy / d * a * 0.8) * dt; r.vy += (dy / d * a + dx / d * a * 0.8) * dt;
      });
    }
  }

  private intoHole(h: Hole, p: Planet) {
    const m = p.mass;
    this.events.push({ type: 'hole', a: p, v: m, x: h.x, y: h.y });
    this.die(p, null, 'a black hole');
    // half of it comes back out as two jets of rubble
    const back = m * 0.5, n = Math.min(80, Math.max(6, Math.round(back / 2))), each = back / n, axis = this.rand() * 6.283;
    for (let i = 0; i < n; i++) {
      const a = axis + (i % 2 ? Math.PI : 0) + (this.rand() - 0.5) * 0.35, d = HOLE_R + 40 + this.rand() * 40, s = 260 + this.rand() * 420;
      const r = this.spawnRock(h.x + Math.cos(a) * d, h.y + Math.sin(a) * d, each);
      r.vx = Math.cos(a) * s; r.vy = Math.sin(a) * s; r.hue = p.look.hue; r.src = -1; r.srcUntil = this.time + 0.8;
    }
    h.fed += m; h.flare = this.time;
  }

  private swallow(big: Planet, small: Planet) {
    if (small.moons.length) {
      // a moon takes the hit: it is swallowed instead and you're thrown clear
      small.moons.pop();
      big.mass += 3;
      const dx = small.x - big.x, dy = small.y - big.y, d = Math.hypot(dx, dy) || 1;
      const kick = 520 + cruiseOf(small.mass);
      small.vx = dx / d * kick; small.vy = dy / d * kick;
      const out = radiusOf(big.mass) + radiusOf(small.mass) + 2;
      small.x = big.x + dx / d * out; small.y = big.y + dy / d * out;
      small.grace = this.time + 0.9;
      small.slingCd = 3; small.nearBig = -9;   // being thrown clear isn't a slingshot
      this.events.push({ type: 'shield', a: small, b: big, x: small.x, y: small.y, v: 1 });   // v 1: saved from a swallow
      return;
    }
    big.mass += small.mass * 0.85;
    big.kills++;
    big.bestMass = Math.max(big.bestMass, big.mass);
    this.events.push({ type: 'eat', a: big, b: small, v: small.mass });
    this.scatter(small, small.mass * 0.1, small.look.hue);
    this.die(small, big);
  }

  private die(p: Planet, by: Planet | null, what = 'the void') {
    p.alive = false;
    p.killedBy = by ? by.name : what;
    p.respawnAt = this.time + 2 + this.rand() * 2;
    // its moons drift free as moonlets
    for (let i = 0; i < p.moons.length; i++) { const q = this.moonPos(p, i); const r = this.spawnRock(q.x, q.y, 3, 1); r.vx = (q.x - p.x) * 2; r.vy = (q.y - p.y) * 2; }
    p.moons = [];
    this.events.push({ type: 'die', a: p, b: by ?? undefined });
  }

  /** knock mass off a planet as rubble that flies outward */
  private scatter(p: Planet, mass: number, hue: number, dirX = 0, dirY = 0) {
    if (mass <= 0) return;
    const n = Math.min(60, Math.max(3, Math.round(mass / 1.5))), each = mass / n, r = radiusOf(p.mass);
    for (let i = 0; i < n; i++) {
      const a = this.rand() * 6.283, d = r + 6 + this.rand() * r * 0.4;
      const rock = this.spawnRock(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, each);
      const s = 90 + this.rand() * 160;
      rock.vx = Math.cos(a) * s + dirX * 160 + p.vx * 0.5; rock.vy = Math.sin(a) * s + dirY * 160 + p.vy * 0.5;
      rock.hue = hue; rock.src = p.id; rock.srcUntil = this.time + 1.5;
    }
  }

  // ---------- moons as weapons ----------
  /** throw your newest moon along your aim. Returns false when there is nothing to throw */
  fling(p: Planet, angle = p.aim) {
    if (!p.alive || !p.moons.length || p.flingCd > 0) return false;
    // the moon leaves from your edge, straight along the aim
    const r = radiusOf(p.mass) + 12, q = { x: p.x + Math.cos(angle) * r, y: p.y + Math.sin(angle) * r };
    p.moons.pop();
    p.flingCd = 0.35;
    this.shards.push({ x: q.x, y: q.y, vx: Math.cos(angle) * FLING_SPEED + p.vx * 0.5, vy: Math.sin(angle) * FLING_SPEED + p.vy * 0.5, owner: p, power: flingPowerOf(p.mass), shatter: shatterOf(p.mass), life: SHARD_LIFE, hue: p.look.hue });
    this.events.push({ type: 'fling', a: p, x: q.x, y: q.y });
    return true;
  }

  /** what a moon flung now along `angle` would run into, if everyone kept still: the planet, how far, and whether it would shatter */
  flingAim(p: Planet, angle = p.aim): { dx: number; dy: number; dist: number; target: Planet | null; shatters: boolean } {
    const vx = Math.cos(angle) * FLING_SPEED + p.vx * 0.5, vy = Math.sin(angle) * FLING_SPEED + p.vy * 0.5, sp = Math.hypot(vx, vy), dx = vx / sp, dy = vy / sp;
    const r = radiusOf(p.mass) + 12, ox = p.x + Math.cos(angle) * r, oy = p.y + Math.sin(angle) * r;
    let dist = sp * SHARD_LIFE, target: Planet | null = null;
    for (const t of this.planets) {
      if (t === p || !t.alive || t.frozen || this.time < t.grace) continue;
      const rx = t.x - ox, ry = t.y - oy, along = rx * dx + ry * dy, rr = radiusOf(t.mass) + 7, off = Math.abs(rx * dy - ry * dx);
      if (along < 0 || off > rr) continue;
      const d = along - Math.sqrt(rr * rr - off * off);
      if (d < dist) { dist = Math.max(0, d); target = t; }
    }
    return { dx, dy, dist, target, shatters: !!target && target.mass <= shatterOf(p.mass) };
  }

  private updateShards(dt: number) {
    for (let k = this.shards.length - 1; k >= 0; k--) {
      const s = this.shards[k];
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= dt;
      let gone = s.life <= 0 || Math.hypot(s.x, s.y) > ARENA_R;
      if (!gone) for (const t of this.planets) {
        if (!t.alive || t.frozen || t === s.owner || this.time < t.grace) continue;
        const r = radiusOf(t.mass);
        // a target's moons block shards first
        let blocked = false;
        for (let i = 0; i < t.moons.length; i++) {
          const q = this.moonPos(t, i);
          if ((q.x - s.x) ** 2 + (q.y - s.y) ** 2 < 18 * 18) { t.moons.splice(i, 1); blocked = true; break; }
        }
        if (blocked) { this.events.push({ type: 'shield', a: t, b: s.owner, x: s.x, y: s.y }); gone = true; break; }
        const dx = t.x - s.x, dy = t.y - s.y;
        if (dx * dx + dy * dy > (r + 7) ** 2) continue;
        const sp = Math.hypot(s.vx, s.vy) || 1, ux = s.vx / sp, uy = s.vy / sp;
        if (t.mass <= s.shatter) {
          // small enough to shatter outright
          s.owner.kills++; s.owner.shatters++;
          this.events.push({ type: 'shatter', a: s.owner, b: t, v: t.mass, x: t.x, y: t.y });
          this.scatter(t, t.mass * 0.9, t.look.hue, ux, uy);
          this.die(t, s.owner);
        } else {
          const dmg = Math.min(s.power, t.mass * 0.4);
          t.mass -= dmg;
          t.vx += ux * 260 * Math.min(1, s.power / t.mass * 2); t.vy += uy * 260 * Math.min(1, s.power / t.mass * 2);
          this.scatter(t, dmg, t.look.hue, ux, uy);
          this.events.push({ type: 'hit', a: s.owner, b: t, v: dmg, x: s.x, y: s.y });
        }
        gone = true; break;
      }
      if (gone) this.shards.splice(k, 1);
    }
  }

  // ---------- bots ----------
  private botThink(p: Planet) {
    p.think = this.time + 0.12 + (1 - p.skill) * 0.3 + this.rand() * 0.1;
    const r = radiusOf(p.mass), cruise = cruiseOf(p.mass);
    let fx = 0, fy = 0, threat: Planet | null = null, threatD = 1e9, prey: Planet | null = null, preyScore = 0;
    const sense = 500 + p.skill * 500 + r * 2;
    for (const o of this.planets) {
      if (o === p || !o.alive || o.frozen) continue;
      const dx = o.x - p.x, dy = o.y - p.y, d = Math.hypot(dx, dy), ro = radiusOf(o.mass);
      if (d > sense + ro * 4) continue;
      if (canEat(o.mass, p.mass)) {
        // flee: harder the closer and the deeper in its gravity well
        // bots underrate a player: they keep grazing near one unless it is closing in, so hunts can land
        let range = 220 + ro * 3 + p.skill * 200;
        if (!o.bot) { const closing = ((p.vx - o.vx) * dx + (p.vy - o.vy) * dy) / (d || 1); range *= closing > 60 ? BOLD_CLOSING : BOLD; }
        const gap = d - ro - r, danger = Math.max(0, 1 - gap / range);
        if (danger > 0) { fx -= dx / d * danger * 3; fy -= dy / d * danger * 3; }
        if (gap < threatD) { threatD = gap; threat = o; }
      } else if (canEat(p.mass, o.mass) && this.time >= o.grace && this.time - o.born > (o.bot ? 10 : this.mode.newcomer)) {   // newborns get a moment to find their feet; a fresh player a little longer
        const score = o.mass / (1 + d / 300) * (o.moons.length ? 0.5 : 1);
        if (score > preyScore && d < sense) { preyScore = score; prey = o; }
      }
    }
    // the wall
    const dc = Math.hypot(p.x, p.y);
    if (dc > ARENA_R - 350 - r) { fx -= p.x / dc * 2.5; fy -= p.y / dc * 2.5; }
    // black holes: keep well clear (slow giants need a wider berth); careless bots cut it finer
    for (const h of this.holes) {
      const dx = h.x - p.x, dy = h.y - p.y, d = Math.hypot(dx, dy) || 1, berth = 120 + p.skill * 450 + r * 3 + (1 - cruise / 300) * 400;
      const k = Math.max(0, 1 - (d - HOLE_R - r) / berth);
      if (k > 0) { fx -= dx / d * k * 4; fy -= dy / d * k * 4; }
    }

    p.wantBurn = false;
    const flee = Math.hypot(fx, fy);
    if (flee > 0.6) {
      p.aim = Math.atan2(fy, fx) + (this.rand() - 0.5) * (1 - p.skill) * 0.6;
      p.wantBurn = threat !== null && threatD < 120 + p.skill * 100 && p.skill > 0.35 && this.rand() < p.skill;
      // a cornered bot throws a moon at whatever is chasing it
      if (threat && p.moons.length && threatD < 260 && this.rand() < p.skill * 0.6) this.fling(p, Math.atan2(threat.y - p.y, threat.x - p.x));
    } else if (prey && preyScore > Math.max(1.5 + (1 - p.skill) * 4, p.mass * 0.08)) {   // giants don't chase crumbs
      const lead = Math.hypot(prey.x - p.x, prey.y - p.y) / (cruise * 1.4) * p.skill;
      const tx = prey.x + prey.vx * lead, ty = prey.y + prey.vy * lead;
      p.aim = Math.atan2(ty - p.y, tx - p.x);
      const d = Math.hypot(prey.x - p.x, prey.y - p.y);
      p.wantBurn = d < 260 + r && p.skill > 0.45 && p.mass > 60;
      // shatter it if the moon is strong enough, or chip it if it has moons of its own
      if (p.moons.length && d < 650 && (prey.mass < shatterOf(p.mass) || (p.moons.length >= 2 && this.rand() < p.skill * 0.3))) this.fling(p, Math.atan2(ty - p.y, tx - p.x));
    } else {
      // graze: head for the richest patch nearby, keeping the current heading if it is still good
      let best = -1, ba = p.aim;
      for (let k = 0; k < 10; k++) {
        const a = k < 8 ? (k / 8) * Math.PI * 2 : p.aim + (k === 8 ? 0.3 : -0.3);
        for (const dist of [180 + r, 420 + r * 1.5]) {
          const x = p.x + Math.cos(a) * dist, y = p.y + Math.sin(a) * dist;
          if (Math.hypot(x, y) > ARENA_R - 200) continue;
          let v = this.massNear(x, y) / (1 + dist / 600);
          let da = Math.abs(Math.atan2(Math.sin(a - p.aim), Math.cos(a - p.aim)));
          v *= 1 - da / Math.PI * 0.35;   // turning costs time
          if (v > best) { best = v; ba = a; }
        }
      }
      // comets and moonlets are worth a detour
      let lure: Rock | null = null, ld = 900 + p.skill * 600;
      for (const rk of this.rocks) {
        if (rk.dead || rk.kind === 0) continue;
        if (rk.kind === 1 && p.moons.length >= maxMoonsOf(p.mass)) continue;
        const d = Math.hypot(rk.x - p.x, rk.y - p.y);
        if (d < ld) { ld = d; lure = rk; }
      }
      if (lure && this.rand() < 0.4 + p.skill * 0.6) ba = Math.atan2(lure.y + lure.vy * ld / cruise * 0.6 - p.y, lure.x + lure.vx * ld / cruise * 0.6 - p.x);
      p.aim = ba + (this.rand() - 0.5) * (1 - p.skill) * 0.4;
    }
    p.burn = p.wantBurn;
    p.thrust = true;
  }
}
