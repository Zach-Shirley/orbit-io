import './style.css';
import { World, MODES, Mode, Planet, radiusOf, ROUND_SECS, EAT_RATIO, START_MASS, MOON_REGROW, HOLE_RANGE } from './world';
import { Renderer, ROCK_COLORS } from './render';
import { SURFACES, RINGS, TRAILS, FREE_SURFACES, FREE_RINGS, FREE_TRAILS, ACHIEVEMENTS, RunFacts, Lifetime } from './looks';
import { initAudio, sfx, setMusic, setSfx, suspend } from './audio';

// ---------- saves: every key is prefixed with the game id ----------
const PREFIX = 'orbit-io.';
const store = {
  get<T>(k: string, d: T): T { try { const v = localStorage.getItem(PREFIX + k); return v === null ? d : JSON.parse(v) as T; } catch { return d; } },
  set(k: string, v: unknown) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = (n: number) => Math.round(n).toLocaleString();
const clampInt = (v: unknown, n: number, d = 0) => typeof v === 'number' && v >= 0 && v < n ? Math.floor(v) : d;

let mode: Mode = MODES.find(m => m.id === store.get('mode', 'normal')) ?? MODES[1];
let timed = store.get<boolean>('timed', false) === true;
let holesOn = store.get<boolean>('holes', true) !== false;
// the daily challenge: everyone gets the same arena and starting field for the day; timed, black holes on
let daily = false;
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayKey = () => dayOf(new Date());
const dailyMode = (k: string) => MODES[Math.floor(Date.UTC(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)) / 864e5) % MODES.length];
const dailySeed = (k: string) => { let h = 2166136261; for (const ch of 'orbit-io:' + k) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
interface DailyRec { day: string; best: number; plays: number; streak: number; last: string }
function dailyRec(): DailyRec {
  const r = store.get<Partial<DailyRec>>('daily', {}), k = dayKey(), ok = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v);
  const num = (v: unknown) => typeof v === 'number' && v >= 0 && isFinite(v) ? v : 0;
  const rec: DailyRec = { day: ok(r.day) ? r.day : '', best: num(r.best), plays: num(r.plays), streak: num(r.streak), last: ok(r.last) ? r.last : '' };
  if (rec.day !== k) { rec.day = k; rec.best = 0; rec.plays = 0; }
  return rec;
}
const arena = (m: Mode) => holesOn ? m : { ...m, holes: 0 };
const savedLook = store.get<Record<string, unknown>>('look', {});
const look = { surface: clampInt(savedLook.surface, SURFACES.length), ring: clampInt(savedLook.ring, RINGS.length), trail: clampInt(savedLook.trail, TRAILS.length, 1) };
const done = new Set(store.get<string[]>('ach', []).filter(id => ACHIEVEMENTS.some(a => a.id === id)));
const life: Lifetime = { rounds: 0, kills: 0, comets: 0, ...store.get<Partial<Lifetime>>('life', {}) };
let soundOn = store.get<boolean>('sound', true) !== false;
let musicOn = store.get<boolean>('music', true) !== false;

// what is unlocked follows from the achievements done
function unlocked(type: 'surface' | 'ring' | 'trail', i: number) {
  const free = type === 'surface' ? FREE_SURFACES : type === 'ring' ? FREE_RINGS : FREE_TRAILS;
  if (i < free) return true;
  const id = (type === 'surface' ? SURFACES : type === 'ring' ? RINGS : TRAILS)[i].id;
  return ACHIEVEMENTS.some(a => a.unlock.type === type && a.unlock.id === id && done.has(a.id));
}
const needFor = (type: string, id: string) => ACHIEVEMENTS.filter(a => a.unlock.type === type && a.unlock.id === id).map(a => a.text).join(' or ');
if (!unlocked('surface', look.surface)) look.surface = 0;
if (!unlocked('ring', look.ring)) look.ring = 0;
if (!unlocked('trail', look.trail)) look.trail = 1;

