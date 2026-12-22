// karts.js — the eight racers: identities, grid slots, AI driving brains,
// rubber-banding and the item lottery that keeps comebacks alive.

import { MAX_SPEED, SEG_LEN, clamp, findSegment, lerp } from './track.js';

// Distinct silhouettes by colour: body, helmet, suit and a number plate.
export const RACER_DEFS = [
  { name: 'YOU',   body: '#ff4b3e', dark: '#b81f16', helmet: '#ffd23e', suit: '#1d4ed8', skill: 1.0 },
  { name: 'MILO',  body: '#12b5a5', dark: '#07756a', helmet: '#ffffff', suit: '#0f766e', skill: 0.952 },
  { name: 'ZARA',  body: '#8b5cf6', dark: '#5b21b6', helmet: '#f472b6', suit: '#4c1d95', skill: 0.944 },
  { name: 'KIKO',  body: '#fbbf24', dark: '#b45309', helmet: '#2563eb', suit: '#92400e', skill: 0.945 },
  { name: 'LUNA',  body: '#ec4899', dark: '#9d174d', helmet: '#a5f3fc', suit: '#831843', skill: 0.935 },
  { name: 'BRUNO', body: '#22c55e', dark: '#15803d', helmet: '#fde68a', suit: '#14532d', skill: 0.925 },
  { name: 'IVY',   body: '#3b82f6', dark: '#1e40af', helmet: '#fda4af', suit: '#172554', skill: 0.915 },
  { name: 'REX',   body: '#f97316', dark: '#9a3412', helmet: '#111827', suit: '#7c2d12', skill: 0.905 },
];

export const ITEMS = {
  turbo:  { label: 'TURBO',  icon: 'flame',  colour: '#ff7a1a' },
  shield: { label: 'SHIELD', icon: 'bubble', colour: '#38bdf8' },
  banana: { label: 'BANANA', icon: 'peel',   colour: '#facc15' },
  magnet: { label: 'MAGNET', icon: 'magnet', colour: '#e879f9' },
};

// A fresh racer on the grid: two columns, staggered rows, player at the back
// with the whole field to hunt down.
export function makeRacers() {
  return RACER_DEFS.map((def, i) => {
    const slot = RACER_DEFS.length - 1 - i; // player starts last, field ahead
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -0.42 : 0.42;
    return {
      ...def,
      index: i,
      isPlayer: i === 0,
      dist: -1400 - row * 850 - (slot % 2) * 260,
      x: col,
      speed: 0,
      steer: 0,
      tilt: 0,
      drift: 0,          // -1 / 0 / 1 while sliding
      driftCharge: 0,
      boostTimer: 0,
      spinTimer: 0,
      shieldTimer: 0,
      magnetTimer: 0,
      item: null,
      itemTimer: 4 + i * 1.7,
      coins: 0,
      lap: 1,
      lapStart: 0,
      lastLap: 0,
      bestLap: 0,
      finishTime: 0,
      finished: false,
      position: i + 1,
      wobble: i * 1.37,
      laneBias: (i % 3 - 1) * 0.34,
    };
  });
}

export function resetRacer(racer, i) {
  const fresh = makeRacers()[i];
  Object.assign(racer, fresh);
}

// Rank every racer by total distance; finished karts keep their order.
export function rankRacers(racers) {
  const sorted = [...racers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.dist - a.dist;
  });
  sorted.forEach((r, i) => { r.position = i + 1; });
  return sorted;
}

// How sharp the road gets over the next stretch — AI brake for it, the
// autopilot drifts for it.
export function curveAhead(segments, dist, look = 26) {
  let worst = 0, sum = 0;
  const start = findSegment(segments, dist).index;
  for (let k = 4; k < look; k++) {
    const c = segments[(start + k) % segments.length].curve;
    sum += c;
    if (Math.abs(c) > Math.abs(worst)) worst = c;
  }
  return { worst, mean: sum / Math.max(1, look - 4) };
}

