// Drawing: a glowing space arena on one 2D canvas. Everything expensive is pre-rendered into sprites.
import { World, Planet, ARENA_R, radiusOf, pullOf, canEat, Rock, HOLE_R, HOLE_RANGE, MOON_REGROW } from './world';
import { SURFACES, RINGS, TRAILS, Surface } from './looks';

export const ROCK_COLORS = ['#ff8a5c', '#5cd8ff', '#b4ff6a', '#ff6ad5', '#ffd25c', '#fff1d6'];
const TAU = Math.PI * 2;

function canvas(w: number, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

function glowSprite(color: string, size = 64, core = 0.18) {
  const c = canvas(size), g = c.getContext('2d')!, h = size / 2;
  const gr = g.createRadialGradient(h, h, 0, h, h, h);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(core, color); gr.addColorStop(0.45, color + '55'); gr.addColorStop(1, color + '00');
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  return c;
}
function softGlow(color: string, size = 128) {
  const c = canvas(size), g = c.getContext('2d')!, h = size / 2;
  const gr = g.createRadialGradient(h, h, h * 0.3, h, h, h);
  gr.addColorStop(0, color + '66'); gr.addColorStop(0.5, color + '22'); gr.addColorStop(1, color + '00');
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
  return c;
}

// a cheap repeatable value noise for planet textures
function noise2(seed: number) {
  const N = 64, v = new Float32Array(N * N);
  let s = seed;
  for (let i = 0; i < v.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; v[i] = s / 4294967296; }
  // x wraps every P lattice cells, so a strip sampled over exactly P cells tiles seamlessly
  const at = (x: number, y: number, P: number) => v[((y % N + N) % N) * N + ((x % P + P) % P)];
  return (x: number, y: number, P = N) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi, P), b = at(xi + 1, yi, P), c = at(xi, yi + 1, P), d = at(xi + 1, yi + 1, P);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  };
}
const hex = (c: string) => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** a texture strip 2:1 that wraps horizontally, so scrolling it reads as a planet turning */
function surfaceStrip(s: Surface, seed: number) {
  const W = 256, H = 128, c = canvas(W, H), g = c.getContext('2d')!;
  const img = g.createImageData(W, H), n = noise2(seed), n2 = noise2(seed * 7 + 3);
  const A = hex(s.c[0]), B = hex(s.c[1]), C = hex(s.c[2]);
  const fbm = (x: number, y: number) => n(x, y, 8) * 0.6 + n(x * 2, y * 2, 16) * 0.28 + n2(x * 4, y * 4, 32) * 0.12;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W * 8, v = y / H * 4;
    const f = fbm(u, v), lat = Math.abs(y / H - 0.5) * 2;
    let col: number[];
    switch (s.style) {
      case 'ocean': col = f > 0.55 ? mix(B, mix(B, C, 0.3), (f - 0.55) * 3) : mix(A, mix(A, [255, 255, 255], 0.15), f); if (lat > 0.82) col = mix(col, C, Math.min(1, (lat - 0.82) * 8)); break;
      case 'lava': { const crack = Math.abs(n(u * 2, v * 2, 16) - 0.5) < 0.06 ? 1 : 0; col = crack ? mix(B, C, f) : mix(A, mix(A, B, 0.35), f); break; }
      case 'ice': col = mix(A, C, f * 0.8 + 0.2); if (Math.abs(n2(u * 2, v * 2, 16) - 0.5) < 0.03) col = mix(col, B, 0.8); break;
      case 'bands': { const b = Math.sin(v * 7 + f * 3.5) * 0.5 + 0.5; col = b > 0.66 ? mix(B, C, (b - 0.66) * 2) : mix(A, B, b * 1.4); break; }
      case 'crystal': { const k = Math.floor(f * 6) / 6; col = mix(A, k > 0.5 ? C : B, k); break; }
      case 'grid': { const gx = x % 16 < 1.5 || y % 16 < 1.5; col = gx ? (x + y) % 32 < 16 ? B : C : mix(A, B, f * 0.25); break; }
      case 'void': col = mix(A, B, Math.pow(f, 3) * 2); if (n2(u * 8, v * 8, 64) > 0.93) col = C; break;
      default: col = f > 0.62 ? mix(B, C, (f - 0.62) * 2) : mix(C, B, f * 1.4); col = mix(A, col, 0.55 + f * 0.45);
    }
    const i = (y * W + x) * 4;
    img.data[i] = col[0]; img.data[i + 1] = col[1]; img.data[i + 2] = col[2]; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** light from the upper left, a dark limb and a thin atmosphere rim */
function shadeSprite(glow: string) {
  const S = 256, c = canvas(S), g = c.getContext('2d')!, h = S / 2;
  let gr = g.createRadialGradient(h * 0.62, h * 0.55, h * 0.1, h, h, h);
  gr.addColorStop(0, 'rgba(255,255,255,0.28)'); gr.addColorStop(0.45, 'rgba(255,255,255,0)'); gr.addColorStop(0.8, 'rgba(0,0,10,0.35)'); gr.addColorStop(1, 'rgba(0,0,10,0.75)');
  g.fillStyle = gr; g.beginPath(); g.arc(h, h, h, 0, TAU); g.fill();
  gr = g.createRadialGradient(h, h, h * 0.86, h, h, h);
  gr.addColorStop(0, glow + '00'); gr.addColorStop(1, glow + 'aa');
  g.fillStyle = gr; g.beginPath(); g.arc(h, h, h, 0, TAU); g.fill();
  return c;
}

function starTile(size: number, count: number, seed: number, maxR: number) {
  const c = canvas(size), g = c.getContext('2d')!;
  let s = seed; const r = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  for (let i = 0; i < count; i++) {
    const x = r() * size, y = r() * size, rad = 0.4 + r() * maxR, a = 0.15 + r() * 0.45;
    const tint = r();
    g.fillStyle = tint < 0.15 ? `rgba(160,200,255,${a})` : tint < 0.25 ? `rgba(255,210,170,${a})` : `rgba(255,255,255,${a})`;
    g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
  }
  return c;
}

interface Particle { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
interface Float { x: number; y: number; text: string; color: string; life: number; size: number }
interface Gulp { x: number; y: number; r: number; surface: number; spin: number; eater: Planet; life: number }
interface Wave { x: number; y: number; r: number; max: number; life: number; color: string }

export class Renderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  w = 0; h = 0; dpr = 1;
  cam = { x: 0, y: 0, z: 1 };
  shake = 0;
  private rockSprites = ROCK_COLORS.map(c => glowSprite(c, 48));
  private moonletSprite = glowSprite('#cfe3ff', 64, 0.28);
  private cometSprite = glowSprite('#9ff6ff', 96, 0.22);
  private holeHalo = softGlow('#b05cff', 256);
  private holeDisk = glowSprite('#ff8a3c', 128, 0.05);
  private shardSprite = glowSprite('#ffffff', 64, 0.3);
  private moonSprite: HTMLCanvasElement;
  private strips = new Map<number, HTMLCanvasElement>();
  private shades = new Map<number, HTMLCanvasElement>();
  private glows = new Map<number, HTMLCanvasElement>();
  private stars1 = starTile(512, 160, 11, 1.1);
  private stars2 = starTile(512, 50, 29, 1.8);
  private nebulae: { x: number; y: number; r: number; sprite: HTMLCanvasElement }[] = [];
  private trails = new Map<number, { x: number; y: number }[]>();
  private parts: Particle[] = [];
  private floats: Float[] = [];
  private waves: Wave[] = [];
  private gulps: Gulp[] = [];
  lowFx = false;

  constructor(c: HTMLCanvasElement) {
    this.canvas = c;
    this.ctx = c.getContext('2d', { alpha: false })!;
    // moons: a small grey sphere
    this.moonSprite = canvas(64);
    const g = this.moonSprite.getContext('2d')!;
    const gr = g.createRadialGradient(24, 22, 2, 32, 32, 30);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.5, '#b8c4d8'); gr.addColorStop(1, '#4a5468');
    g.fillStyle = gr; g.beginPath(); g.arc(32, 32, 30, 0, TAU); g.fill();
    const tints = ['#3a1f8a', '#0a5f8a', '#8a1f5f', '#1f6a4a', '#5f3a8a'];
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4, d = 1200 + (i % 3) * 900;
      this.nebulae.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, r: 1400 + (i % 4) * 400, sprite: softGlow(tints[i % tints.length], 256) });
    }
  }

  resize() {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * this.dpr); this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.style.width = this.w + 'px'; this.canvas.style.height = this.h + 'px';
  }

  strip(i: number) { let s = this.strips.get(i); if (!s) { s = surfaceStrip(SURFACES[i], 17 + i * 31); this.strips.set(i, s); } return s; }
  private shade(i: number) { let s = this.shades.get(i); if (!s) { s = shadeSprite(SURFACES[i].glow); this.shades.set(i, s); } return s; }
  private glow(i: number) { let s = this.glows.get(i); if (!s) { s = glowSprite(SURFACES[i].glow, 128, 0.05); this.glows.set(i, s); } return s; }

  // ---------- effects ----------
  burst(x: number, y: number, color: string, n: number, speed: number, size = 3) {
    if (this.lowFx) n = Math.ceil(n / 2);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = speed * (0.3 + Math.random() * 0.7);
      this.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.5 + Math.random() * 0.5, max: 1, color, size });
    }
    if (this.parts.length > 900) this.parts.splice(0, this.parts.length - 900);
  }
  wave(x: number, y: number, max: number, color: string) { this.waves.push({ x, y, r: 0, max, life: 1, color }); }
  /** a swallowed planet shrinks into the one that ate it */
  gulp(victim: Planet, eater: Planet) { this.gulps.push({ x: victim.x, y: victim.y, r: radiusOf(victim.mass), surface: victim.look.surface, spin: victim.spin, eater, life: 1 }); }
  float(x: number, y: number, text: string, color: string, size = 26) { this.floats.push({ x, y, text, color, life: 1.6, size }); }

  // ---------- the frame ----------
  draw(world: World, me: Planet | null, t: number, dt: number, aim: number | null) {
    const ctx = this.ctx, W = this.w, H = this.h;
    // camera: zoom out as you grow
    if (me) {
      const r = radiusOf(me.mass);
      const zt = Math.min(1.25, Math.max(0.16, Math.sqrt(W * H) * 0.9 / (r * 9 + 620)));   // phones see a little less, but bigger
      this.cam.z += (zt - this.cam.z) * Math.min(1, dt * 1.5);
      if (me.alive) { this.cam.x += (me.x - this.cam.x) * Math.min(1, dt * 7); this.cam.y += (me.y - this.cam.y) * Math.min(1, dt * 7); }
    }
    const z = this.cam.z;
    const sx = (Math.random() - 0.5) * this.shake, sy = (Math.random() - 0.5) * this.shake;
    this.shake *= Math.exp(-dt * 8);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#04020b'; ctx.fillRect(0, 0, W, H);

    // nebulae and two star layers, with parallax
    ctx.globalCompositeOperation = 'lighter';
    for (const nb of this.nebulae) {
      const px = W / 2 + (nb.x - this.cam.x) * z * 0.5, py = H / 2 + (nb.y - this.cam.y) * z * 0.5, rr = nb.r * z * 0.5 + 300;
      if (px + rr < 0 || px - rr > W || py + rr < 0 || py - rr > H) continue;
      ctx.drawImage(nb.sprite, px - rr, py - rr, rr * 2, rr * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
    this.tile(this.stars1, 0.18);
    this.tile(this.stars2, 0.4);

    // world space
    ctx.setTransform(this.dpr * z, 0, 0, this.dpr * z, this.dpr * (W / 2 - this.cam.x * z + sx), this.dpr * (H / 2 - this.cam.y * z + sy));
    const vx0 = this.cam.x - W / 2 / z - 60, vx1 = this.cam.x + W / 2 / z + 60, vy0 = this.cam.y - H / 2 / z - 60, vy1 = this.cam.y + H / 2 / z + 60;
    const vis = (x: number, y: number, r: number) => x + r > vx0 && x - r < vx1 && y + r > vy0 && y - r < vy1;

    // arena edge: a glowing boundary and darker space beyond
    ctx.save();
    ctx.beginPath(); ctx.rect(vx0, vy0, vx1 - vx0, vy1 - vy0); ctx.arc(0, 0, ARENA_R, 0, TAU, true);
    ctx.fillStyle = 'rgba(30,0,20,0.55)'; ctx.fill('evenodd'); ctx.restore();
    const pulse = 0.7 + Math.sin(t * 1.6) * 0.15;
    ctx.strokeStyle = `rgba(120,160,255,${0.12 * pulse})`; ctx.lineWidth = 40;
    ctx.beginPath(); ctx.arc(0, 0, ARENA_R + 10, 0, TAU); ctx.stroke();
    ctx.strokeStyle = `rgba(150,190,255,${0.6 * pulse})`; ctx.lineWidth = 4 / Math.max(0.4, z);
    ctx.beginPath(); ctx.arc(0, 0, ARENA_R, 0, TAU); ctx.stroke();

    // black holes: a purple halo, a spinning accretion disk, a black core
    for (const h of world.holes) {
      if (!vis(h.x, h.y, HOLE_RANGE)) continue;
      const flare = Math.max(0, 1 - (world.time - h.flare) / 1.6);
      ctx.globalCompositeOperation = 'lighter';
      const hr = 420 + flare * 200;
      ctx.globalAlpha = 0.8 + flare * 0.2; ctx.drawImage(this.holeHalo, h.x - hr, h.y - hr, hr * 2, hr * 2);
      ctx.globalAlpha = 0.55 + flare * 0.45; ctx.drawImage(this.holeDisk, h.x - 170, h.y - 170, 340, 340);
      for (let i = 0; i < 7; i++) {
        const rr = HOLE_R + 14 + i * 13, a0 = t * (2.6 - i * 0.25) + i * 1.7;
        ctx.strokeStyle = i % 2 ? 'rgba(255,150,70,0.55)' : 'rgba(255,90,200,0.45)'; ctx.lineWidth = 7 - i * 0.6;
        ctx.beginPath(); ctx.arc(h.x, h.y, rr, a0, a0 + 2.2 + (i % 3) * 0.6); ctx.stroke();
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
      ctx.fillStyle = '#000000'; ctx.beginPath(); ctx.arc(h.x, h.y, HOLE_R, 0, TAU); ctx.fill();
      ctx.strokeStyle = `rgba(255,220,180,${0.7 + flare * 0.3})`; ctx.lineWidth = 2.5; ctx.stroke();
      // where the pull starts to win: a dashed warning ring
      ctx.setLineDash([14 / z, 14 / z]); ctx.strokeStyle = 'rgba(190,120,255,0.25)'; ctx.lineWidth = 2 / z;
      ctx.beginPath(); ctx.arc(h.x, h.y, HOLE_RANGE * 0.42, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    }

    // gravity wells of planets that could swallow you: a faint warning ring
    if (me && me.alive) {
      ctx.setLineDash([10 / z, 12 / z]);
      for (const p of world.planets) {
        if (!p.alive || p === me || !canEat(p.mass, me.mass)) continue;
        const rr = radiusOf(p.mass) * 3.2;
        if (!vis(p.x, p.y, rr)) continue;
        ctx.strokeStyle = 'rgba(255,90,110,0.22)'; ctx.lineWidth = 2 / z;
        ctx.beginPath(); ctx.arc(p.x, p.y, rr, 0, TAU); ctx.stroke();
      }
      ctx.setLineDash([]);
      // your own pull range, faint
      ctx.strokeStyle = 'rgba(160,220,255,0.07)'; ctx.lineWidth = 1.5 / z;
      ctx.beginPath(); ctx.arc(me.x, me.y, pullOf(me.mass), 0, TAU); ctx.stroke();
    }

    // trails under everything that moves
    for (const p of world.planets) if (p.alive) this.drawTrail(p, t, vis);

    // rocks
    ctx.globalCompositeOperation = 'lighter';
    const tiny = z < 0.3;
    for (const r of world.rocks) {
      if (r.dead || !vis(r.x, r.y, 40)) continue;
      if (r.kind === 2) { this.drawComet(r, t); continue; }
      if (r.kind === 1) { const s = 16 + Math.sin(t * 4 + r.x) * 3; ctx.drawImage(this.moonletSprite, r.x - s, r.y - s, s * 2, s * 2); continue; }
      const s = (5 + Math.sqrt(r.m) * 6) * (tiny ? 1.6 : 1);
      ctx.drawImage(this.rockSprites[r.hue], r.x - s, r.y - s, s * 2, s * 2);
    }
    ctx.globalCompositeOperation = 'source-over';

    // swallowed planets sinking into their eaters
    for (let i = this.gulps.length - 1; i >= 0; i--) {
      const g = this.gulps[i];
      g.life -= dt * 3; if (g.life <= 0) { this.gulps.splice(i, 1); continue; }
      const k = 1 - g.life, ex = g.eater.x, ey = g.eater.y;
      const x = g.x + (ex - g.x) * k * k, y = g.y + (ey - g.y) * k * k, r = g.r * g.life;
      if (!vis(x, y, r)) continue;
      const strip = this.strip(g.surface), sw = r * 4, off = ((g.spin * r * 0.6) % sw + sw) % sw;
      ctx.save(); ctx.globalAlpha = g.life; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.clip();
      ctx.drawImage(strip, x - r - off, y - r, sw, r * 2); ctx.drawImage(strip, x - r - off + sw, y - r, sw, r * 2);
      ctx.restore();
    }
    // planets, smallest first
    const order = world.planets.filter(p => p.alive && vis(p.x, p.y, radiusOf(p.mass) * 2.4)).sort((a, b) => a.mass - b.mass);
    for (const p of order) this.drawPlanet(world, p, t, p === me, me);
    if (me && me.alive && me.moons.length && aim !== null) this.drawFlingAim(world, me, t);

    // flung moons
    ctx.globalCompositeOperation = 'lighter';
    for (const s of world.shards) {
      if (!vis(s.x, s.y, 60)) continue;
      const sp = Math.hypot(s.vx, s.vy) || 1;
      ctx.strokeStyle = ROCK_COLORS[s.hue] + 'aa'; ctx.lineWidth = 10; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx / sp * 70, s.y - s.vy / sp * 70); ctx.stroke();
      ctx.drawImage(this.shardSprite, s.x - 22, s.y - 22, 44, 44);
    }

    // particles and waves
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const q = this.parts[i];
      q.life -= dt; if (q.life <= 0) { this.parts.splice(i, 1); continue; }
      q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= Math.exp(-dt * 2); q.vy *= Math.exp(-dt * 2);
      ctx.globalAlpha = Math.min(1, q.life * 2);
      ctx.fillStyle = q.color;
      ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i];
      w.life -= dt * 1.6; if (w.life <= 0) { this.waves.splice(i, 1); continue; }
      w.r = w.max * (1 - w.life * w.life);
      ctx.strokeStyle = w.color; ctx.globalAlpha = w.life * 0.8; ctx.lineWidth = 6 * w.life / z + 1;
      ctx.beginPath(); ctx.arc(w.x, w.y, w.r, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // names
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // the biggest planet wears a crown
    let king: Planet | null = null;
    for (const p of world.planets) if (p.alive && (!king || p.mass > king.mass)) king = p;
    if (king && vis(king.x, king.y, radiusOf(king.mass) * 2)) {
      const r = radiusOf(king.mass), fs = Math.max(22, r * 0.5);
      ctx.font = `${fs.toFixed(0)}px system-ui, "Segoe UI Emoji", sans-serif`;
      ctx.fillText('👑', king.x, king.y - r - fs * 0.75 + Math.sin(t * 2.5) * fs * 0.08);
    }
    for (const p of order) {
      if (p === me) continue;
      const r = radiusOf(p.mass), fs = Math.max(12, r * 0.32) / Math.max(0.55, z) * Math.min(1, z * 1.4 + 0.3);
      ctx.font = `700 ${fs.toFixed(1)}px system-ui, sans-serif`;
      const edible = me && me.alive && canEat(me.mass, p.mass), danger = me && me.alive && canEat(p.mass, me.mass);
      ctx.fillStyle = edible ? 'rgba(170,255,190,0.9)' : danger ? 'rgba(255,150,160,0.9)' : 'rgba(230,236,255,0.85)';
      ctx.fillText(p.name, p.x, p.y + r + fs * 0.9);
    }

    // floating text
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.life -= dt; if (f.life <= 0) { this.floats.splice(i, 1); continue; }
      f.y -= dt * 40 / z;
      ctx.globalAlpha = Math.min(1, f.life * 1.5);
      ctx.font = `800 ${(f.size / z).toFixed(1)}px system-ui, sans-serif`;
      ctx.lineWidth = 4 / z; ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y);
    }
    ctx.globalAlpha = 1;

    // aim hint: a small chevron where you're heading
    if (me && me.alive && aim !== null) {
      const r = radiusOf(me.mass) + 26 / z;
      const ax = me.x + Math.cos(aim) * r, ay = me.y + Math.sin(aim) * r, s = 9 / z;
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath(); ctx.moveTo(ax + Math.cos(aim) * s, ay + Math.sin(aim) * s);
      ctx.lineTo(ax + Math.cos(aim + 2.4) * s, ay + Math.sin(aim + 2.4) * s); ctx.lineTo(ax + Math.cos(aim - 2.4) * s, ay + Math.sin(aim - 2.4) * s); ctx.fill();
    }

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (me && me.alive) this.cometPointers(world, t);
  }

  /** a comet off screen gets a cyan arrow on the edge pointing to it, so you can give chase */
  private cometPointers(world: World, t: number) {
    const ctx = this.ctx, W = this.w, H = this.h, z = this.cam.z;
    // pin to the screen edge, then slide out of the HUD corners (scores, leaderboard, burn, fling and minimap)
    const small = W < 520 || H < 560, mx = 44, top = H < 560 ? 72 : small ? 140 : 96;
    const topR = H < 560 ? 145 : small ? 175 : 255, botR = H < 560 ? H - 150 : small ? 230 : 250, botL = 150, side = 190;   // a sideways phone leaves a slot between leaderboard and fling
    for (const r of world.rocks) {
      if (r.dead || r.kind !== 2) continue;
      const px = W / 2 + (r.x - this.cam.x) * z, py = H / 2 + (r.y - this.cam.y) * z;
      if (px > -20 && px < W + 20 && py > -20 && py < H + 20) continue;   // on screen: the comet shows itself
      const dx = px - W / 2, dy = py - H / 2, a = Math.atan2(dy, dx);
      const kx = dx ? (W / 2 - mx) / Math.abs(dx) : Infinity;
      const ky = dy > 0 ? (H / 2 - mx) / dy : dy < 0 ? (H / 2 - top) / -dy : Infinity;
      const k = Math.min(kx, ky, 1);
      let ex = W / 2 + dx * k, ey = H / 2 + dy * k;
      if (ex > W - side) ey = Math.min(Math.max(ey, topR), Math.max(topR, H - botR));
      else if (ex < 130) ey = Math.min(ey, H - botL);
      if (W >= 520 && Math.abs(ex - W / 2) < 80) ey = Math.max(ey, 104);   // pause and mute sit top centre on wide screens
      const pulse = 0.75 + Math.sin(t * 6) * 0.25;
      ctx.save(); ctx.translate(ex, ey); ctx.globalAlpha = pulse;
      ctx.drawImage(this.cometSprite, -44, -44, 88, 88);
      ctx.fillStyle = '#e8feff'; ctx.font = '700 18px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('☄', 0, 1);
      ctx.rotate(a); ctx.fillStyle = '#bff9ff'; ctx.strokeStyle = 'rgba(4,2,16,0.6)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(30, 0); ctx.lineTo(15, -10); ctx.lineTo(15, 10); ctx.closePath(); ctx.stroke(); ctx.fill();
      ctx.restore();
    }
  }

  private tile(img: HTMLCanvasElement, par: number) {
    const ctx = this.ctx, S = 512, ox = -((this.cam.x * par * this.cam.z) % S + S) % S, oy = -((this.cam.y * par * this.cam.z) % S + S) % S;
    for (let y = oy; y < this.h; y += S) for (let x = ox; x < this.w; x += S) ctx.drawImage(img, x, y);
  }

  private drawComet(r: Rock, t: number) {
    const ctx = this.ctx, sp = Math.hypot(r.vx, r.vy) || 1, ux = r.vx / sp, uy = r.vy / sp, len = 260;
    const gr = ctx.createLinearGradient(r.x, r.y, r.x - ux * len, r.y - uy * len);
    gr.addColorStop(0, 'rgba(160,250,255,0.85)'); gr.addColorStop(1, 'rgba(120,180,255,0)');
    ctx.strokeStyle = gr; ctx.lineCap = 'round';
    ctx.lineWidth = 26; ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x - ux * len, r.y - uy * len); ctx.stroke();
    const s = 46 + Math.sin(t * 9) * 5;
    ctx.drawImage(this.cometSprite, r.x - s, r.y - s, s * 2, s * 2);
  }

  private drawTrail(p: Planet, t: number, vis: (x: number, y: number, r: number) => boolean) {
    const kind = TRAILS[p.look.trail]?.kind ?? 'none';
    let tr = this.trails.get(p.id);
    if (kind === 'none') { if (tr) this.trails.delete(p.id); return; }
    if (!tr) { tr = []; this.trails.set(p.id, tr); }
    const last = tr[0];
    if (!last || Math.hypot(last.x - p.x, last.y - p.y) > 8) { tr.unshift({ x: p.x, y: p.y }); if (tr.length > 34) tr.pop(); }
    if (!vis(p.x, p.y, 900)) return;
    const ctx = this.ctx, r = radiusOf(p.mass), col = SURFACES[p.look.surface].glow;
    ctx.globalCompositeOperation = 'lighter';
    if (kind === 'spark' || kind === 'stardust' || kind === 'embers') {
      for (let i = 2; i < tr.length; i += 2) {
        const q = tr[i], a = 1 - i / tr.length, s = (kind === 'spark' ? 3 : 4) + r * (kind === 'embers' ? 0.12 : 0.08) * a;
        ctx.globalAlpha = a * (kind === 'spark' ? 0.8 : 0.6 + 0.4 * Math.sin(t * 10 + i));
        ctx.fillStyle = kind === 'stardust' ? ROCK_COLORS[i % ROCK_COLORS.length] : kind === 'embers' ? (i % 6 === 0 ? '#ffd25a' : i % 4 === 0 ? '#ff3b1f' : '#ff7a2a') : col;
        ctx.fillRect(q.x - s / 2 + Math.sin(i * 7.1) * r * 0.4, q.y - s / 2 + Math.cos(i * 5.3) * r * 0.4, s, s);
      }
    } else {
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      for (let i = 1; i < tr.length; i++) {
        const a = 1 - i / tr.length;
        ctx.globalAlpha = a * (kind === 'aurora' ? 0.35 : 0.5);
        ctx.strokeStyle = kind === 'ribbon' ? ROCK_COLORS[Math.floor(i / 4) % ROCK_COLORS.length] : kind === 'aurora' ? `hsl(${(t * 60 + i * 9) % 360},90%,65%)` : col;
        ctx.lineWidth = (kind === 'comet' ? r * 1.6 : kind === 'aurora' ? r * 2 : r * 0.6) * a;
        ctx.beginPath(); ctx.moveTo(tr[i - 1].x, tr[i - 1].y); ctx.lineTo(tr[i].x, tr[i].y); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }

  private drawRing(p: Planet, r: number, front: boolean, t: number) {
    const kind = RINGS[p.look.ring]?.kind ?? 'none';
    if (kind === 'none') return;
    const ctx = this.ctx, tilt = 0.32, rot = -0.35;
    const from = front ? 0 : Math.PI, to = front ? Math.PI : TAU;
    const one = (rr: number, w: number, color: string) => {
      ctx.strokeStyle = color; ctx.lineWidth = w;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, rr, rr * tilt, rot, from, to); ctx.stroke();
    };
    const col = SURFACES[p.look.surface].glow;
    switch (kind) {
      case 'thin': one(r * 1.7, r * 0.08, col + 'cc'); break;
      case 'dust': one(r * 1.6, r * 0.28, col + '44'); one(r * 1.85, r * 0.1, col + '66'); break;
      case 'double': one(r * 1.55, r * 0.12, col + 'bb'); one(r * 1.95, r * 0.1, '#ffffffaa'); break;
      case 'halo': ctx.globalCompositeOperation = 'lighter'; one(r * 1.8, r * 0.18, `rgba(255,240,180,${0.5 + 0.2 * Math.sin(t * 3)})`); ctx.globalCompositeOperation = 'source-over'; break;
      case 'prism': for (let k = 0; k < 4; k++) one(r * (1.5 + k * 0.14), r * 0.07, `hsla(${(t * 50 + k * 70) % 360},90%,65%,0.8)`); break;
      case 'crown': {
        one(r * 1.75, r * 0.1, '#ffd34acc');
        if (front) for (let k = 0; k < 7; k++) {
          const a = t * 0.8 + k / 7 * TAU, x = p.x + Math.cos(a) * r * 1.75, y = p.y + Math.sin(a) * r * 1.75 * tilt;
          if (Math.sin(a) < 0) continue;
          ctx.fillStyle = '#ffe58a'; ctx.beginPath(); ctx.arc(x, y, r * 0.08, 0, TAU); ctx.fill();
        }
      }
    }
  }

  /** a dotted line where your next moon would fly: faint and short with nothing in the way, bright and ringed when it would hit (gold means it shatters) */
  private drawFlingAim(world: World, me: Planet, t: number) {
    const ctx = this.ctx, f = world.flingAim(me), z = this.cam.z, r0 = radiusOf(me.mass) + 16 / z, col = f.shatters ? '#ffd25c' : '#cfe3ff';
    const seen = f.target && f.dist < 900, len = seen ? f.dist : 120 / z;
    ctx.fillStyle = col;
    for (let d = r0 + (t * 60) % (16 / z), n = 0; d < r0 + len && n < 80; d += 16 / z, n++) {
      ctx.globalAlpha = (seen ? 0.75 : 0.3) * (seen ? 1 : 1 - (d - r0) / len);
      ctx.beginPath(); ctx.arc(me.x + f.dx * d, me.y + f.dy * d, (seen ? 2.4 : 1.8) / z, 0, TAU); ctx.fill();
    }
    if (seen) {
      const q = f.target!, R = radiusOf(q.mass) + 12 / z;
      ctx.globalAlpha = 0.9; ctx.strokeStyle = col; ctx.lineWidth = 3 / z;
      for (let i = 0; i < 4; i++) { const a = t * 1.2 + i * TAU / 4; ctx.beginPath(); ctx.arc(q.x, q.y, R, a, a + 0.7); ctx.stroke(); }
    }
    ctx.globalAlpha = 1;
  }

  private drawPlanet(world: World, p: Planet, t: number, isMe: boolean, me: Planet | null) {
    const ctx = this.ctx, r = radiusOf(p.mass), si = p.look.surface;
    const ghost = t < 0 || world.time < p.grace;
    if (ghost) ctx.globalAlpha = 0.5 + 0.3 * Math.sin(t * 14);
    ctx.globalCompositeOperation = 'lighter';
    const gs = r * 2.6;
    ctx.drawImage(this.glow(si), p.x - gs, p.y - gs, gs * 2, gs * 2);
    ctx.globalCompositeOperation = 'source-over';
    this.drawRing(p, r, false, t);
    // the surface turns
    const strip = this.strip(si), sw = r * 4, off = ((p.spin * r * 0.6) % sw + sw) % sw;
    ctx.save();
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.clip();
    ctx.drawImage(strip, p.x - r - off, p.y - r, sw, r * 2);
    ctx.drawImage(strip, p.x - r - off + sw, p.y - r, sw, r * 2);
    ctx.restore();
    ctx.drawImage(this.shade(si), p.x - r, p.y - r, r * 2, r * 2);
    this.drawRing(p, r, true, t);
    if (isMe && !p.moons.length && p.moonIn > 0) {   // the next moon forming
      const k = 1 - p.moonIn / MOON_REGROW, q = world.moonPos(p, 0);
      ctx.globalAlpha = 0.25 + 0.4 * k; ctx.fillStyle = '#cfe3ff';
      ctx.beginPath(); ctx.arc(q.x, q.y, 2 + 7 * k, 0, TAU); ctx.fill(); ctx.globalAlpha = 1;
    }
    // moons
    for (let i = 0; i < p.moons.length; i++) {
      const q = world.moonPos(p, i), s = 9 + Math.min(6, r * 0.04);
      ctx.drawImage(this.moonSprite, q.x - s, q.y - s, s * 2, s * 2);
    }
    // burning: a jet out the back
    if (p.burn && p.mass > 25) {
      const sp = Math.hypot(p.vx, p.vy) || 1, ux = -p.vx / sp, uy = -p.vy / sp;
      ctx.globalCompositeOperation = 'lighter';
      for (let k = 0; k < 3; k++) {
        const d = r + 6 + k * r * 0.35 + Math.random() * 6;
        ctx.globalAlpha = 0.7 - k * 0.2;
        ctx.drawImage(this.rockSprites[1], p.x + ux * d - r * 0.5, p.y + uy * d - r * 0.5, r, r);
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    }
    // you: a soft marker ring
    if (isMe) {
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2 / this.cam.z;
      ctx.beginPath(); ctx.arc(p.x, p.y, r + 6 / this.cam.z, 0, TAU); ctx.stroke();
    } else if (me && me.alive && canEat(me.mass, p.mass)) {
      ctx.strokeStyle = 'rgba(140,255,170,0.35)'; ctx.lineWidth = 2 / this.cam.z;
      ctx.beginPath(); ctx.arc(p.x, p.y, r + 4 / this.cam.z, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /** the minimap: planets as dots, you in white, comets in cyan */
  minimap(world: World, me: Planet | null, x: number, y: number, size: number) {
    const ctx = this.ctx, k = size / 2 / ARENA_R, cx = x + size / 2, cy = y + size / 2;
    ctx.fillStyle = 'rgba(8,10,30,0.6)'; ctx.beginPath(); ctx.arc(cx, cy, size / 2, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(150,190,255,0.5)'; ctx.lineWidth = 1.5; ctx.stroke();
    for (const p of world.planets) {
      if (!p.alive) continue;
      const r = Math.max(1.5, radiusOf(p.mass) * k * 1.6);
      ctx.fillStyle = p === me ? '#ffffff' : me && canEat(p.mass, me.mass) ? '#ff6a7a' : SURFACES[p.look.surface].glow;
      ctx.beginPath(); ctx.arc(cx + p.x * k, cy + p.y * k, r, 0, TAU); ctx.fill();
    }
    for (const h of world.holes) {
      ctx.fillStyle = '#000000'; ctx.strokeStyle = '#c88cff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(cx + h.x * k, cy + h.y * k, 4.5, 0, TAU); ctx.fill(); ctx.stroke();
    }
    for (const r of world.rocks) if (!r.dead && r.kind === 2) {
      ctx.fillStyle = '#9ff6ff'; ctx.beginPath(); ctx.arc(cx + r.x * k, cy + r.y * k, 3, 0, TAU); ctx.fill();
    }
  }

  /** a still planet for the menu and the locker */
  preview(c: HTMLCanvasElement, surface: number, ring: number, t: number) {
    const g = c.getContext('2d')!, S = c.width, r = S * 0.26, p = { x: S / 2, y: S / 2 };
    g.clearRect(0, 0, S, S);
    const saved = this.ctx; this.ctx = g;
    const fake = { look: { surface, ring, trail: 0, hue: 0 }, x: p.x, y: p.y, mass: 0, spin: t * 0.6 } as unknown as Planet;
    g.globalCompositeOperation = 'lighter';
    g.drawImage(this.glow(surface), p.x - r * 2.2, p.y - r * 2.2, r * 4.4, r * 4.4);
    g.globalCompositeOperation = 'source-over';
    this.drawRing(fake, r, false, t);
    const strip = this.strip(surface), sw = r * 4, off = ((t * 0.6 * r * 0.6) % sw + sw) % sw;
    g.save(); g.beginPath(); g.arc(p.x, p.y, r, 0, TAU); g.clip();
    g.drawImage(strip, p.x - r - off, p.y - r, sw, r * 2); g.drawImage(strip, p.x - r - off + sw, p.y - r, sw, r * 2);
    g.restore();
    g.drawImage(this.shade(surface), p.x - r, p.y - r, r * 2, r * 2);
    this.drawRing(fake, r, true, t);
    this.ctx = saved;
  }
}
