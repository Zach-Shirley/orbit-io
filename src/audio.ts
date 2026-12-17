// All Orbit.io sound is synthesised with Web Audio: no audio files.
// Music: an original slow space drift, soft pad chords in D with a sparse bell melody.

let ctx: AudioContext | null = null;
let master: GainNode, musicBus: GainNode, sfxBus: GainNode, verb: ConvolverNode;
let musicOn = true, sfxOn = true;
let nextBar = 0, bar = 0, timer = 0;
let lastEat = 0;

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
// D major / lydian colour: D – Bm – G – A, then D – F#m – G(add9) – Em
const CHORDS = [[50, 57, 62, 66], [47, 54, 59, 62], [43, 50, 55, 59], [45, 52, 57, 61], [50, 57, 62, 66], [42, 49, 54, 57], [43, 50, 57, 59], [40, 47, 52, 55]];
const BELLS = [74, 76, 78, 81, 83, 86];
const BAR = 6.4;

function impulse(c: AudioContext, secs: number) {
  const len = c.sampleRate * secs, buf = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2); }
  return buf;
}

export function initAudio() {
  if (ctx) { if (ctx.state !== 'running') ctx.resume(); return; }
  const AC = window.AudioContext || (window as any).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = 0.8; master.connect(ctx.destination);
  verb = ctx.createConvolver(); verb.buffer = impulse(ctx, 4);
  const wet = ctx.createGain(); wet.gain.value = 0.45; verb.connect(wet); wet.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = musicOn ? 0.3 : 0; musicBus.connect(master); musicBus.connect(verb);
  sfxBus = ctx.createGain(); sfxBus.gain.value = sfxOn ? 0.5 : 0; sfxBus.connect(master);
  const fx = ctx.createGain(); fx.gain.value = 0.25; sfxBus.connect(fx); fx.connect(verb);
  nextBar = ctx.currentTime + 0.2;
  timer = window.setInterval(schedule, 250);
}

export function setMusic(on: boolean) { musicOn = on; if (ctx) musicBus.gain.setTargetAtTime(on ? 0.3 : 0, ctx.currentTime, 0.3); }
export function setSfx(on: boolean) { sfxOn = on; if (ctx) sfxBus.gain.setTargetAtTime(on ? 0.5 : 0, ctx.currentTime, 0.05); }
/** pause everything while the tab is hidden */
export function suspend(hidden: boolean) { if (!ctx) return; if (hidden) ctx.suspend(); else ctx.resume(); }
export const audioStarted = () => !!ctx;

function tone(t: number, f: number, dur: number, type: OscillatorType, vol: number, bus: AudioNode, attack = 0.01, cutoff = 5000, glideTo?: number) {
  const c = ctx!, o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
  o.type = type; o.frequency.setValueAtTime(f, t);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
  lp.type = 'lowpass'; lp.frequency.value = cutoff;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(lp); lp.connect(g); g.connect(bus); o.start(t); o.stop(t + dur + 0.05);
}
function noise(t: number, dur: number, vol: number, from: number, to: number, q = 1) {
  const c = ctx!, len = Math.ceil(c.sampleRate * dur), buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain();
  src.buffer = buf; bp.type = 'bandpass'; bp.Q.value = q;
  bp.frequency.setValueAtTime(from, t); bp.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(bp); bp.connect(g); g.connect(sfxBus); src.start(t);
}

