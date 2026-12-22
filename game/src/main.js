// main.js — race state, player physics, items, collisions, particles,
// input, autopilot, deterministic screenshot setups and the game loop.

import {
  MAX_SPEED, PLAYER_Z, SEG_LEN, TOTAL_LAPS, buildTrack, clamp, findSegment,
  lerp, mulberry32, overlap,
} from './track.js';
import {
  ITEMS, aiUseItem, curveAhead, driveAI, kmh, makeRacers, rankRacers, rollItem,
} from './karts.js';
import { KartAudio } from './audio.js';
import {
  drawCountdown, drawFinish, drawHUD, drawKart, drawParticles, drawPause,
  drawSky, drawSpeedLines, drawTitle, drawWorld,
} from './render.js';

const params = new URLSearchParams(location.search);
const SEED = Number(params.get('seed') || 7);
const SHOT = params.get('shot') || '';
const AUTO = params.get('auto') === '1';
const TIMESCALE = clamp(Number(params.get('timescale') || 1), 1, 40);

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const g = {
  w: 1280, h: 800, time: 0,
  track: buildTrack(SEED),
  racers: makeRacers(),
  bananas: [],
  particles: [],
  state: 'title',           // title | countdown | racing | finished
  paused: false,
  frozen: false,
  countdown: 0,
  raceTime: 0,
  camExtra: 1650,
  skyOffset: 0,
  hillOffset: 0,
  shake: 0,
  message: '',
  messageColour: '#ffd166',
  messageTimer: 0,
  itemsPicked: 0,
  startButton: null,
  scriptedInput: null,
  audio: new KartAudio(),
  rng: mulberry32(SEED * 977 + 13),
  bumpCooldown: 0,
  lastCountBeep: 9,
};
g.player = g.racers[0];

const keys = new Set();
const pointer = { down: false, x: 0, y: 0, usedItemAt: 0 };

function resize() {
  g.w = window.innerWidth;
  g.h = window.innerHeight;
  canvas.width = g.w;
  canvas.height = g.h;
}
window.addEventListener('resize', resize);
resize();

// ------------------------------------------------------------- race flow --
function resetRace() {
  g.track = buildTrack(SEED);
  g.racers = makeRacers();
  g.player = g.racers[0];
  g.bananas = [];
  g.particles = [];
  g.raceTime = 0;
  g.countdown = 0;
  g.paused = false;
  g.message = '';
  g.messageTimer = 0;
  g.itemsPicked = 0;
  g.shake = 0;
  g.rng = mulberry32(SEED * 977 + 13);
  rankRacers(g.racers);
}

function startRace() {
  resetRace();
  g.state = 'countdown';
  g.countdown = 3.6;
  g.lastCountBeep = 9;
  g.camExtra = 1650;
  g.audio.unlock();
}

function showMessage(msg, colour = '#ffd166', seconds = 2.1) {
  g.message = msg;
  g.messageColour = colour;
  g.messageTimer = seconds;
}

function finishRace() {
  const p = g.player;
  p.finished = true;
  p.finishTime = g.raceTime;
  rankRacers(g.racers);
  g.state = 'finished';
  spawnConfetti(190);
  g.audio.finishFanfare(p.position === 1);
  showMessage(p.position === 1 ? 'YOU WIN THE GP!' : `FINISHED P${p.position}`, '#ffd166', 3.5);
}

// -------------------------------------------------------------- particles --
const CONFETTI = ['#ff5a4e', '#ffd166', '#2ec4b6', '#8b5cf6', '#f472b6', '#ffffff'];

function spawnParticle(p) {
  if (g.particles.length > 520) g.particles.splice(0, g.particles.length - 520);
  g.particles.push({ life: p.maxLife, alpha: 1, rot: 0, ...p });
}

function playerScreen() {
  const scale = 0.84 / (PLAYER_Z + g.camExtra) * g.w / 2;
  return {
    x: g.w / 2 + g.player.steer * 16,
    y: g.h - 8 - g.camExtra * 0.045,
    kartW: 470 * scale,
  };
}