// ---------- world and renderer ----------
const R = new Renderer($<HTMLCanvasElement>('game'));
R.resize();
window.addEventListener('resize', () => R.resize());
let world = new World(arena(mode), (Math.random() * 1e9) | 0);
let me: Planet | null = null;
let state: 'menu' | 'play' | 'dead' | 'paused' = 'menu';
let roundStart = 0, deadAt = 0, overShown = false;
let facts: RunFacts = freshFacts();
let peakRank = 99, newUnlocks: string[] = [];
function freshFacts(): RunFacts { return { mass: START_MASS, kills: 0, moons: 0, slings: 0, comets: 0, shatters: 0, rank1: false, secs: 0, timedWin: false, timedTop3: false, mode: mode.id, shields: 0 }; }
// menu backdrop: the arena runs on its own behind the menu
R.cam.x = 0; R.cam.y = 0; R.cam.z = 0.35;

// ---------- input ----------
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');
let aim = 0, aimSet = false, burnHeld = false, keyTurn = 0;
let mouse = { x: 0, y: 0, on: false };
const canvas = $<HTMLCanvasElement>('game');
// the mouse steers until the screen is touched, and again once it really moves; browsers send stand-in mouse events just after a touch, so those don't count
let touchAt = -1e9;
for (const ev of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const) window.addEventListener(ev, () => { touchAt = performance.now(); mouse.on = false; }, { capture: true, passive: true });
canvas.addEventListener('mousemove', e => {
  if (stickId !== null || performance.now() - touchAt < 800 || (!mouse.on && e.clientX === mouse.x && e.clientY === mouse.y)) return;
  mouse = { x: e.clientX, y: e.clientY, on: true };
});
canvas.addEventListener('mousedown', e => { if (state !== 'play') return; if (e.button === 2) doFling(); else burnHeld = true; });
window.addEventListener('mouseup', e => { if (e.button !== 2) burnHeld = false; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
// touch: a floating stick wherever your thumb lands
const stick = $('stick'), knob = stick.firstElementChild as HTMLElement;
let stickId: number | null = null, sx0 = 0, sy0 = 0;
canvas.addEventListener('touchstart', e => {
  if (state !== 'play') return;
  for (const t of Array.from(e.changedTouches)) if (stickId === null) {
    stickId = t.identifier; sx0 = t.clientX; sy0 = t.clientY;
    stick.style.left = sx0 + 'px'; stick.style.top = sy0 + 'px'; knob.style.transform = ''; stick.hidden = false;
  }
  e.preventDefault();
}, { passive: false });
canvas.addEventListener('touchmove', e => {
  for (const t of Array.from(e.changedTouches)) if (t.identifier === stickId) {
    const dx = t.clientX - sx0, dy = t.clientY - sy0, d = Math.hypot(dx, dy);
    if (d > 8) { aim = Math.atan2(dy, dx); aimSet = true; }
    const k = Math.min(1, 34 / (d || 1));
    knob.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  }
  e.preventDefault();
}, { passive: false });
const endTouch = (e: TouchEvent) => { for (const t of Array.from(e.changedTouches)) if (t.identifier === stickId) { stickId = null; stick.hidden = true; } };
canvas.addEventListener('touchend', endTouch); canvas.addEventListener('touchcancel', endTouch);
const burnBtn = $('burn-btn'), flingBtn = $('fling-btn');
burnBtn.addEventListener('pointerdown', e => { e.preventDefault(); burnHeld = true; burnBtn.classList.add('held'); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave'] as const) burnBtn.addEventListener(ev, () => { burnHeld = false; burnBtn.classList.remove('held'); });
flingBtn.addEventListener('pointerdown', e => { e.preventDefault(); doFling(); });

const keys = new Set<string>();
window.addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if ((e.target as HTMLElement)?.tagName === 'INPUT') { if (k === 'enter') { e.preventDefault(); startRun(); } return; }
  if (e.repeat && (k === 'enter' || k === 'p' || k === 'escape' || k === 'm' || k === 'f' || k === 'e')) return;
  keys.add(k);
  if (k === ' ' || k === 'w' || k === 'arrowup') { burnHeld = true; e.preventDefault(); }
  if (k === 'f' || k === 'e' || k === 'shift') doFling();
  if (k === 'p' || (k === 'escape' && (state === 'play' || state === 'paused' && !$('paused').hidden))) togglePause();
  else if (k === 'escape') { if (!$('how').hidden || !$('achs').hidden || !$('locker').hidden) show('menu'); }
  if (k === 'm') toggleMute();
  if (k === 'enter' && (state === 'menu' && !$('menu').hidden || state === 'dead' && overShown)) { e.preventDefault(); startRun(); }
});
window.addEventListener('keyup', e => {
  const k = e.key.toLowerCase(); keys.delete(k);
  if (k === ' ' || k === 'w' || k === 'arrowup') burnHeld = false;
});
window.addEventListener('blur', () => { burnHeld = false; keys.clear(); });

function doFling() {
  if (state !== 'play' || !me || !me.alive) return;
  // the throw happens between world steps, so its sound is played here rather than from the step's events
  if (world.fling(me, me.aim)) sfx.fling();
  else if (!me.moons.length) toast(`☾ New moon in ${Math.ceil(me.moonIn)} s, or grab a pale moonlet`);
}

// ---------- overlays ----------
type Ov = 'menu' | 'how' | 'achs' | 'locker' | 'paused' | 'over' | null;
function show(id: Ov) {
  for (const o of ['menu', 'how', 'achs', 'locker', 'paused', 'over']) $(o).hidden = o !== id;
  $('hud').hidden = !(state === 'play' || state === 'paused' || state === 'dead') || id === 'menu' || id === 'how' || id === 'achs' || id === 'locker';
}
function toast(text: string) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = text;
  const box = $('toasts'); box.appendChild(t);
  while (box.children.length > 3) box.firstChild!.remove();
  setTimeout(() => t.remove(), 3200);
}

// menu
const nameEl = $<HTMLInputElement>('name');
nameEl.value = store.get('name', '');
nameEl.addEventListener('input', () => store.set('name', nameEl.value.trim().slice(0, 16)));
function paintModes() {
  $('modes').innerHTML = MODES.map(m => `<button type="button" data-m="${m.id}" class="${m === mode ? 'on' : ''}"><b>${m.label}</b><small>${m.bots} planets</small></button>`).join('');
  for (const b of Array.from($('rounds').children) as HTMLElement[]) b.classList.toggle('on', (b.dataset.t === '1') === timed);
  for (const b of Array.from($('holes').children) as HTMLElement[]) b.classList.toggle('on', (b.dataset.h === '1') === holesOn);
  const dr = dailyRec(), dm = dailyMode(dr.day);
  $('daily-sub').textContent = `${dm.label} · 5 min · ${dr.best ? `today's best ${fmt(dr.best)}` : 'not played yet'}${dr.streak > 1 && (dr.last === dr.day || dr.last === dayOf(new Date(Date.now() - 864e5))) ? ` · 🔥 ${dr.streak}-day streak` : ''}`;
  const best = store.get<Record<string, number>>('best', {});
  const key = mode.id + (timed ? '-timed' : '');
  $('best').textContent = best[key] ? `Your best here: ${fmt(best[key])} mass` : '';
}
$('modes').onclick = e => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; mode = MODES.find(m => m.id === b.dataset.m)!; store.set('mode', mode.id); sfx.click(); paintModes(); world = new World(arena(mode), (Math.random() * 1e9) | 0); };
$('rounds').onclick = e => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; timed = b.dataset.t === '1'; store.set('timed', timed); sfx.click(); paintModes(); };
paintModes();
$('holes').onclick = e => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; holesOn = b.dataset.h === '1'; store.set('holes', holesOn); sfx.click(); paintModes(); world = new World(arena(mode), (Math.random() * 1e9) | 0); };
$('play').onclick = () => startRun(false);
$('daily-btn').onclick = () => startRun(true);
$('how-btn').onclick = () => { sfx.click(); show('how'); };
$('how-done').onclick = () => { sfx.click(); store.set('seenHow', true); show(state === 'paused' ? 'paused' : 'menu'); };
$('ach-btn').onclick = () => { sfx.click(); paintAchs(); show('achs'); };
$('ach-done').onclick = () => { sfx.click(); show('menu'); };
function paintSound() {
  $('snd-btn').textContent = `Sound: ${soundOn ? 'On' : 'Off'}`;
  $('mute-btn').classList.toggle('off', !soundOn);
  setSfx(soundOn); setMusic(soundOn && musicOn);
}
function toggleMute() { soundOn = !soundOn; store.set('sound', soundOn); initAudio(); paintSound(); }
$('snd-btn').onclick = () => { toggleMute(); sfx.click(); };
$('mute-btn').onclick = () => toggleMute();
paintSound();
$('pause-btn').onclick = () => togglePause();
$('resume').onclick = () => togglePause();
$('quit').onclick = () => goMenu();
$('again').onclick = () => startRun();
$('to-menu').onclick = () => goMenu();
function paintAchs() {
  $('ach-list').innerHTML = ACHIEVEMENTS.map(a => {
    const got = done.has(a.id), list = a.unlock.type === 'surface' ? SURFACES : a.unlock.type === 'ring' ? RINGS : TRAILS;
    const item = list.find(x => x.id === a.unlock.id)!;
    return `<li class="${got ? 'got' : ''}"><span>${a.text}<small>${got ? 'Unlocked' : 'Unlocks'} the ${item.name} ${a.unlock.type}</small></span><b>${got ? '✓' : '🔒'}</b></li>`;
  }).join('');
}