// One AI brain tick: chase the racing line, brake for hairpins, weave a
// little, avoid bananas, and rubber-band gently so the pack stays a pack.
export function driveAI(racer, ctx, dt) {
  const { segments, player, bananas, time } = ctx;
  const ahead = curveAhead(segments, racer.dist, 30);
  const seg = findSegment(segments, racer.dist);

  // Racing line: lean into the inside of the coming corner.
  let targetX = clamp(-ahead.mean * 0.16 + racer.laneBias, -0.72, 0.72);
  targetX += Math.sin(time * 0.55 + racer.wobble) * 0.1;

  // Dodge a banana peel sitting on the line.
  for (const b of bananas) {
    const dz = b.dist - racer.dist;
    if (dz > 0 && dz < 2600 && Math.abs(b.x - racer.x) < 0.4) {
      targetX = clamp(b.x + (racer.x >= b.x ? 0.62 : -0.62), -0.85, 0.85);
    }
  }
  // Drift wide of a rival directly ahead instead of rear-ending them.
  for (const other of ctx.racers) {
    if (other === racer) continue;
    const dz = other.dist - racer.dist;
    if (dz > 0 && dz < 900 && Math.abs(other.x - racer.x) < 0.34) {
      targetX = clamp(other.x + (racer.x >= other.x ? 0.55 : -0.55), -0.85, 0.85);
    }
  }

  const steerRate = 1.9 * dt * clamp(racer.speed / MAX_SPEED, 0.25, 1);
  racer.x += clamp(targetX - racer.x, -steerRate, steerRate);
  racer.steer = clamp((targetX - racer.x) * 2.2, -1, 1);
  racer.tilt = lerp(racer.tilt, racer.steer * 0.16, dt * 6);
  racer.drift = Math.abs(ahead.worst) > 3.4 && racer.speed > MAX_SPEED * 0.62
    ? Math.sign(ahead.worst) : 0;

  // Corner speed, skill, and a whisper of rubber-banding.
  const cornerFactor = 1 - clamp(Math.abs(ahead.worst) * 0.055, 0, 0.34);
  const gap = racer.dist - player.dist;
  const rubber = clamp(-gap / 90000, -0.035, 0.05);
  let top = MAX_SPEED * racer.skill * cornerFactor * (1 + rubber);
  if (racer.boostTimer > 0) top *= 1.42;
  if (Math.abs(racer.x) > 1 && !seg.shortcut) top = Math.min(top, MAX_SPEED * 0.42);
  if (racer.spinTimer > 0) top = MAX_SPEED * 0.12;

  const accel = MAX_SPEED * (racer.boostTimer > 0 ? 0.85 : 0.42);
  if (racer.speed < top) racer.speed = Math.min(top, racer.speed + accel * dt);
  else racer.speed = Math.max(top, racer.speed - MAX_SPEED * 0.9 * dt);
  racer.dist += racer.speed * dt;
}

// AI item use: leaders drop bananas, trailers fire turbos, everyone shows
// the effect so the player can read the race.
export function aiUseItem(racer, ctx, rng) {
  if (racer.itemTimer > 0) return null;
  racer.itemTimer = 6 + rng() * 9;
  const roll = rng();
  if (racer.position <= 2 && roll < 0.55) return { type: 'banana', racer };
  if (roll < 0.8) { racer.boostTimer = Math.max(racer.boostTimer, 1.6); return { type: 'turbo', racer }; }
  racer.shieldTimer = 5;
  return { type: 'shield', racer };
}

// The item lottery: the further back you are, the stronger the comeback.
export function rollItem(position, rng) {
  const r = rng();
  if (position >= 6) return r < 0.55 ? 'turbo' : r < 0.8 ? 'magnet' : 'shield';
  if (position >= 3) return r < 0.34 ? 'turbo' : r < 0.58 ? 'banana' : r < 0.8 ? 'shield' : 'magnet';
  return r < 0.42 ? 'banana' : r < 0.72 ? 'shield' : r < 0.9 ? 'magnet' : 'turbo';
}

export const kmh = (speed) => Math.round(speed / MAX_SPEED * 168);
export const segIndexAt = (segments, dist) => findSegment(segments, dist).index;
export { SEG_LEN };