function spawnDriftSmoke() {
  const s = playerScreen();
  for (const side of [-1, 1]) {
    spawnParticle({
      type: 'smoke', x: s.x + side * s.kartW * 0.38, y: s.y - s.kartW * 0.05,
      vx: side * (40 + g.rng() * 70), vy: -30 - g.rng() * 60,
      size: 9 + g.rng() * 13, maxLife: 0.55 + g.rng() * 0.4,
      colour: 'rgba(245,240,255,0.75)', alpha: 0.8,
    });
  }
}

function spawnDust() {
  const s = playerScreen();
  spawnParticle({
    type: 'dust', x: s.x + (g.rng() - 0.5) * s.kartW * 0.8, y: s.y - 4,
    vx: (g.rng() - 0.5) * 160, vy: -60 - g.rng() * 130,
    size: 8 + g.rng() * 16, maxLife: 0.6 + g.rng() * 0.5,
    colour: 'rgba(232,197,140,0.8)', alpha: 0.85,
  });
}

function spawnSparks(x, y, colour = '#ffd166', count = 16) {
  for (let i = 0; i < count; i++) {
    const a = g.rng() * Math.PI * 2;
    const sp = 90 + g.rng() * 320;
    spawnParticle({
      type: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 90,
      size: 3 + g.rng() * 4, maxLife: 0.35 + g.rng() * 0.4, colour,
    });
  }
}

function spawnConfetti(count) {
  for (let i = 0; i < count; i++) {
    spawnParticle({
      type: 'confetti',
      x: g.rng() * g.w, y: -30 - g.rng() * g.h * 0.55,
      vx: (g.rng() - 0.5) * 130, vy: 90 + g.rng() * 210,
      size: 8 + g.rng() * 11, maxLife: 2.6 + g.rng() * 2.2,
      colour: CONFETTI[i % CONFETTI.length], rot: g.rng() * Math.PI,
      spin: (g.rng() - 0.5) * 11,
    });
  }
}

function updateParticles(dt) {
  for (const p of g.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.type === 'confetti') {
      p.vy = Math.min(p.vy + 150 * dt, 260);
      p.vx += Math.sin(g.time * 3 + p.rot) * 42 * dt;
      p.rot += (p.spin || 0) * dt;
    } else if (p.type === 'spark') {
      p.vy += 520 * dt;
    } else {
      p.vx *= 1 - dt * 2.2;
      p.vy -= 26 * dt;
    }
  }
  g.particles = g.particles.filter((p) => p.life > 0 && p.y < g.h + 60);
}

// ----------------------------------------------------------------- input --
function readInput() {
  if (g.scriptedInput) return g.scriptedInput;
  if (AUTO && (g.state === 'racing' || g.state === 'countdown')) return autopilotInput();
  let steer = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) steer -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) steer += 1;
  if (pointer.down && g.state === 'racing') {
    steer = clamp((pointer.x - g.w / 2) / (g.w * 0.28), -1, 1);
  }
  return {
    steer,
    gas: keys.has('ArrowUp') || keys.has('KeyW') || pointer.down,
    brake: keys.has('ArrowDown') || keys.has('KeyS'),
    drift: keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Space'),
  };
}