// the locker: surfaces, rings, trails
let lkTab: 'surface' | 'ring' | 'trail' = 'surface';
$('look-btn').onclick = () => { sfx.click(); paintLocker(); show('locker'); };
$('menu-planet').onclick = () => { sfx.click(); paintLocker(); show('locker'); };
$('lk-done').onclick = () => { sfx.click(); show('menu'); };
$('lk-tabs').onclick = e => { const b = (e.target as HTMLElement).closest('button'); if (!b) return; lkTab = b.dataset.k as typeof lkTab; sfx.click(); paintLocker(); };
function paintLocker() {
  for (const b of Array.from($('lk-tabs').children) as HTMLElement[]) b.classList.toggle('on', b.dataset.k === lkTab);
  const list = lkTab === 'surface' ? SURFACES : lkTab === 'ring' ? RINGS : TRAILS;
  const cur = look[lkTab];
  $('lk-grid').innerHTML = list.map((it, i) => {
    const lock = !unlocked(lkTab, i);
    const inner = lkTab === 'surface' ? `<canvas width="80" height="80" data-s="${i}"></canvas>` : lkTab === 'trail' && i > 0 ? `<span>${it.name}</span>` : `<span>${it.name}</span>`;
    return `<button type="button" data-i="${i}" class="${i === cur ? 'on' : ''}${lock ? ' locked' : ''}" aria-label="${it.name}${lock ? ' (locked)' : ''}">${inner}</button>`;
  }).join('');
  if (lkTab === 'surface') for (const c of Array.from($('lk-grid').querySelectorAll('canvas'))) R.preview(c as HTMLCanvasElement, +(c as HTMLCanvasElement).dataset.s!, 0, 0.4);
  $('lk-name').textContent = `${SURFACES[look.surface].name} · ${RINGS[look.ring].name} · ${TRAILS[look.trail].name}`;
  $('lk-hint').textContent = '';
}
$('lk-grid').onclick = e => {
  const b = (e.target as HTMLElement).closest('button'); if (!b) return;
  const i = +b.dataset.i!, list = lkTab === 'surface' ? SURFACES : lkTab === 'ring' ? RINGS : TRAILS;
  if (!unlocked(lkTab, i)) { sfx.click(); $('lk-hint').textContent = `🔒 ${list[i].name}: ${needFor(lkTab, list[i].id)}`; return; }
  look[lkTab] = i; store.set('look', look); sfx.click(); paintLocker();
  $('lk-hint').textContent = list[i].name;
};

