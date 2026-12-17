// Cosmetics: planet surfaces, rings and trails, and the achievements that unlock them.

export interface Surface { id: string; name: string; style: 'rock' | 'bands' | 'ocean' | 'lava' | 'ice' | 'crystal' | 'grid' | 'void'; c: [string, string, string]; glow: string }
export const SURFACES: Surface[] = [
  { id: 'terra', name: 'Terra', style: 'ocean', c: ['#1d5fd1', '#3fbf6a', '#e9f2ff'], glow: '#5fb8ff' },
  { id: 'ember', name: 'Ember', style: 'lava', c: ['#2a0c0c', '#ff5a1f', '#ffd25a'], glow: '#ff6a3a' },
  { id: 'frost', name: 'Frost', style: 'ice', c: ['#bfe8ff', '#6fb8ff', '#ffffff'], glow: '#9fdcff' },
  { id: 'dune', name: 'Dune', style: 'rock', c: ['#a8642c', '#e0a35a', '#5a2e14'], glow: '#ffb070' },
  { id: 'mauve', name: 'Mauve', style: 'bands', c: ['#6a3fb8', '#c27bff', '#f2d8ff'], glow: '#c27bff' },
  { id: 'moss', name: 'Moss', style: 'rock', c: ['#2c5a2a', '#79c25a', '#1a2e14'], glow: '#8fff6a' },
  // unlocked through achievements
  { id: 'gas', name: 'Gas Giant', style: 'bands', c: ['#b8743a', '#f2c98a', '#7a3d1c'], glow: '#ffcf8a' },
  { id: 'ocean', name: 'Deep Ocean', style: 'ocean', c: ['#06306e', '#0a8fb0', '#7af2ff'], glow: '#38e8ff' },
  { id: 'crystal', name: 'Crystal', style: 'crystal', c: ['#3a1f7a', '#9d7bff', '#e8ddff'], glow: '#b89dff' },
  { id: 'toxic', name: 'Toxic', style: 'bands', c: ['#1f4a0a', '#9dff3a', '#e8ff9a'], glow: '#9dff3a' },
  { id: 'gold', name: 'Molten Gold', style: 'lava', c: ['#4a2a00', '#ffc93b', '#fff3b0'], glow: '#ffd34a' },
  { id: 'grid', name: 'Neon Grid', style: 'grid', c: ['#0a0220', '#ff3bd2', '#38e8ff'], glow: '#ff5bd8' },
  { id: 'void', name: 'Void', style: 'void', c: ['#020008', '#4a1a8a', '#ffffff'], glow: '#7a3dff' },
  { id: 'nebula', name: 'Nebula', style: 'bands', c: ['#2a0f4a', '#ff5bd8', '#7af2ff'], glow: '#ff7ae0' },
];
export const FREE_SURFACES = 6;

export interface Ring { id: string; name: string; kind: 'none' | 'thin' | 'dust' | 'double' | 'halo' | 'prism' | 'crown' }
export const RINGS: Ring[] = [
  { id: 'none', name: 'No ring', kind: 'none' },
  { id: 'thin', name: 'Thin', kind: 'thin' },
  { id: 'dust', name: 'Dust', kind: 'dust' },
  { id: 'double', name: 'Double', kind: 'double' },
  { id: 'halo', name: 'Halo', kind: 'halo' },
  { id: 'prism', name: 'Prism', kind: 'prism' },
  { id: 'crown', name: 'Crown', kind: 'crown' },
];
export const FREE_RINGS = 3;

export interface Trail { id: string; name: string; kind: 'none' | 'spark' | 'comet' | 'ribbon' | 'stardust' | 'aurora' | 'embers' }
export const TRAILS: Trail[] = [
  { id: 'none', name: 'No trail', kind: 'none' },
  { id: 'spark', name: 'Sparks', kind: 'spark' },
  { id: 'comet', name: 'Comet tail', kind: 'comet' },
  { id: 'ribbon', name: 'Ribbon', kind: 'ribbon' },
  { id: 'stardust', name: 'Stardust', kind: 'stardust' },
  { id: 'aurora', name: 'Aurora', kind: 'aurora' },
  { id: 'embers', name: 'Embers', kind: 'embers' },
];
export const FREE_TRAILS = 2;

/** what a run has done so far, for achievements */
export interface RunFacts { mass: number; kills: number; moons: number; slings: number; comets: number; shatters: number; rank1: boolean; secs: number; timedWin: boolean; timedTop3: boolean; mode: string; shields: number }
export interface Lifetime { rounds: number; kills: number; comets: number }
export interface Ach { id: string; text: string; unlock: { type: 'surface' | 'ring' | 'trail'; id: string }; done: (r: RunFacts, l: Lifetime) => boolean }
export const ACHIEVEMENTS: Ach[] = [
  { id: 'm500', text: 'Reach 500 mass', unlock: { type: 'ring', id: 'double' }, done: r => r.mass >= 500 },
  { id: 'm1000', text: 'Reach 1,000 mass', unlock: { type: 'surface', id: 'gas' }, done: r => r.mass >= 1000 },
  { id: 'm3000', text: 'Reach 3,000 mass', unlock: { type: 'trail', id: 'stardust' }, done: r => r.mass >= 3000 },
  { id: 'm6000', text: 'Reach 6,000 mass', unlock: { type: 'surface', id: 'void' }, done: r => r.mass >= 6000 },
  { id: 'eat3', text: 'Swallow 3 planets in one run', unlock: { type: 'surface', id: 'ocean' }, done: r => r.kills >= 3 },
  { id: 'eat10', text: 'Swallow 10 planets in one run', unlock: { type: 'ring', id: 'crown' }, done: r => r.kills >= 10 },
  { id: 'moons5', text: 'Capture 5 moons in one run', unlock: { type: 'surface', id: 'crystal' }, done: r => r.moons >= 5 },
  { id: 'sling1', text: 'Pull off a slingshot', unlock: { type: 'trail', id: 'comet' }, done: r => r.slings >= 1 },
  { id: 'sling5', text: 'Slingshot 5 times in one run', unlock: { type: 'surface', id: 'toxic' }, done: r => r.slings >= 5 },
  { id: 'shatter', text: 'Shatter a planet with a flung moon', unlock: { type: 'ring', id: 'halo' }, done: r => r.shatters >= 1 },
  { id: 'comet', text: 'Catch a comet', unlock: { type: 'ring', id: 'prism' }, done: r => r.comets >= 1 },
  { id: 'shield', text: 'Survive a swallow with a moon shield', unlock: { type: 'trail', id: 'ribbon' }, done: r => r.shields >= 1 },
  { id: 'rank1', text: 'Become the biggest planet', unlock: { type: 'surface', id: 'gold' }, done: r => r.rank1 },
  { id: 'timed', text: 'Win a timed round', unlock: { type: 'surface', id: 'grid' }, done: r => r.timedWin },
  { id: 'surv', text: 'Survive 5 minutes in one run', unlock: { type: 'trail', id: 'aurora' }, done: r => r.secs >= 300 },
  { id: 'swarm3', text: 'Finish top 3 in a timed Swarm round', unlock: { type: 'surface', id: 'nebula' }, done: r => r.timedTop3 && r.mode === 'swarm' },
  { id: 'rounds10', text: 'Play 10 rounds', unlock: { type: 'trail', id: 'embers' }, done: (_r, l) => l.rounds >= 10 },
];