// The autopilot drives the player's kart for playtests and demos: racing
// line, item hunting, banana dodging, drift boosts on the sharp corners.
function autopilotInput() {
  const p = g.player;
  const ahead = curveAhead(g.track.segments, p.dist, 34);
  let targetX = clamp(-ahead.mean * 0.17, -0.7, 0.7);
  if (!p.item) {
    const seg = findSegment(g.track.segments, p.dist);
    for (let k = 2; k < 22; k++) {
      const s = g.track.segments[(seg.index + k) % g.track.segments.length];
      const box = s.boxes.find((b) => b.active);
      if (box) { targetX = box.offset; break; }
    }
  }
  for (const b of g.bananas) {
    const dz = b.dist - p.dist;
    if (dz > 0 && dz < 3000 && Math.abs(b.x - p.x) < 0.42) {
      targetX = clamp(b.x + (p.x >= b.x ? 0.66 : -0.66), -0.88, 0.88);
    }
  }
  for (const other of g.racers) {
    if (other.isPlayer) continue;
    const dz = other.dist - p.dist;
    if (dz > 0 && dz < 1000 && Math.abs(other.x - p.x) < 0.36) {
      targetX = clamp(other.x + (p.x >= other.x ? 0.58 : -0.58), -0.88, 0.88);
    }
  }
  const sharp = Math.abs(ahead.worst) > 3.1;
  const steer = clamp((targetX - p.x) * 2.6 + Math.sign(ahead.worst) * (sharp ? 0.45 : 0), -1, 1);
  if (p.item && g.raceTime > 2) {
    const rivalBehind = g.racers.some((r) => !r.isPlayer && p.dist - r.dist > 0 && p.dist - r.dist < 2600);
    if (p.item === 'turbo' && Math.abs(ahead.worst) < 2.6) useItem();
    else if (p.item === 'banana' && rivalBehind) useItem();
    else if (p.item === 'shield' || p.item === 'magnet') useItem();
  }
  return {
    steer,
    gas: true,
    brake: Math.abs(ahead.worst) > 4.9 && p.speed > MAX_SPEED * 0.82 && !p.drift,
    drift: sharp && p.speed > MAX_SPEED * 0.58,
  };
}

function useItem() {
  const p = g.player;
  if (!p.item || g.state !== 'racing') return;
  const item = p.item;
  p.item = null;
  if (item === 'turbo') {
    p.boostTimer = Math.max(p.boostTimer, 2.3);
    showMessage('TURBO!', '#ff9a2a', 1.4);
    g.audio.boost();
  } else if (item === 'shield') {
    p.shieldTimer = 6;
    showMessage('SHIELD UP', '#7dd3fc', 1.4);
    g.audio.shield();
  } else if (item === 'banana') {
    g.bananas.push({ dist: p.dist - 760, x: p.x, owner: p, age: 0 });
    showMessage('BANANA DROPPED', '#facc15', 1.4);
    g.audio.bananaDrop();
  } else if (item === 'magnet') {
    p.magnetTimer = 6;
    p.boostTimer = Math.max(p.boostTimer, 0.7);
    showMessage('COIN MAGNET!', '#e879f9', 1.4);
    g.audio.shield();
  }
}

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  g.audio.unlock();
  if (e.repeat) return;
  keys.add(e.code);
  if (e.code === 'KeyM') g.audio.toggleMute();
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (g.state === 'racing' || g.state === 'countdown') g.paused = !g.paused;
  }
  if (e.code === 'KeyR' && g.state !== 'title') startRace();
  if (e.code === 'Enter' && (g.state === 'title' || g.state === 'finished')) startRace();
  if (e.code === 'KeyE') useItem();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

canvas.addEventListener('pointerdown', (e) => {
  g.audio.unlock();
  pointer.down = true;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  const b = g.startButton;
  if ((g.state === 'title' || g.state === 'finished') && b &&
      e.clientX >= b.x && e.clientX <= b.x + b.w && e.clientY >= b.y && e.clientY <= b.y + b.h) {
    startRace();
    return;
  }
  if (g.state === 'racing') useItem();
});
canvas.addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; });
window.addEventListener('pointerup', () => { pointer.down = false; });