// ---------- runs ----------
/** start a round; by default a restart repeats the kind of round just played (the menu's Enter starts a normal one) */
function startRun(isDaily = daily && state !== 'menu') {
  holeTip = false; flingTip = !!store.get('seenFling', false);
  initAudio();
  daily = isDaily;
  if (daily) { const k = dayKey(); mode = dailyMode(k); timed = true; world = new World(mode, dailySeed(k)); }
  else { mode = MODES.find(m => m.id === store.get('mode', 'normal')) ?? MODES[1]; timed = store.get<boolean>('timed', false) === true; world = new World(arena(mode), (Math.random() * 1e9) | 0); }
  const name = nameEl.value.trim().slice(0, 16) || 'You';
  me = world.spawnPlayer(name);
  me.moons.push({ ang: 0 }); me.moonIn = MOON_REGROW;   // you start with a moon to throw, and a new one forms whenever you have none
  me.look = { surface: look.surface, ring: look.ring, trail: look.trail, hue: look.surface % ROCK_COLORS.length };
  R.cam.x = me.x; R.cam.y = me.y;
  aim = me.aim; aimSet = false; burnHeld = false;
  facts = freshFacts(); peakRank = 99; newUnlocks = []; overShown = false;
  roundStart = world.time;
  state = 'play';
  $('clock').hidden = !timed;
  show(null);
  sfx.click();
  if (!store.get('seenHow', false)) toast(isTouch ? 'Drag anywhere to steer · grab the glowing dots' : 'Move the mouse to steer · grab the glowing dots');
}
function goMenu() {
  if (state === 'paused') saveRun();   // leaving mid-round still counts what you did; a finished round is already saved
  state = 'menu'; me = null;
  if (daily) { daily = false; mode = MODES.find(m => m.id === store.get('mode', 'normal')) ?? MODES[1]; timed = store.get<boolean>('timed', false) === true; world = new World(arena(mode), (Math.random() * 1e9) | 0); }
  paintModes();
  show('menu');
}
function togglePause() {
  if (state === 'play') { state = 'paused'; burnHeld = false; show('paused'); }
  else if (state === 'paused') { state = 'play'; show(null); }
}
document.addEventListener('visibilitychange', () => {
  suspend(document.hidden);
  if (document.hidden && state === 'play') togglePause();
});
// on a computer, a round pauses when the window loses focus or the cursor leaves it (say, onto another monitor)
const hasMouse = matchMedia('(any-pointer: fine)').matches;
const pauseAway = () => { if (state === 'play' && hasMouse) togglePause(); };
window.addEventListener('blur', pauseAway);
// the cursor leaving pauses only after a full second outside (brushing the window edge or tab bar doesn't), and never while steering by keyboard
let awayT = 0;
const stopAway = () => { window.clearTimeout(awayT); awayT = 0; };
const keySteer = () => keys.has('a') || keys.has('d') || keys.has('arrowleft') || keys.has('arrowright');
document.documentElement.addEventListener('mouseleave', () => { stopAway(); if (hasMouse && !keySteer()) awayT = window.setTimeout(() => { awayT = 0; if (!keySteer()) pauseAway(); }, 1000); });
document.documentElement.addEventListener('mouseenter', (e) => { stopAway(); if (e.buttons === 0 && !keys.has(' ') && !keys.has('w') && !keys.has('arrowup')) burnHeld = false; });
window.addEventListener('mousemove', (e) => { if (awayT && e.clientX >= 0 && e.clientY >= 0 && e.clientX < innerWidth && e.clientY < innerHeight) stopAway(); });
window.addEventListener('blur', stopAway);
// full screen: a button on the menu and pause card where the browser allows it; leaving full screen pauses
const fsBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.fs-btn'));
const paintFs = () => { for (const b of fsBtns) { b.hidden = !document.fullscreenEnabled; b.textContent = document.fullscreenElement ? '⛶ Leave full screen' : '⛶ Full screen'; } };
for (const b of fsBtns) b.onclick = () => { sfx.click(); (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); };
document.addEventListener('fullscreenchange', () => { paintFs(); if (!document.fullscreenElement && state === 'play') togglePause(); });
paintFs();