function schedule() {
  if (!ctx || !musicOn) { if (ctx) nextBar = Math.max(nextBar, ctx.currentTime + 0.1); return; }
  while (nextBar < ctx.currentTime + 1) {
    const ch = CHORDS[bar % CHORDS.length], t = nextBar;
    // pad: detuned saws through a soft filter, slow swell
    for (const n of ch) for (const det of [-0.08, 0.08]) tone(t, midi(n + det), BAR * 1.05, 'sawtooth', 0.022, musicBus, 1.8, 900);
    tone(t, midi(ch[0] - 12), BAR, 'sine', 0.07, musicBus, 0.6, 400);
    // a few bell notes, never the same twice in a row
    const count = bar % 2 ? 3 : 2;
    for (let k = 0; k < count; k++) {
      const n = BELLS[(bar * 3 + k * 2 + (bar >> 2)) % BELLS.length];
      const at = t + 0.8 + k * (BAR / (count + 0.5)) + (k === 1 ? 0.4 : 0);
      tone(at, midi(n), 2.4, 'triangle', 0.035, musicBus, 0.005, 3500);
      tone(at, midi(n + 12), 1.2, 'sine', 0.012, musicBus, 0.005, 6000);
    }
    nextBar += BAR; bar++;
  }
}

const now = () => ctx!.currentTime;
export const sfx = {
  rock(m: number) {
    if (!ctx || !sfxOn) return;
    const t = now(); if (t - lastEat < 0.045) return; lastEat = t;
    tone(t, 700 + Math.random() * 300 + Math.min(600, m * 60), 0.07, 'sine', 0.05, sfxBus, 0.002);
  },
  moon() { if (!ctx) return; const t = now(); [0, 4, 7, 12].forEach((s, i) => tone(t + i * 0.06, midi(81 + s), 0.5, 'triangle', 0.08, sfxBus, 0.003)); },
  eat(big: boolean) { if (!ctx) return; const t = now(); tone(t, big ? 120 : 200, 0.6, 'sine', 0.35, sfxBus, 0.005, 2000, big ? 40 : 70); noise(t, 0.4, 0.25, 1800, 200); },
  die() { if (!ctx) return; const t = now(); tone(t, 330, 1.2, 'sawtooth', 0.12, sfxBus, 0.01, 1400, 55); noise(t, 0.9, 0.3, 2500, 120); },
  fling() { if (!ctx) return; const t = now(); noise(t, 0.3, 0.3, 600, 4000, 2); tone(t, 300, 0.2, 'triangle', 0.08, sfxBus, 0.002, 4000, 900); },
  hit() { if (!ctx) return; const t = now(); noise(t, 0.25, 0.35, 3000, 400, 1.5); tone(t, 180, 0.25, 'square', 0.06, sfxBus, 0.002, 1500, 90); },
  shatter() { if (!ctx) return; const t = now(); noise(t, 0.8, 0.4, 5000, 300, 0.8); [0, 5, 10].forEach((s, i) => tone(t + i * 0.05, midi(88 - s), 0.4, 'triangle', 0.07, sfxBus, 0.002)); },
  shield() { if (!ctx) return; const t = now(); tone(t, 900, 0.35, 'sine', 0.15, sfxBus, 0.002, 6000, 300); noise(t, 0.2, 0.2, 4000, 1500, 3); },
  sling() { if (!ctx) return; const t = now(); noise(t, 0.7, 0.22, 300, 3500, 2.5); tone(t, 220, 0.6, 'sine', 0.08, sfxBus, 0.05, 3000, 880); },
  comet() { if (!ctx) return; const t = now(); [0, 7, 12, 19].forEach((s, i) => tone(t + i * 0.09, midi(76 + s), 0.9, 'sine', 0.06, sfxBus, 0.005)); },
  unlock() { if (!ctx) return; const t = now(); [0, 4, 7, 11, 14].forEach((s, i) => tone(t + i * 0.08, midi(74 + s), 0.7, 'triangle', 0.08, sfxBus, 0.004)); },
  click() { if (!ctx) return; tone(now(), 1300, 0.05, 'sine', 0.05, sfxBus, 0.001); },
  bounce() { if (!ctx) return; tone(now(), 140, 0.18, 'sine', 0.12, sfxBus, 0.002, 1200, 80); },
  end() { if (!ctx) return; const t = now(); [0, 4, 7, 12, 16].forEach((s, i) => tone(t + i * 0.12, midi(62 + s), 1.4, 'triangle', 0.08, sfxBus, 0.005)); },
};
export function stopAudio() { if (timer) clearInterval(timer); }