// --------------------------------------------------------------- updates --
function updatePlayer(dt, input) {
  const p = g.player;
  const seg = findSegment(g.track.segments, p.dist);
  const speedPct = p.speed / MAX_SPEED;
  const onRoad = Math.abs(p.x) <= 1;
  const onShortcut = seg.shortcut && p.x > 0.95 && p.x < 2.1;

  // Steering, centrifugal push and body tilt.
  const steerAuthority = dt * 2.15 * clamp(speedPct, 0, 1.25);
  const drifting = input.drift && Math.abs(input.steer) > 0.08 &&
    p.speed > MAX_SPEED * 0.44 && onRoad && p.spinTimer <= 0;
  if (p.spinTimer <= 0) {
    p.x += steerAuthority * input.steer * (drifting ? 1.5 : 1);
    p.x -= steerAuthority * speedPct * seg.curve * 0.3;
  }
  p.steer = lerp(p.steer, input.steer, dt * 9);
  p.tilt = lerp(p.tilt, input.steer * 0.13, dt * 7);

  // Drift charge -> release boost.
  if (drifting) {
    p.drift = Math.sign(input.steer);
    p.driftCharge = clamp(p.driftCharge + dt / 1.05, 0, 1);
    spawnDriftSmoke();
    if (g.rng() < 0.3) g.audio.driftTick(p.driftCharge);
  } else {
    if (p.drift && p.driftCharge > 0.34 && p.spinTimer <= 0) {
      p.boostTimer = Math.max(p.boostTimer, 0.65 + p.driftCharge * 1.35);
      showMessage(p.driftCharge > 0.85 ? 'MAX DRIFT BOOST!' : 'DRIFT BOOST!', '#7dd3fc', 1.3);
      g.audio.boost();
      const s = playerScreen();
      spawnSparks(s.x, s.y - s.kartW * 0.12, '#7dd3fc', 18);
    }
    p.drift = 0;
    p.driftCharge = Math.max(0, p.driftCharge - dt * 1.6);
  }

  // Speed: engine, brake, drag, boost ceiling, off-road bog-down.
  let top = MAX_SPEED;
  if (p.boostTimer > 0) top = MAX_SPEED * 1.45;
  if (!onRoad && !onShortcut) top = Math.min(top, MAX_SPEED * 0.4);
  if (onShortcut) top = Math.min(top, MAX_SPEED * 0.98);
  if (p.spinTimer > 0) top = MAX_SPEED * 0.12;
  if (input.gas && p.spinTimer <= 0) {
    p.speed += MAX_SPEED * (p.boostTimer > 0 ? 0.8 : 0.4) * dt * (1 - clamp(p.speed / (top * 1.12), 0, 0.92));
  } else if (input.brake) {
    p.speed -= MAX_SPEED * 0.95 * dt;
  } else {
    p.speed -= MAX_SPEED * 0.16 * dt;
  }
  if (p.speed > top) p.speed = Math.max(top, p.speed - MAX_SPEED * (onRoad ? 0.55 : 1.25) * dt);
  p.speed = clamp(p.speed, 0, MAX_SPEED * 1.5);

  if (!onRoad && !onShortcut && p.speed > MAX_SPEED * 0.16) {
    spawnDust();
    g.shake = Math.max(g.shake, 2.2);
  }
  if (Math.abs(p.x) > 2.55) {
    p.x = Math.sign(p.x) * 2.55;
    p.speed *= 0.94;
    g.shake = Math.max(g.shake, 3);
  }
  p.dist += p.speed * dt;
}

function updateTimers(racer, dt) {
  racer.boostTimer = Math.max(0, racer.boostTimer - dt);
  racer.spinTimer = Math.max(0, racer.spinTimer - dt);
  racer.shieldTimer = Math.max(0, racer.shieldTimer - dt);
  racer.magnetTimer = Math.max(0, racer.magnetTimer - dt);
  racer.itemTimer -= dt;
}