function checkAch() {
  for (const a of ACHIEVEMENTS) {
    if (done.has(a.id) || !a.done(facts, life)) continue;
    done.add(a.id); store.set('ach', [...done]);
    const list = a.unlock.type === 'surface' ? SURFACES : a.unlock.type === 'ring' ? RINGS : TRAILS;
    const item = list.find(x => x.id === a.unlock.id)!;
    newUnlocks.push(`${item.name} ${a.unlock.type}`);
    sfx.unlock(); toast(`✦ ${a.text}! New ${a.unlock.type}: ${item.name}`);
  }
}

/** add this round to the lifetime totals and the best or daily record; true if it's a new best */
function saveRun() {
  if (!me) return false;
  life.rounds++; life.kills += me.kills; life.comets += me.comets; store.set('life', life);
  checkAch();
  let isBest = false;
  if (daily) {
    const dr = dailyRec();
    if (dr.last !== dr.day) { dr.streak = dr.last === dayOf(new Date(Date.now() - 864e5)) ? dr.streak + 1 : 1; dr.last = dr.day; }
    dr.plays++; isBest = me.bestMass > dr.best;
    if (isBest) dr.best = Math.round(me.bestMass);
    store.set('daily', dr);
  } else {
    const best = store.get<Record<string, number>>('best', {}), key = mode.id + (timed ? '-timed' : '');
    isBest = me.bestMass > (best[key] ?? 0);
    if (isBest) { best[key] = Math.round(me.bestMass); store.set('best', best); }
  }
  return isBest;
}