function checkPickups() {
  const p = g.player;
  const seg = findSegment(g.track.segments, p.dist);
  for (const box of seg.boxes) {
    if (!box.active || p.item) continue;
    if (overlap(p.x, 0.42, box.offset, 0.42, 0.85)) {
      box.active = false;
      box.respawn = 9;
      p.item = rollItem(p.position, g.rng);
      g.itemsPicked += 1;
      showMessage(`ITEM: ${ITEMS[p.item].label}!`, ITEMS[p.item].colour, 1.8);
      g.audio.pickup();
      const s = playerScreen();
      spawnSparks(s.x, s.y - s.kartW * 0.55, ITEMS[p.item].colour, 22);
    }
  }
  const reach = p.magnetTimer > 0 ? 1.05 : 0.34;
  for (let k = -2; k <= 3; k++) {
    const s = g.track.segments[(seg.index + k + g.track.segments.length) % g.track.segments.length];
    for (const coin of s.coins) {
      if (!coin.active) continue;
      if (Math.abs(p.x - coin.offset) < reach && Math.abs(k) <= (p.magnetTimer > 0 ? 3 : 0)) {
        coin.active = false;
        coin.respawn = 14;
        p.coins += 1;
        p.speed = Math.min(MAX_SPEED * 1.45, p.speed + MAX_SPEED * 0.012);
        g.audio.coin();
        const sp = playerScreen();
        spawnSparks(sp.x, sp.y - sp.kartW * 0.4, '#fde68a', 7);
      }
    }
  }
  if (seg.pad && Math.abs(p.x - seg.pad) < 0.34 && p.boostTimer < 0.35 && p.speed > MAX_SPEED * 0.3) {
    p.boostTimer = 1.15;
    showMessage('BOOST PAD!', '#2ec4b6', 1.1);
    g.audio.boost();
  }
}

function checkBananas(dt) {
  for (const banana of g.bananas) banana.age += dt;
  g.bananas = g.bananas.filter((banana) => {
    for (const racer of g.racers) {
      if (racer.spinTimer > 0) continue;
      if (banana.owner === racer && banana.age < 1.2) continue;
      const dz = Math.abs(racer.dist - banana.dist);
      if (dz < 300 && Math.abs(racer.x - banana.x) < 0.32) {
        if (racer.shieldTimer > 0) {
          racer.shieldTimer = 0;
          if (racer.isPlayer) { showMessage('SHIELD BLOCKED IT!', '#7dd3fc', 1.6); g.audio.shield(); }
        } else {
          racer.spinTimer = 1.15;
          racer.speed *= 0.34;
          racer.boostTimer = 0;
          if (racer.isPlayer) {
            showMessage('BANANA SLIP!', '#facc15', 1.8);
            g.audio.slip();
            g.shake = Math.max(g.shake, 5);
          } else if (Math.abs(racer.dist - g.player.dist) < 9000) {
            showMessage(`${racer.name} SLIPPED!`, '#facc15', 1.5);
          }
        }
        return false;
      }
    }
    return banana.age < 45;
  });
}

function checkCollisions(dt) {
  const p = g.player;
  g.bumpCooldown -= dt;
  for (const rival of g.racers) {
    if (rival.isPlayer) continue;
    const dz = rival.dist - p.dist;
    if (Math.abs(dz) < 540 && Math.abs(rival.x - p.x) < 0.36) {
      const push = p.x >= rival.x ? 1 : -1;
      p.x += push * dt * 2.4;
      rival.x -= push * dt * 1.1;
      if (dz > 0 && p.speed > rival.speed) p.speed = rival.speed * 0.94 + MAX_SPEED * 0.02;
      if (g.bumpCooldown <= 0) {
        g.bumpCooldown = 0.45;
        g.shake = Math.max(g.shake, 4.5);
        g.audio.bump();
        const s = playerScreen();
        spawnSparks(s.x + push * s.kartW * 0.4, s.y - s.kartW * 0.25, '#ffffff', 12);
      }
    }
  }
}

function updateLaps() {
  const L = g.track.trackLength;
  for (const racer of g.racers) {
    if (racer.finished) continue;
    const lap = racer.dist < 0 ? 1 : Math.floor(racer.dist / L) + 1;
    if (lap > racer.lap && lap <= TOTAL_LAPS) {
      racer.lap = lap;
      if (racer.isPlayer) {
        const lapTime = g.raceTime - racer.lapStart;
        racer.lastLap = lapTime;
        if (!racer.bestLap || lapTime < racer.bestLap) racer.bestLap = lapTime;
        racer.lapStart = g.raceTime;
        showMessage(lap === TOTAL_LAPS ? 'FINAL LAP!' : `LAP ${lap}!`, lap === TOTAL_LAPS ? '#ff5a7a' : '#ffd166', 2.2);
        g.audio.lapBell(lap === TOTAL_LAPS);
      }
    }
    if (racer.dist >= L * TOTAL_LAPS) {
      racer.finished = true;
      racer.finishTime = g.raceTime;
      if (racer.isPlayer) finishRace();
      else showMessage(`${racer.name} FINISHED`, '#a5f3fc', 1.6);
    }
  }
}

function respawnPickups(dt) {
  for (const seg of g.track.segments) {
    for (const box of seg.boxes) {
      if (!box.active) { box.respawn -= dt; if (box.respawn <= 0) box.active = true; }
    }
    for (const coin of seg.coins) {
      if (!coin.active) { coin.respawn -= dt; if (coin.respawn <= 0) coin.active = true; }
    }
  }
}

function update(dt) {
  g.time += dt;
  g.messageTimer = Math.max(0, g.messageTimer - dt);
  g.shake = Math.max(0, g.shake - dt * 14);
  updateParticles(dt);
  if (g.paused) return;

  const input = readInput();

  if (g.state === 'title') {
    g.camExtra = lerp(g.camExtra, 1650, dt * 2);
    for (const r of g.racers) r.tilt = Math.sin(g.time * 2 + r.wobble) * 0.02;
    return;
  }

  if (g.state === 'countdown') {
    g.countdown -= dt;
    g.camExtra = lerp(g.camExtra, 620, dt * 0.85);
    const beep = Math.ceil(g.countdown - 0.6);
    if (beep !== g.lastCountBeep && beep >= 0 && beep <= 3) {
      g.lastCountBeep = beep;
      g.audio.countBeep(beep === 0);
    }
    for (const r of g.racers) {
      r.tilt = Math.sin(g.time * 26 + r.wobble * 3) * 0.012 * (input.gas || !r.isPlayer ? 1 : 0.3);
    }
    if (g.countdown <= 0) {
      g.state = 'racing';
      g.raceTime = 0;
      g.player.lapStart = 0;
      if (input.gas || AUTO) {
        g.player.boostTimer = 1.05;
        showMessage('LAUNCH BOOST!', '#4ade80', 1.5);
        g.audio.boost();
      }
    }
    return;
  }

  // racing or finished: the field keeps running either way, and the clock
  // keeps ticking so late finishers get their own times (the HUD freezes
  // on the player's finish time).
  g.raceTime += dt;
  g.camExtra = lerp(g.camExtra, g.state === 'finished' ? 460 : 0, dt * (g.state === 'finished' ? 0.8 : 1.7));

  if (g.state === 'racing') updatePlayer(dt, input);
  else {
    const p = g.player;
    p.speed = Math.max(MAX_SPEED * 0.34, p.speed - MAX_SPEED * 0.22 * dt);
    p.x = lerp(p.x, 0, dt * 0.7);
    p.steer = lerp(p.steer, 0, dt * 3);
    p.dist += p.speed * dt;
    if (g.rng() < 0.16) spawnConfetti(3);
  }

  for (const racer of g.racers) {
    updateTimers(racer, dt);
    if (racer.isPlayer) continue;
    if (g.raceTime < racer.index * 0.06 && g.state === 'racing') continue;
    driveAI(racer, { segments: g.track.segments, player: g.player, racers: g.racers, bananas: g.bananas, time: g.time }, dt);
    if (g.state === 'racing') {
      const event = aiUseItem(racer, {}, g.rng);
      if (event && event.type === 'banana') {
        g.bananas.push({ dist: racer.dist - 760, x: racer.x, owner: racer, age: 0 });
      }
    }
  }

  if (g.state === 'racing') {
    checkPickups();
    checkCollisions(dt);
  }
  checkBananas(dt);
  updateLaps();
  respawnPickups(dt);
  rankRacers(g.racers);

  const seg = findSegment(g.track.segments, g.player.dist);
  const speedPct = g.player.speed / MAX_SPEED;
  g.skyOffset = (g.skyOffset + seg.curve * speedPct * dt * 0.55) % 400;
  g.hillOffset = (g.hillOffset + seg.curve * speedPct * dt * 0.3) % 400;

  g.audio.setEngine(clamp(speedPct, 0, 1.45) / 1.45, g.player.boostTimer > 0,
    g.player.drift !== 0, g.state === 'racing');
}