function endRun(reason: 'eaten' | 'time') {
  if (!me) return;
  paintHud();   // the HUD stops at the moment the round ends, matching the results
  state = 'dead'; deadAt = performance.now();
  stickId = null; stick.hidden = true;   // a thumb still down shouldn't leave the stick drawn behind the results
  if (me.alive) { me.frozen = true; me.thrust = false; me.burn = false; }   // at the bell: out of play, so nothing changes behind the results
  const lb = world.leaderboard(), rank = lb.indexOf(me) + 1 || lb.length + 1;
  facts.secs = world.time - roundStart;
  if (reason === 'time') { facts.timedWin = rank === 1; facts.timedTop3 = rank <= 3; }
  const isBest = saveRun();
  $('over-title').textContent = reason === 'time' ? (rank === 1 ? '👑 You won the round!' : `Time! You finished #${rank}`) : 'Swallowed!';
  $('over-sub').textContent = (daily ? '📅 Daily · ' : '') + (reason === 'time' ? `${mode.label} · 5 minutes` : `by ${me.killedBy}`);
  $('over-stats').innerHTML = [
    [fmt(me.bestMass), isBest ? (daily ? "best mass ✦ today's best" : 'best mass ✦ new record') : 'best mass'],
    [`#${Math.min(peakRank, 99)}`, 'peak rank'],
    [String(me.kills), 'planets swallowed'],
    [`${Math.floor(facts.secs / 60)}:${String(Math.floor(facts.secs % 60)).padStart(2, '0')}`, 'survived'],
  ].map(([b, s]) => `<div><b>${b}</b><small>${s}</small></div>`).join('');
  $('over-unlocks').textContent = newUnlocks.length ? `✦ Unlocked: ${newUnlocks.join(', ')}` : '';
  if (reason === 'time') sfx.end();
}