// ---------------------------------------------------------------- render --
function render() {
  ctx.save();
  if (g.shake > 0.1) {
    ctx.translate((g.rng() - 0.5) * g.shake * 2, (g.rng() - 0.5) * g.shake * 1.4);
  }
  drawSky(ctx, g);
  drawWorld(ctx, g);
  drawParticles(ctx, g.particles.filter((p) => p.type !== 'confetti'));
  const s = playerScreen();
  drawKart(ctx, s.x, s.y, s.kartW, g.player, g.time, true);
  drawParticles(ctx, g.particles.filter((p) => p.type === 'confetti'));
  if (g.state === 'racing') {
    drawSpeedLines(ctx, g, clamp((g.player.speed / MAX_SPEED - 0.92) * 1.8, 0, 1));
  }
  ctx.restore();

  if (g.state === 'title') drawTitle(ctx, g);
  else {
    drawHUD(ctx, g);
    if (g.state === 'countdown' || (g.state === 'racing' && g.raceTime < 0.75)) {
      if (g.state === 'racing') g.countdown = -g.raceTime;
      drawCountdown(ctx, g);
    }
    if (g.state === 'finished') drawFinish(ctx, g);
    if (g.paused) drawPause(ctx, g);
  }
  publishState();
}

function publishState() {
  const p = g.player;
  window.__game = {
    state: g.state,
    lap: Math.min(p.lap, TOTAL_LAPS),
    position: p.position,
    speedKmh: kmh(p.speed),
    itemsPicked: g.itemsPicked,
    coins: p.coins,
    item: p.item,
    finished: p.finished,
    finalPosition: p.finished ? p.position : null,
    raceTime: Number(g.raceTime.toFixed(2)),
    dist: Math.round(p.dist),
    trackLength: g.track.trackLength,
    errors: window.__errors || [],
  };
  statusEl.textContent = JSON.stringify(window.__game);
}
window.__errors = [];
window.addEventListener('error', (e) => { window.__errors.push(String(e.message || e)); });

// ------------------------------------------- deterministic screenshot set --
// Each shot places the real game in a real race state, simulates a few
// ticks with scripted input, then freezes: the render is the game's own.
function placeField(playerDist, aheadCount, gap = 1250) {
  const p = g.player;
  p.dist = playerDist;
  let ahead = 0, behind = 0;
  for (const r of g.racers) {
    if (r.isPlayer) continue;
    if (ahead < aheadCount) { ahead += 1; r.dist = playerDist + gap * ahead + (ahead % 2) * 420; }
    else { behind += 1; r.dist = playerDist - gap * behind - (behind % 2) * 380; }
    r.x = (r.index % 2 ? 0.38 : -0.4) + (r.index % 3 - 1) * 0.14;
    r.speed = MAX_SPEED * 0.88;
  }
  rankRacers(g.racers);
}

function simulate(steps, input) {
  g.scriptedInput = input;
  for (let i = 0; i < steps; i++) update(1 / 60);
  g.scriptedInput = null;
}