// ---------- events into effects ----------
function onEvents() {
  for (const ev of world.events) {
    const a = ev.a, mine = a === me, them = ev.b === me;
    const near = (x: number, y: number) => !me || Math.hypot(x - R.cam.x, y - R.cam.y) < 1600 / R.cam.z;
    switch (ev.type) {
      case 'rock': if (mine) sfx.rock(ev.v!); break;
      case 'regrow': if (mine) sfx.moon(); break;
      case 'moon':
        if (mine) { facts.moons++; sfx.moon(); R.float(a!.x, a!.y - radiusOf(a!.mass) - 30, '☾ MOON', '#cfe3ff', 22); if (facts.moons === 1) toast('☾ Moon caught! It saves you once, or fling it'); }
        break;
      case 'eat': {
        const b = ev.b!;
        if (near(b.x, b.y)) { R.gulp(b, a!); R.burst(b.x, b.y, ROCK_COLORS[b.look.hue], 26, 260, 5); R.wave(b.x, b.y, radiusOf(a!.mass) * 2.5, '#ffffff'); }
        if (mine) { facts.kills = a!.kills; sfx.eat(b.mass > 100); R.float(a!.x, a!.y - radiusOf(a!.mass) - 40, `+${fmt(b.mass * 0.85)}`, '#8fffaa', 30); R.shake = 8; }
        break;
      }
      case 'die':
        if (a && a === me) { sfx.die(); R.shake = 18; R.burst(a.x, a.y, '#ffffff', 40, 400, 6); endRun('eaten'); }
        break;
      case 'shield':
        if (near(ev.x!, ev.y!)) { R.wave(ev.x!, ev.y!, 140, '#cfe3ff'); R.burst(ev.x!, ev.y!, '#cfe3ff', 14, 220, 4); }
        if (mine) { if (ev.v === 1) facts.shields++; sfx.shield(); R.float(ev.x!, ev.y! - 60, 'MOON SHIELD!', '#cfe3ff', 26); R.shake = 10; }
        else if (ev.b === me) sfx.shield();
        break;
      case 'fling': if (mine) sfx.fling(); break;
      case 'hit':
        if (near(ev.x!, ev.y!)) R.burst(ev.x!, ev.y!, '#ffffff', 12, 300, 4);
        if (mine) { sfx.hit(); R.float(ev.x!, ev.y! - 40, `-${fmt(ev.v!)}`, '#ffd25c', 24); }
        if (them) { sfx.hit(); R.shake = 9; }
        break;
      case 'shatter':
        if (near(ev.x!, ev.y!)) { R.burst(ev.x!, ev.y!, '#ffffff', 30, 420, 5); R.wave(ev.x!, ev.y!, 260, '#ffd25c'); }
        if (mine) { facts.shatters = a!.shatters; facts.kills = a!.kills; sfx.shatter(); R.float(ev.x!, ev.y! - 50, 'SHATTERED!', '#ffd25c', 32); R.shake = 12; }
        break;
      case 'sling':
        if (mine) { facts.slings = a!.slings; sfx.sling(); R.float(a!.x, a!.y - radiusOf(a!.mass) - 34, 'SLINGSHOT!', '#9fd8ff', 26); }
        break;
      case 'comet': if (state === 'play') { toast('☄ A comet is streaking across the arena!'); sfx.comet(); } break;
      case 'cometEaten':
        if (mine) { facts.comets = a!.comets; sfx.eat(true); R.float(a!.x, a!.y - radiusOf(a!.mass) - 40, `☄ +${fmt(ev.v!)}`, '#9ff6ff', 32); }
        else if (state === 'play' && me) toast(`☄ ${a!.name} caught the comet`);
        break;
      case 'hole':
        if (near(ev.x!, ev.y!)) { R.wave(ev.x!, ev.y!, 600, '#c88cff'); R.burst(ev.x!, ev.y!, '#ffb070', 40, 520, 6); if (!mine) { sfx.shatter(); R.shake = Math.max(R.shake, 8); } }
        if (!mine && state === 'play' && me && ev.v! > 150) toast(`🕳 ${a!.name} fell into a black hole`);
        break;
      case 'bounce': if ((mine || them) && near(ev.x!, ev.y!)) { sfx.bounce(); R.burst(ev.x!, ev.y!, '#ffffff', 6, 160, 3); } break;
    }
  }
}

// ---------- HUD ----------
let hudT = 0, holeTip = false, flingTip = false;
function paintHud() {
  if (!me || state === 'dead') return;
  const lb = world.leaderboard(), rank = me.alive ? lb.indexOf(me) + 1 : 0;
  if (me.alive) {
    peakRank = Math.min(peakRank, rank);
    if (rank === 1 && !facts.rank1) { facts.rank1 = true; toast('👑 You are the biggest planet!'); }
    facts.mass = Math.max(facts.mass, me.mass); facts.secs = world.time - roundStart;
    if (!flingTip && me.moons.length && world.time - roundStart > 6) {   // told once, the first time a throw would land
      const f = world.flingAim(me);
      if (f.target && f.dist < 600) { flingTip = true; store.set('seenFling', true); toast(`☾ ${isTouch ? 'Tap ☾' : 'Right-click'} to fling your moon at ${f.target.name}, then eat the pieces`); }
    }
    if (!holeTip && world.holes.some(h => Math.hypot(h.x - me!.x, h.y - me!.y) < HOLE_RANGE * 1.1)) { holeTip = true; toast('🕳 Black hole! Skim it to slingshot. Heavy planets can\'t escape inside the dashed ring'); }
    checkAch();
  }
  $('mass').textContent = fmt(me.mass);
  $('rank').textContent = me.alive ? `#${rank} of ${lb.length}` : '—';
  $('kills').textContent = `${me.kills} swallowed`;
  $('fling-n').textContent = String(me.moons.length);
  flingBtn.classList.toggle('empty', !me.moons.length);
  if (!me.moons.length && me.moonIn > 0) $('fling-n').textContent = `${Math.ceil(me.moonIn)}s`;
  const top = lb.slice(0, isTouch && (R.w < 520 || R.h < 560) ? 5 : 8);
  let html = '<h4>LEADERBOARD</h4>';
  html += top.map((p, i) => `<div class="ln${p === me ? ' me' : ''}"><i style="background:${SURFACES[p.look.surface].glow}"></i><span>${i + 1}. ${esc(p.name)}</span><b>${fmt(p.mass)}</b></div>`).join('');
  if (me.alive && rank > top.length) html += `<div class="gap">⋯</div><div class="ln me"><i style="background:${SURFACES[me.look.surface].glow}"></i><span>${rank}. ${esc(me.name)}</span><b>${fmt(me.mass)}</b></div>`;
  $('board').innerHTML = html;
  if (timed) {
    const left = Math.max(0, ROUND_SECS - (world.time - roundStart));
    $('clock').textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    $('clock').classList.toggle('hurry', left < 30);
  }
}
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

// ---------- the loop ----------
let last = performance.now(), acc = 0;
const STEP = 1 / 60;
function frame(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const t = now / 1000;
  if (state === 'play' && me && me.alive) {
    // aim: mouse or stick sets it; keys turn it
    if (mouse.on) { aim = Math.atan2(mouse.y - R.h / 2, mouse.x - R.w / 2); aimSet = true; }
    keyTurn = (keys.has('a') || keys.has('arrowleft') ? -1 : 0) + (keys.has('d') || keys.has('arrowright') ? 1 : 0);
    if (keyTurn) { aim += keyTurn * 3.2 * dt; aimSet = true; }
    me.aim = aim; me.thrust = true; me.burn = burnHeld;
  }
  if (state !== 'paused') {
    acc += dt;
    let n = 0;
    while (acc >= STEP && n < 5) {
      world.step(STEP);
      if (me && state === 'play') onEvents();
      acc -= STEP; n++;
    }
    if (n === 5) acc = 0;
  }
  if (state === 'play' && timed && world.time - roundStart >= ROUND_SECS) endRun('time');
  if (state === 'dead' && !overShown && now - deadAt > 1100) { overShown = true; show('over'); }
  if (state === 'menu') { R.cam.x = Math.cos(t * 0.03) * 900; R.cam.y = Math.sin(t * 0.04) * 700; R.cam.z += (0.38 - R.cam.z) * 0.02; }
  R.draw(world, state === 'menu' ? null : me, t, dt, state === 'play' && aimSet ? aim : null);
  if (state !== 'menu') {
    const size = isTouch && (R.w < 520 || R.h < 560) ? 96 : 140;
    R.minimap(world, me, R.w - size - 16, R.h - size - (isTouch ? 24 : 16), size);
  }
  hudT -= dt;
  if (hudT <= 0 && state !== 'menu') { hudT = 0.2; paintHud(); }
  if (!$('menu').hidden) R.preview($<HTMLCanvasElement>('menu-planet'), look.surface, look.ring, t);
  if (!$('locker').hidden) R.preview($<HTMLCanvasElement>('locker-planet'), look.surface, look.ring, t);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
show('menu');

// a hook for automated tests only
(window as unknown as { __orbit: unknown }).__orbit = { get world() { return world; }, get me() { return me; }, get state() { return state; }, R, EAT_RATIO };

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { /* offline play is a bonus */ });