function setupShot(shot) {
  resetRace();
  const L = g.track.trackLength;
  if (shot === '1' || shot === 'grid') {
    g.state = 'countdown';
    g.countdown = 2.05;
    g.camExtra = 840;
    g.time = 4.2;
  } else if (shot === '2' || shot === 'drift') {
    g.state = 'racing';
    g.raceTime = 21.4;
    g.camExtra = 0;
    placeField(L * 0.27 - 9800, 2, 1050);
    g.racers[1].x = -0.3;
    g.racers[2].x = 0.34;
    g.player.speed = MAX_SPEED * 0.94;
    g.player.x = 0.3;
    g.player.boostTimer = 1.6;
    g.player.lapStart = 4;
    simulate(24, { steer: -0.85, gas: true, brake: false, drift: true });
    g.player.boostTimer = Math.max(g.player.boostTimer, 1.1);
    g.racers[1].dist = g.player.dist + 1450;
    g.racers[1].x = -0.32;
    g.racers[2].dist = g.player.dist + 2650;
    g.racers[2].x = 0.36;
    rankRacers(g.racers);
    g.player.drift = -1;
    g.player.driftCharge = 0.86;
    showMessage('DRIFT BOOST!', '#7dd3fc', 2);
  } else if (shot === '3' || shot === 'item') {
    g.state = 'racing';
    g.raceTime = 36.8;
    g.camExtra = 0;
    placeField(L + L * 0.47 - 8600, 1, 1250);
    g.racers[1].x = -0.34;
    g.player.lap = 2;
    g.player.lapStart = 18.4;
    g.player.bestLap = 17.6;
    g.player.speed = MAX_SPEED * 0.9;
    g.player.x = -0.18;
    g.player.item = 'turbo';
    g.itemsPicked = 2;
    g.player.coins = 7;
    g.bananas.push({ dist: g.player.dist + 5200, x: 0.3, owner: g.racers[1], age: 3 });
    simulate(18, { steer: 0.35, gas: true, brake: false, drift: false });
    g.player.item = 'turbo';
    showMessage('ITEM: TURBO!', '#ff9a2a', 2);
  } else if (shot === '4' || shot === 'finish') {
    g.state = 'finished';
    g.raceTime = 53.6;
    g.camExtra = 430;
    placeField(L * TOTAL_LAPS + 620, 0, 2100);
    const p = g.player;
    p.lap = TOTAL_LAPS;
    p.finished = true;
    p.finishTime = 53.6;
    p.bestLap = 16.9;
    p.speed = MAX_SPEED * 0.72;
    p.boostTimer = 0.9;
    p.coins = 14;
    g.itemsPicked = 4;
    rankRacers(g.racers);
    spawnConfetti(240);
    simulate(34, { steer: 0, gas: false, brake: false, drift: false });
    spawnConfetti(170);
    for (let i = 0; i < 55; i++) updateParticles(1 / 60);
    g.state = 'finished';
    rankRacers(g.racers);
  }
  g.frozen = true;
  render();
}

// Headless full-race simulation for playtests: ?auto=1&sim=1 runs the
// whole Grand Prix at fixed 60 Hz ticks without waiting for frames.
function simulateWholeRace() {
  startRace();
  for (let tick = 0; tick < 60 * 240; tick++) {
    update(1 / 60);
    if (g.state === 'finished' && tick > 60) break;
  }
  g.frozen = true;
  render();
}

if (SHOT) setupShot(SHOT);
else if (AUTO && params.get('sim') === '1') simulateWholeRace();
else if (AUTO) startRace();
else { resetRace(); g.state = 'title'; }

// ------------------------------------------------------------------ loop --
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  if (g.frozen) { render(); return; }
  const dt = clamp((now - last) / 1000, 0, 1 / 20);
  last = now;
  if (TIMESCALE > 1) {
    // Playtest fast-forward: fixed 60 Hz ticks, several per frame.
    for (let i = 0; i < TIMESCALE; i++) update(1 / 60);
  } else {
    update(dt);
  }
  render();
}
requestAnimationFrame(frame);
