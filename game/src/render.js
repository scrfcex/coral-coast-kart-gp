// render.js — everything the player sees: sunset sky, pseudo-3D road,
// hand-drawn karts and scenery sprites, particles, HUD, minimap, overlays.

import {
  CAM_DEPTH, DRAW_DIST, MAX_SPEED, PLAYER_Z, ROAD_W, RUMBLE, SEG_LEN,
  TOTAL_LAPS, clamp, findSegment, lerp, minimapPoint,
} from './track.js';
import { ITEMS, kmh } from './karts.js';

const THEMES = {
  beach:   { ground: ['#f4d58d', '#eec97e'], road: ['#50546a', '#484c60'], edge: '#ffe3a3' },
  hill:    { ground: ['#69b84c', '#5da843'], road: ['#4c5064', '#44485c'], edge: '#d9f2b6' },
  harbour: { ground: ['#cbb79c', '#bfa98c'], road: ['#424a5e', '#3b4254'], edge: '#e8dcc4' },
  pier:    { ground: ['#eed096', '#e4c384'], road: ['#585064', '#50485c'], edge: '#ffe9b0' },
};

export function project(p, cameraX, cameraY, cameraZ, w, h) {
  p.camera.x = (p.world.x || 0) - cameraX;
  p.camera.y = (p.world.y || 0) - cameraY;
  p.camera.z = (p.world.z || 0) - cameraZ;
  p.screen.scale = CAM_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(w / 2 + p.screen.scale * p.camera.x * w / 2);
  p.screen.y = Math.round(h / 2 - p.screen.scale * p.camera.y * h / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * w / 2);
}

function polygon(ctx, x1, y1, x2, y2, x3, y3, x4, y4, colour) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

function panel(ctx, x, y, w, h, r = 14, alpha = 0.52) {
  ctx.fillStyle = `rgba(16,12,44,${alpha})`;
  roundRect(ctx, x, y, w, h, r); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, x, y, w, h, r); ctx.stroke();
}

function text(ctx, str, x, y, size, colour = '#ffffff', align = 'left', weight = 800) {
  ctx.font = `${weight} ${size}px "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(20,10,40,0.55)';
  ctx.fillText(str, x + 2, y + 2);
  ctx.fillStyle = colour;
  ctx.fillText(str, x, y);
}

export const formatTime = (t, allowZero = false) => {
  if (t == null || t < 0 || (t === 0 && !allowZero)) return '--:--.-';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
};

// ---------------------------------------------------------------- sky ----
export function drawSky(ctx, g) {
  const { w, h, time } = g;
  const grad = ctx.createLinearGradient(0, 0, 0, h * 0.62);
  grad.addColorStop(0, '#2e1a63');
  grad.addColorStop(0.34, '#8e2f72');
  grad.addColorStop(0.62, '#e6506b');
  grad.addColorStop(0.85, '#ff8a4c');
  grad.addColorStop(1, '#ffd166');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Stars fading in at the top of the dusk.
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 46; i++) {
    const sx = ((i * 173.3 + g.skyOffset * 12) % (w + 40) + w + 40) % (w + 40) - 20;
    const sy = (i * 47.7) % (h * 0.26);
    ctx.globalAlpha = 0.25 + ((i * 7) % 10) / 16;
    ctx.fillRect(sx, sy, 2, 2);
  }
  ctx.globalAlpha = 1;

  // The big low sun, with a halo.
  const sunX = w * 0.68 - (g.skyOffset * 30 % w) * 0.12;
  const sunY = h * 0.415;
  const halo = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, h * 0.34);
  halo.addColorStop(0, 'rgba(255,214,120,0.85)');
  halo.addColorStop(0.35, 'rgba(255,150,90,0.35)');
  halo.addColorStop(1, 'rgba(255,120,90,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, w, h * 0.66);
  ctx.fillStyle = '#ffe29a';
  ctx.beginPath(); ctx.arc(sunX, sunY, h * 0.085, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(sunX, sunY, h * 0.066, 0, Math.PI * 2); ctx.fill();

  drawClouds(ctx, g);
  drawBalloon(ctx, w * 0.3 - g.skyOffset * 14 % (w * 0.4), h * 0.15 + Math.sin(time * 0.4) * 6, h * 0.062, '#ff5a7a', '#ffd166');
  drawBalloon(ctx, w * 0.81 - g.skyOffset * 10 % (w * 0.4), h * 0.125 + Math.cos(time * 0.33) * 5, h * 0.06, '#12b5a5', '#ffffff');
  drawBalloon(ctx, w * 0.44 - g.skyOffset * 18 % (w * 0.4), h * 0.07 + Math.sin(time * 0.5 + 2) * 4, h * 0.045, '#8b5cf6', '#f9a8d4');

  // Purple headland silhouette, then the teal sea with sun glitter.
  ctx.fillStyle = '#4a2566';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.47);
  for (let x = 0; x <= w; x += 32) {
    const px = x + g.hillOffset * 22;
    ctx.lineTo(x, h * 0.47 - (Math.sin(px * 0.006) * 0.5 + Math.sin(px * 0.017 + 2) * 0.3 + 0.8) * h * 0.055);
  }
  ctx.lineTo(w, h * 0.47); ctx.closePath(); ctx.fill();

  const sea = ctx.createLinearGradient(0, h * 0.455, 0, h * 0.56);
  sea.addColorStop(0, '#ffb37a');
  sea.addColorStop(0.25, '#2ec4b6');
  sea.addColorStop(1, '#0e7c86');
  ctx.fillStyle = sea;
  ctx.fillRect(0, h * 0.455, w, h * 0.115);
  ctx.strokeStyle = 'rgba(255,240,200,0.65)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 26; i++) {
    const y = h * (0.465 + (i % 7) * 0.013);
    const x = ((i * 211 + time * (14 + i % 5 * 6)) % (w + 120)) - 60;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 22 + (i % 4) * 12, y); ctx.stroke();
  }
  // Wet-sand shoreline band under the sea.
  ctx.fillStyle = '#f7dc9f';
  ctx.fillRect(0, h * 0.565, w, h * 0.05);
}

function drawClouds(ctx, g) {
  const { w, h, time } = g;
  for (let i = 0; i < 9; i++) {
    const cw = w * (0.09 + (i % 3) * 0.035);
    const x = (((i * 331 + time * (3 + i % 3) - g.skyOffset * 26) % (w + cw * 2)) + w + cw * 2) % (w + cw * 2) - cw;
    const y = h * (0.05 + (i % 4) * 0.065);
    ctx.fillStyle = i % 2 ? 'rgba(255,165,195,0.42)' : 'rgba(255,200,165,0.45)';
    for (const [dx, dy, r] of [[0, 0, 0.32], [0.3, -0.1, 0.42], [0.62, 0, 0.34], [0.32, 0.1, 0.4]]) {
      ctx.beginPath();
      ctx.ellipse(x + dx * cw, y + dy * cw * 0.4, r * cw, r * cw * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawBalloon(ctx, x, y, r, c1, c2) {
  // A round envelope that tapers to a narrow mouth, with gore stripes
  // following the envelope profile, rigging lines and a woven basket.
  // (Five full-height ellipses side by side read as a tilted pill.)
  ctx.save();
  ctx.translate(x, y);
  const top = -r, mouthY = r * 0.8, mouthHalf = r * 0.34;
  // Half-width of the envelope at s = 0 (crown) .. 1 (mouth).
  const halfW = (s) => {
    if (s <= 0.55) return r * 0.96 * Math.pow(Math.sin((s / 0.55) * Math.PI * 0.5), 0.72);
    const t = (s - 0.55) / 0.45;
    return r * 0.96 + (mouthHalf - r * 0.96) * (t * t * (3 - 2 * t));
  };
  const steps = 16;
  const envelope = () => {
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const px = -halfW(s), py = top + s * (mouthY - top);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    for (let i = steps; i >= 0; i--) {
      const s = i / steps;
      ctx.lineTo(halfW(s), top + s * (mouthY - top));
    }
    ctx.closePath();
  };
  // Gore stripes: bands between neighbouring profile fractions, so they
  // converge at the crown and the mouth like real balloon panels.
  const gores = [-1, -0.66, -0.33, 0, 0.33, 0.66, 1];
  envelope();
  ctx.save();
  ctx.clip();
  ctx.fillStyle = c2;
  ctx.fillRect(-r, top, r * 2, mouthY - top);
  for (let gi = 0; gi < gores.length - 1; gi++) {
    if (gi % 2 === 0) continue; // alternate panels keep the base colour
    ctx.fillStyle = c1;
    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const s = i / steps;
      const px = gores[gi] * halfW(s), py = top + s * (mouthY - top);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    for (let i = steps; i >= 0; i--) {
      const s = i / steps;
      ctx.lineTo(gores[gi + 1] * halfW(s), top + s * (mouthY - top));
    }
    ctx.closePath(); ctx.fill();
  }
  // Soft shade low on the envelope and a sunlit highlight upper left.
  const shade = ctx.createLinearGradient(0, top, 0, mouthY);
  shade.addColorStop(0, 'rgba(255,255,255,0.20)');
  shade.addColorStop(0.55, 'rgba(255,255,255,0)');
  shade.addColorStop(1, 'rgba(60,10,40,0.28)');
  ctx.fillStyle = shade;
  ctx.fillRect(-r, top, r * 2, mouthY - top);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.beginPath();
  ctx.ellipse(-r * 0.38, -r * 0.42, r * 0.2, r * 0.34, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  envelope();
  ctx.strokeStyle = 'rgba(70,25,45,0.55)';
  ctx.lineWidth = Math.max(1, r * 0.04);
  ctx.stroke();
  // Mouth band, rigging lines down to the basket.
  ctx.fillStyle = 'rgba(70,25,45,0.75)';
  ctx.fillRect(-mouthHalf, mouthY - r * 0.05, mouthHalf * 2, r * 0.1);
  const basketY = r * 1.34, basketHalf = r * 0.27, basketH = r * 0.4;
  ctx.strokeStyle = 'rgba(60,30,20,0.85)';
  ctx.lineWidth = Math.max(1, r * 0.035);
  ctx.beginPath();
  ctx.moveTo(-mouthHalf * 0.9, mouthY); ctx.lineTo(-basketHalf, basketY);
  ctx.moveTo(mouthHalf * 0.9, mouthY); ctx.lineTo(basketHalf, basketY);
  ctx.moveTo(0, mouthY); ctx.lineTo(0, basketY);
  ctx.stroke();
  // Basket: slightly tapered, with a rim and woven horizontal bands.
  ctx.fillStyle = '#9a652e';
  ctx.beginPath();
  ctx.moveTo(-basketHalf, basketY);
  ctx.lineTo(basketHalf, basketY);
  ctx.lineTo(basketHalf * 0.8, basketY + basketH);
  ctx.lineTo(-basketHalf * 0.8, basketY + basketH);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#6f4519';
  ctx.fillRect(-basketHalf * 1.06, basketY - r * 0.045, basketHalf * 2.12, r * 0.09);
  ctx.strokeStyle = 'rgba(80,45,15,0.65)';
  ctx.lineWidth = Math.max(1, r * 0.03);
  for (const f of [0.36, 0.68]) {
    const wy = basketY + basketH * f, wh = basketHalf * (1 - 0.2 * f);
    ctx.beginPath(); ctx.moveTo(-wh, wy); ctx.lineTo(wh, wy); ctx.stroke();
  }
  ctx.restore();
}

// --------------------------------------------------------------- road ----
function renderSegment(ctx, g, seg) {
  const { w } = g;
  const p1 = seg.p1.screen, p2 = seg.p2.screen;
  const alt = Math.floor(seg.index / RUMBLE) % 2;
  const theme = THEMES[seg.theme] || THEMES.beach;

  ctx.fillStyle = theme.ground[alt];
  ctx.fillRect(0, p2.y, w, p1.y - p2.y);

  // Pier boardwalk shortcut: planks running beside the asphalt.
  if (seg.shortcut) {
    polygon(ctx,
      p1.x + p1.w * 1.04, p1.y, p1.x + p1.w * 2.05, p1.y,
      p2.x + p2.w * 2.05, p2.y, p2.x + p2.w * 1.04, p2.y,
      alt ? '#a4713d' : '#96652f');
    polygon(ctx,
      p1.x + p1.w * 2.0, p1.y, p1.x + p1.w * 2.12, p1.y,
      p2.x + p2.w * 2.12, p2.y, p2.x + p2.w * 2.0, p2.y, '#6f4a22');
  }

  const r1 = p1.w * 1.16, r2 = p2.w * 1.16;
  polygon(ctx, p1.x - r1, p1.y, p1.x + r1, p1.y, p2.x + r2, p2.y, p2.x - r2, p2.y,
    alt ? '#ff5a4e' : '#fff6e8');
  polygon(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y, p2.x + p2.w, p2.y, p2.x - p2.w, p2.y,
    theme.road[alt]);
  // Pale edge lines just inside the rumble strips.
  for (const s of [-1, 1]) {
    polygon(ctx,
      p1.x + s * p1.w * 0.965, p1.y, p1.x + s * p1.w * 0.925, p1.y,
      p2.x + s * p2.w * 0.925, p2.y, p2.x + s * p2.w * 0.965, p2.y, theme.edge);
  }
  // Lane dashes.
  if (alt === 0) {
    for (const lane of [-0.34, 0.34]) {
      const lw1 = Math.max(1, p1.w * 0.018), lw2 = Math.max(1, p2.w * 0.018);
      polygon(ctx,
        p1.x + p1.w * lane - lw1, p1.y, p1.x + p1.w * lane + lw1, p1.y,
        p2.x + p2.w * lane + lw2, p2.y, p2.x + p2.w * lane - lw2, p2.y,
        'rgba(255,233,168,0.85)');
    }
  }
  if (seg.pad) drawBoostPad(ctx, seg);
  if (seg.startLine) drawStartLine(ctx, seg);
  if (seg.fog > 0.02) {
    ctx.fillStyle = `rgba(255,158,110,${seg.fog * 0.5})`;
    ctx.fillRect(0, p2.y, w, p1.y - p2.y);
  }
}

function drawBoostPad(ctx, seg) {
  const p1 = seg.p1.screen, p2 = seg.p2.screen;
  const lane = seg.pad;
  polygon(ctx,
    p1.x + p1.w * (lane - 0.3), p1.y, p1.x + p1.w * (lane + 0.3), p1.y,
    p2.x + p2.w * (lane + 0.3), p2.y, p2.x + p2.w * (lane - 0.3), p2.y,
    '#0ea5b7');
  polygon(ctx,
    p1.x + p1.w * (lane - 0.16), p1.y, p1.x + p1.w * lane, p1.y - (p1.y - p2.y) * 0.7,
    p1.x + p1.w * (lane + 0.16), p1.y, p1.x + p1.w * lane, p1.y - (p1.y - p2.y) * 0.25,
    '#a5f3fc');
}

function drawStartLine(ctx, seg) {
  const p1 = seg.p1.screen, p2 = seg.p2.screen;
  const cols = 10;
  for (let c = 0; c < cols; c++) {
    const a = -1 + (c / cols) * 2, b = -1 + ((c + 1) / cols) * 2;
    polygon(ctx,
      p1.x + p1.w * a, p1.y, p1.x + p1.w * b, p1.y,
      p2.x + p2.w * b, p2.y, p2.x + p2.w * a, p2.y,
      (c + seg.index) % 2 ? '#14141c' : '#ffffff');
  }
}

// Project every visible segment, paint the road, then paint what stands on
// it from far to near so nearer karts overlap farther ones.
export function drawWorld(ctx, g) {
  const { w, h, track, player } = g;
  const segments = track.segments;
  const cameraZ = player.dist - PLAYER_Z - g.camExtra;
  const position = ((cameraZ % track.trackLength) + track.trackLength) % track.trackLength;
  const base = findSegment(segments, position);
  const basePct = (position % SEG_LEN) / SEG_LEN;
  const playerSeg = findSegment(segments, player.dist);
  const playerPct = (((player.dist % SEG_LEN) + SEG_LEN) % SEG_LEN) / SEG_LEN;
  const playerY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPct);
  const camH = 1180 + g.camExtra * 0.5;

  let maxY = h;
  let x = 0, dx = -(base.curve * basePct);
  for (let n = 0; n < DRAW_DIST; n++) {
    const seg = segments[(base.index + n) % segments.length];
    seg.looped = seg.index < base.index;
    seg.fog = Math.pow(n / DRAW_DIST, 2.1);
    seg.clip = maxY;
    const loopZ = seg.looped ? track.trackLength : 0;
    project(seg.p1, player.x * ROAD_W - x, playerY + camH, position - loopZ, w, h);
    project(seg.p2, player.x * ROAD_W - x - dx, playerY + camH, position - loopZ, w, h);
    x += dx;
    dx += seg.curve;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) continue;
    renderSegment(ctx, g, seg);
    maxY = seg.p1.screen.y;
  }

  for (let n = DRAW_DIST - 1; n > 0; n--) {
    const seg = segments[(base.index + n) % segments.length];
    drawSegmentContents(ctx, g, seg);
  }
}

function spriteSpot(g, seg, offset, pct = 0) {
  const p1 = seg.p1.screen, p2 = seg.p2.screen;
  const scale = lerp(p1.scale, p2.scale, pct) * g.w / 2;
  return {
    x: lerp(p1.x, p2.x, pct) + scale * offset * ROAD_W,
    y: lerp(p1.y, p2.y, pct),
    scale,
  };
}

function drawSegmentContents(ctx, g, seg) {
  if (seg.p1.camera.z <= CAM_DEPTH) return;
  // Karts and pickups between the camera and the player would loom huge
  // across the bottom of the frame; they are behind us, so skip them.
  const tooClose = seg.p1.camera.z < PLAYER_Z * 0.52;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, g.w, seg.clip);
  ctx.clip();

  for (const sprite of seg.sprites) {
    const spot = spriteSpot(g, seg, sprite.offset);
    if (spot.x < -g.w * 0.6 || spot.x > g.w * 1.6) continue;
    drawSprite(ctx, g, sprite, spot);
  }
  for (const coin of seg.coins) {
    if (!coin.active || tooClose) continue;
    const spot = spriteSpot(g, seg, coin.offset, 0.5);
    drawCoin(ctx, spot.x, spot.y - 320 * spot.scale, 300 * spot.scale, g.time);
  }
  for (const box of seg.boxes) {
    if (!box.active || tooClose) continue;
    const spot = spriteSpot(g, seg, box.offset, 0.5);
    drawItemBox(ctx, spot.x, spot.y - 430 * spot.scale, 430 * spot.scale, g.time + box.spin);
  }
  for (const banana of g.bananas) {
    if (findSegment(g.track.segments, banana.dist) !== seg) continue;
    const pct = (((banana.dist % SEG_LEN) + SEG_LEN) % SEG_LEN) / SEG_LEN;
    const spot = spriteSpot(g, seg, banana.x, pct);
    drawBanana(ctx, spot.x, spot.y, 340 * spot.scale);
  }
  for (const racer of g.racers) {
    if (racer.isPlayer || tooClose || racer.dist < g.player.dist - 120) continue;
    if (findSegment(g.track.segments, racer.dist) !== seg) continue;
    const pct = (((racer.dist % SEG_LEN) + SEG_LEN) % SEG_LEN) / SEG_LEN;
    const spot = spriteSpot(g, seg, racer.x, pct);
    const kartW = 470 * spot.scale;
    if (kartW < 4) continue;
    drawKart(ctx, spot.x, spot.y, kartW, racer, g.time, false);
  }
  ctx.restore();
}

// ------------------------------------------------------------ sprites ----
function drawSprite(ctx, g, sprite, spot) {
  const s = spot.scale * (sprite.scale || 1);
  switch (sprite.type) {
    case 'palm': drawPalm(ctx, spot.x, spot.y, 2180 * s, sprite.flip); break;
    case 'umbrella': drawUmbrella(ctx, spot.x, spot.y, 1050 * s, sprite.hue); break;
    case 'rock': drawRock(ctx, spot.x, spot.y, 620 * s); break;
    case 'hut': drawHut(ctx, spot.x, spot.y, 1500 * s, sprite.hue); break;
    case 'lamp': drawLamp(ctx, spot.x, spot.y, 1500 * s, Math.sign(sprite.offset)); break;
    case 'crate': drawCrate(ctx, spot.x, spot.y, 560 * s); break;
    case 'grandstand': drawGrandstand(ctx, spot.x, spot.y, 2650 * s, g.time); break;
    case 'flag': drawFlag(ctx, spot.x, spot.y, 1250 * s, sprite.hue, g.time); break;
    case 'sign': drawSign(ctx, spot.x, spot.y, 1150 * s, sprite.text); break;
    case 'lighthouse': drawLighthouse(ctx, spot.x, spot.y, 3600 * s, g.time); break;
    case 'arch': drawArch(ctx, g, spot); break;
    default: break;
  }
}

function drawPalm(ctx, x, y, hgt, flip) {
  if (hgt < 6) return;
  const dir = flip ? -1 : 1;
  const topX = x + dir * hgt * 0.16, topY = y - hgt;
  ctx.strokeStyle = '#7c4a21';
  ctx.lineWidth = Math.max(1.5, hgt * 0.045);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + dir * hgt * 0.03, y - hgt * 0.55, topX, topY);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(90,50,20,0.55)';
  ctx.lineWidth = Math.max(1, hgt * 0.012);
  for (let i = 1; i < 6; i++) {
    const t = i / 6;
    ctx.beginPath();
    ctx.moveTo(x + dir * hgt * 0.16 * t * t - hgt * 0.03, y - hgt * t);
    ctx.lineTo(x + dir * hgt * 0.16 * t * t + hgt * 0.03, y - hgt * t - hgt * 0.02);
    ctx.stroke();
  }
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 1.5 - Math.PI * 0.95;
    const len = hgt * (0.42 + (i % 3) * 0.05);
    ctx.strokeStyle = i % 2 ? '#1d9e57' : '#27b364';
    ctx.lineWidth = Math.max(1.5, hgt * 0.035);
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo(
      topX + Math.cos(ang) * len * 0.6, topY + Math.sin(ang) * len * 0.55 - hgt * 0.06,
      topX + Math.cos(ang) * len, topY + Math.sin(ang) * len * 0.55 + hgt * 0.14);
    ctx.stroke();
  }
  ctx.fillStyle = '#8a5a2b';
  for (const dx of [-0.05, 0.045]) {
    ctx.beginPath(); ctx.arc(topX + dx * hgt, topY + hgt * 0.035, hgt * 0.045, 0, Math.PI * 2); ctx.fill();
  }
}

function drawUmbrella(ctx, x, y, hgt, hue) {
  const cols = ['#ff5a7a', '#12b5a5', '#fbbf24', '#8b5cf6'];
  ctx.strokeStyle = '#e8e2d4';
  ctx.lineWidth = Math.max(1.5, hgt * 0.03);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + hgt * 0.08, y - hgt * 0.72); ctx.stroke();
  for (let i = 0; i < 6; i++) {
    ctx.fillStyle = i % 2 ? '#ffffff' : cols[hue % 4];
    ctx.beginPath();
    ctx.moveTo(x + hgt * 0.08, y - hgt * 0.98);
    ctx.arc(x + hgt * 0.08, y - hgt * 0.72, hgt * 0.55, Math.PI + (i / 6) * Math.PI, Math.PI + ((i + 1) / 6) * Math.PI);
    ctx.closePath(); ctx.fill();
  }
}

function drawRock(ctx, x, y, hgt) {
  ctx.fillStyle = '#8d7d8f';
  ctx.beginPath();
  ctx.moveTo(x - hgt * 0.55, y);
  ctx.lineTo(x - hgt * 0.34, y - hgt * 0.62);
  ctx.lineTo(x + hgt * 0.08, y - hgt * 0.86);
  ctx.lineTo(x + hgt * 0.5, y - hgt * 0.4);
  ctx.lineTo(x + hgt * 0.58, y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#a794ab';
  ctx.beginPath();
  ctx.moveTo(x - hgt * 0.34, y - hgt * 0.62);
  ctx.lineTo(x + hgt * 0.08, y - hgt * 0.86);
  ctx.lineTo(x + hgt * 0.18, y - hgt * 0.34);
  ctx.lineTo(x - hgt * 0.12, y - hgt * 0.3);
  ctx.closePath(); ctx.fill();
}

function drawHut(ctx, x, y, hgt, hue) {
  const walls = ['#ffe8c9', '#d9f2e4', '#fde2e4'][hue % 3];
  ctx.fillStyle = walls;
  ctx.fillRect(x - hgt * 0.42, y - hgt * 0.52, hgt * 0.84, hgt * 0.52);
  ctx.fillStyle = '#b4713a';
  ctx.beginPath();
  ctx.moveTo(x - hgt * 0.55, y - hgt * 0.52);
  ctx.lineTo(x, y - hgt * 0.95);
  ctx.lineTo(x + hgt * 0.55, y - hgt * 0.52);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#5b3a1e';
  ctx.fillRect(x - hgt * 0.11, y - hgt * 0.36, hgt * 0.22, hgt * 0.36);
  ctx.fillStyle = '#7dd3fc';
  ctx.fillRect(x - hgt * 0.34, y - hgt * 0.42, hgt * 0.16, hgt * 0.16);
  ctx.fillRect(x + hgt * 0.18, y - hgt * 0.42, hgt * 0.16, hgt * 0.16);
}

function drawLamp(ctx, x, y, hgt, side) {
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = Math.max(1.5, hgt * 0.028);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - hgt);
  ctx.quadraticCurveTo(x, y - hgt * 1.08, x - side * hgt * 0.24, y - hgt * 1.06);
  ctx.stroke();
  const glow = ctx.createRadialGradient(x - side * hgt * 0.26, y - hgt * 1.05, 1, x - side * hgt * 0.26, y - hgt * 1.05, hgt * 0.22);
  glow.addColorStop(0, 'rgba(255,230,160,0.95)');
  glow.addColorStop(1, 'rgba(255,200,110,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(x - side * hgt * 0.26, y - hgt * 1.05, hgt * 0.22, 0, Math.PI * 2); ctx.fill();
}

function drawCrate(ctx, x, y, hgt) {
  ctx.fillStyle = '#a4713d';
  ctx.fillRect(x - hgt * 0.4, y - hgt * 0.8, hgt * 0.8, hgt * 0.8);
  ctx.fillStyle = '#8a5a2b';
  ctx.fillRect(x - hgt * 0.28, y - hgt * 1.32, hgt * 0.62, hgt * 0.56);
  ctx.strokeStyle = 'rgba(70,42,16,0.7)';
  ctx.lineWidth = Math.max(1, hgt * 0.035);
  ctx.strokeRect(x - hgt * 0.4, y - hgt * 0.8, hgt * 0.8, hgt * 0.8);
  ctx.beginPath();
  ctx.moveTo(x - hgt * 0.4, y - hgt * 0.8); ctx.lineTo(x + hgt * 0.4, y);
  ctx.moveTo(x + hgt * 0.4, y - hgt * 0.8); ctx.lineTo(x - hgt * 0.4, y);
  ctx.stroke();
}

function drawGrandstand(ctx, x, y, wid, time) {
  const hgt = wid * 0.42;
  ctx.fillStyle = '#3b2a63';
  ctx.fillRect(x - wid / 2, y - hgt, wid, hgt);
  // Crowd: rows of bobbing coloured dots.
  const cols = ['#ff5a7a', '#ffd166', '#2ec4b6', '#ffffff', '#8b5cf6', '#f97316'];
  const rows = 6, per = 26;
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < per; i++) {
      const cx = x - wid / 2 + (i + 0.5) * (wid / per);
      const cy = y - hgt + (r + 0.7) * (hgt / (rows + 1.6)) + Math.sin(time * 5 + i * 1.3 + r) * hgt * 0.012;
      ctx.fillStyle = cols[(i * 3 + r * 5) % cols.length];
      ctx.beginPath(); ctx.arc(cx, cy, wid / per * 0.3, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.fillStyle = '#ff5a4e';
  ctx.beginPath();
  ctx.moveTo(x - wid * 0.56, y - hgt);
  ctx.lineTo(x, y - hgt * 1.34);
  ctx.lineTo(x + wid * 0.56, y - hgt);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(x - wid * 0.2, y - hgt);
  ctx.lineTo(x, y - hgt * 1.34);
  ctx.lineTo(x + wid * 0.2, y - hgt);
  ctx.closePath(); ctx.fill();
}

const FLAG_COLS = ['#ff5a4e', '#ffd166', '#12b5a5', '#8b5cf6'];
function drawFlag(ctx, x, y, hgt, hue, time) {
  ctx.strokeStyle = '#e8e2d4';
  ctx.lineWidth = Math.max(1.5, hgt * 0.03);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - hgt); ctx.stroke();
  const wave = Math.sin(time * 6 + x * 0.05) * hgt * 0.05;
  ctx.fillStyle = FLAG_COLS[hue % 4];
  ctx.beginPath();
  ctx.moveTo(x, y - hgt);
  ctx.quadraticCurveTo(x + hgt * 0.3, y - hgt * 0.94 + wave, x + hgt * 0.58, y - hgt * 0.86 + wave);
  ctx.quadraticCurveTo(x + hgt * 0.3, y - hgt * 0.76 + wave, x, y - hgt * 0.72);
  ctx.closePath(); ctx.fill();
}

function drawSign(ctx, x, y, hgt, label) {
  ctx.fillStyle = '#5b3a1e';
  ctx.fillRect(x - hgt * 0.035, y - hgt * 0.72, hgt * 0.07, hgt * 0.72);
  const bw = hgt * 1.5, bh = hgt * 0.34;
  ctx.fillStyle = '#123a5c';
  roundRect(ctx, x - bw / 2, y - hgt, bw, bh, hgt * 0.06); ctx.fill();
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = Math.max(1.5, hgt * 0.025);
  roundRect(ctx, x - bw / 2, y - hgt, bw, bh, hgt * 0.06); ctx.stroke();
  if (hgt > 46) {
    let size = hgt * 0.19;
    ctx.font = `800 ${size}px "Trebuchet MS", system-ui, sans-serif`;
    const measured = ctx.measureText(label).width;
    if (measured > bw * 0.9) size *= (bw * 0.9) / measured;
    text(ctx, label, x, y - hgt + bh / 2 + 1, size, '#ffffff', 'center', 800);
  }
}

function drawLighthouse(ctx, x, y, hgt, time) {
  const wBot = hgt * 0.3, wTop = hgt * 0.19;
  for (let i = 0; i < 5; i++) {
    const t0 = i / 5, t1 = (i + 1) / 5;
    ctx.fillStyle = i % 2 ? '#ffffff' : '#ff5a4e';
    ctx.beginPath();
    ctx.moveTo(x - lerp(wBot, wTop, t0) / 2, y - hgt * 0.82 * t0);
    ctx.lineTo(x + lerp(wBot, wTop, t0) / 2, y - hgt * 0.82 * t0);
    ctx.lineTo(x + lerp(wBot, wTop, t1) / 2, y - hgt * 0.82 * t1);
    ctx.lineTo(x - lerp(wBot, wTop, t1) / 2, y - hgt * 0.82 * t1);
    ctx.closePath(); ctx.fill();
  }
  ctx.fillStyle = '#1f2a44';
  ctx.fillRect(x - wTop * 0.62, y - hgt * 0.9, wTop * 1.24, hgt * 0.09);
  ctx.beginPath();
  ctx.moveTo(x - wTop * 0.72, y - hgt * 0.9);
  ctx.lineTo(x, y - hgt * 1.04);
  ctx.lineTo(x + wTop * 0.72, y - hgt * 0.9);
  ctx.closePath(); ctx.fill();
  // Rotating beam sweeping the dusk.
  const beamAng = Math.sin(time * 0.7) * 0.55;
  ctx.save();
  ctx.translate(x, y - hgt * 0.855);
  ctx.rotate(beamAng);
  const beam = ctx.createLinearGradient(0, 0, hgt * 1.15, 0);
  beam.addColorStop(0, 'rgba(255,240,180,0.75)');
  beam.addColorStop(1, 'rgba(255,240,180,0)');
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(hgt * 1.15, -hgt * 0.13);
  ctx.lineTo(hgt * 1.15, hgt * 0.13);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#fff3b0';
  ctx.beginPath(); ctx.arc(x, y - hgt * 0.855, hgt * 0.045, 0, Math.PI * 2); ctx.fill();
}

function drawArch(ctx, g, spot) {
  const p1 = g.track.segments[4].p1.screen;
  const roadHalf = p1.w;
  const topY = spot.y - 1750 * spot.scale;
  const postW = Math.max(3, 130 * spot.scale);
  for (const s of [-1, 1]) {
    const px = spot.x + s * roadHalf * 1.14;
    ctx.fillStyle = '#123a5c';
    ctx.fillRect(px - postW / 2, topY, postW, spot.y - topY);
    ctx.fillStyle = '#ffd166';
    ctx.beginPath(); ctx.arc(px, topY - postW * 0.4, postW * 0.75, 0, Math.PI * 2); ctx.fill();
  }
  const bw = roadHalf * 2.42, bh = Math.max(16, 430 * spot.scale);
  const grad = ctx.createLinearGradient(spot.x - bw / 2, 0, spot.x + bw / 2, 0);
  grad.addColorStop(0, '#ff5a4e');
  grad.addColorStop(0.5, '#ff8a4c');
  grad.addColorStop(1, '#e6506b');
  ctx.fillStyle = grad;
  roundRect(ctx, spot.x - bw / 2, topY - bh * 0.35, bw, bh, bh * 0.22); ctx.fill();
  // Checkered trim under the banner.
  const cells = 18, cw = bw / cells;
  for (let i = 0; i < cells; i++) {
    ctx.fillStyle = i % 2 ? '#14141c' : '#ffffff';
    ctx.fillRect(spot.x - bw / 2 + i * cw, topY + bh * 0.65, cw, bh * 0.22);
  }
  if (bh > 20) text(ctx, 'CORAL COAST GP', spot.x, topY + bh * 0.16, bh * 0.52, '#ffffff', 'center', 900);
}

// ------------------------------------------------------- pickups / kart --
export function drawItemBox(ctx, x, y, size, time) {
  if (size < 5) return;
  const bob = Math.sin(time * 3.2) * size * 0.08;
  const squash = 0.82 + Math.abs(Math.sin(time * 2.4)) * 0.18;
  ctx.save();
  ctx.translate(x, y + bob);
  ctx.scale(squash, 1);
  const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, size * 0.95);
  glow.addColorStop(0, 'rgba(125,211,252,0.55)');
  glow.addColorStop(1, 'rgba(125,211,252,0)');
  ctx.fillStyle = glow;
  ctx.beginPath(); ctx.arc(0, 0, size * 0.95, 0, Math.PI * 2); ctx.fill();
  const grad = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
  grad.addColorStop(0, '#7dd3fc');
  grad.addColorStop(0.5, '#38bdf8');
  grad.addColorStop(1, '#818cf8');
  ctx.fillStyle = grad;
  roundRect(ctx, -size / 2, -size / 2, size, size, size * 0.18); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = Math.max(1.5, size * 0.05);
  roundRect(ctx, -size / 2, -size / 2, size, size, size * 0.18); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.beginPath();
  ctx.moveTo(-size / 2, 0); ctx.lineTo(size / 2, 0);
  ctx.moveTo(0, -size / 2); ctx.lineTo(0, size / 2);
  ctx.stroke();
  text(ctx, '?', 0, size * 0.03, size * 0.72, '#ffffff', 'center', 900);
  ctx.restore();
}

function drawCoin(ctx, x, y, size, time) {
  if (size < 4) return;
  const squash = Math.abs(Math.cos(time * 4 + x * 0.01)) * 0.75 + 0.25;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(squash, 1);
  ctx.fillStyle = '#fbbf24';
  ctx.beginPath(); ctx.arc(0, 0, size / 2, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#b45309';
  ctx.lineWidth = Math.max(1.5, size * 0.07);
  ctx.beginPath(); ctx.arc(0, 0, size / 2, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#fde68a';
  ctx.beginPath(); ctx.arc(0, 0, size * 0.32, 0, Math.PI * 2); ctx.fill();
  if (size > 26) text(ctx, 'C', 0, 1, size * 0.42, '#b45309', 'center', 900);
  ctx.restore();
}

export function drawBanana(ctx, x, y, size) {
  if (size < 5) return;
  ctx.save();
  ctx.translate(x, y - size * 0.16);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(0, size * 0.18, size * 0.42, size * 0.1, 0, 0, Math.PI * 2); ctx.fill();
  for (const a of [-0.85, -0.3, 0.3, 0.85]) {
    ctx.save();
    ctx.rotate(a);
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(size * 0.1, -size * 0.42, size * 0.3, -size * 0.52);
    ctx.quadraticCurveTo(size * 0.12, -size * 0.3, -size * 0.04, size * 0.04);
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#65a30d';
  ctx.fillRect(-size * 0.045, -size * 0.12, size * 0.09, size * 0.14);
  ctx.restore();
}

// The kart, drawn from behind: fat rear tyres, spoiler, driver, helmet,
// exhausts, number plate. Tilt, drift angle, spin and boost all read here.
export function drawKart(ctx, x, y, wdt, racer, time, isPlayer) {
  const hgt = wdt * 0.82;
  const bob = Math.sin(time * 22 + racer.wobble * 4) * hgt * 0.008 * clamp(racer.speed / MAX_SPEED, 0, 1.4);
  ctx.save();
  ctx.translate(x, y);
  // Ground shadow first, unrotated.
  ctx.fillStyle = 'rgba(30,16,40,0.38)';
  ctx.beginPath();
  ctx.ellipse(0, -hgt * 0.015, wdt * 0.54, hgt * 0.085, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.translate(0, bob);
  if (racer.spinTimer > 0) ctx.rotate(Math.sin(racer.spinTimer * 11) * 0.55);
  else ctx.rotate(racer.tilt * 0.8 + racer.drift * 0.075);
  const u = wdt / 100; // design units

  // Boost flames licking from both exhausts.
  if (racer.boostTimer > 0) {
    for (const s of [-1, 1]) {
      const fl = (26 + Math.sin(time * 46 + s) * 7) * u;
      const grad = ctx.createLinearGradient(s * 17 * u, -12 * u, s * 17 * u, -12 * u + fl);
      grad.addColorStop(0, '#a5f3fc');
      grad.addColorStop(0.35, '#38bdf8');
      grad.addColorStop(0.7, '#ff8a2a');
      grad.addColorStop(1, 'rgba(255,80,40,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(s * 17 * u - 6.5 * u, -13 * u);
      ctx.lineTo(s * 17 * u + 6.5 * u, -13 * u);
      ctx.lineTo(s * 17 * u, -13 * u + fl);
      ctx.closePath(); ctx.fill();
    }
  }

  // Rear tyres with hubs and tread.
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#17171f';
    roundRect(ctx, s * 38 * u - 13 * u, -34 * u, 26 * u, 34 * u, 8 * u); ctx.fill();
    ctx.fillStyle = '#26262f';
    roundRect(ctx, s * 38 * u - 13 * u, -34 * u, 26 * u, 12 * u, 8 * u); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = Math.max(1, 1.6 * u);
    for (let i = 0; i < 3; i++) {
      const ty = -28 * u + ((i * 11 + (time * racer.speed * 0.004) % 11) * u);
      ctx.beginPath();
      ctx.moveTo(s * 38 * u - 11 * u, ty);
      ctx.lineTo(s * 38 * u + 11 * u, ty);
      ctx.stroke();
    }
    ctx.fillStyle = '#d7dde8';
    ctx.beginPath(); ctx.arc(s * 38 * u, -15 * u, 6.4 * u, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = racer.body;
    ctx.beginPath(); ctx.arc(s * 38 * u, -15 * u, 3.2 * u, 0, Math.PI * 2); ctx.fill();
  }
  // Front tyres peeking out ahead of the side pods.
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#1c1c24';
    roundRect(ctx, s * 33 * u - 8 * u + racer.steer * 2 * u, -40 * u, 16 * u, 22 * u, 6 * u); ctx.fill();
  }

  // Chassis and side pods.
  ctx.fillStyle = racer.dark;
  roundRect(ctx, -40 * u, -40 * u, 80 * u, 30 * u, 10 * u); ctx.fill();
  const bodyGrad = ctx.createLinearGradient(0, -52 * u, 0, -10 * u);
  bodyGrad.addColorStop(0, racer.body);
  bodyGrad.addColorStop(1, racer.dark);
  ctx.fillStyle = bodyGrad;
  roundRect(ctx, -36 * u, -48 * u, 72 * u, 34 * u, 11 * u); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  roundRect(ctx, -36 * u, -48 * u, 72 * u, 9 * u, 6 * u); ctx.fill();
  for (const s of [-1, 1]) {
    ctx.fillStyle = racer.body;
    roundRect(ctx, s * 34 * u - 9 * u, -44 * u, 18 * u, 20 * u, 7 * u); ctx.fill();
  }
  // Racing stripe down the engine cover.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(-4.5 * u, -48 * u, 9 * u, 30 * u);

  // Exhaust pipes.
  for (const s of [-1, 1]) {
    ctx.fillStyle = '#9aa5b5';
    ctx.beginPath(); ctx.arc(s * 17 * u, -13 * u, 5.4 * u, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2b2f3a';
    ctx.beginPath(); ctx.arc(s * 17 * u, -13 * u, 3.4 * u, 0, Math.PI * 2); ctx.fill();
  }
  // Number plate.
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, -11 * u, -34 * u, 22 * u, 17 * u, 4 * u); ctx.fill();
  if (wdt > 34) text(ctx, String(racer.index + 1), 0, -25 * u, 14 * u, '#1c1c2e', 'center', 900);

  // Rear spoiler on struts (drawn before the driver so the helmet sits
  // proudly in front of the wing).
  ctx.fillStyle = '#23232e';
  ctx.fillRect(-26 * u, -66 * u, 4.5 * u, 18 * u);
  ctx.fillRect(21.5 * u, -66 * u, 4.5 * u, 18 * u);
  const wingGrad = ctx.createLinearGradient(-46 * u, 0, 46 * u, 0);
  wingGrad.addColorStop(0, racer.dark);
  wingGrad.addColorStop(0.5, racer.body);
  wingGrad.addColorStop(1, racer.dark);
  ctx.fillStyle = wingGrad;
  roundRect(ctx, -47 * u, -74 * u, 94 * u, 11 * u, 5 * u); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  roundRect(ctx, -47 * u, -74 * u, 94 * u, 4 * u, 3 * u); ctx.fill();
  for (const s of [-1, 1]) {
    ctx.fillStyle = racer.dark;
    roundRect(ctx, s * 47 * u - 3 * u, -78 * u, 6 * u, 18 * u, 3 * u); ctx.fill();
  }

  // Seat, driver torso, arms to the wheel.
  ctx.fillStyle = '#23232e';
  roundRect(ctx, -17 * u, -62 * u, 34 * u, 26 * u, 8 * u); ctx.fill();
  ctx.fillStyle = racer.suit;
  roundRect(ctx, -14 * u, -64 * u, 28 * u, 26 * u, 9 * u); ctx.fill();
  ctx.strokeStyle = racer.suit;
  ctx.lineWidth = 7.5 * u;
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 12 * u, -58 * u);
    ctx.quadraticCurveTo(s * 22 * u, -52 * u, s * 17 * u, -44 * u);
    ctx.stroke();
    ctx.fillStyle = '#f2c094';
    ctx.beginPath(); ctx.arc(s * 17 * u, -44 * u, 4.2 * u, 0, Math.PI * 2); ctx.fill();
  }
  // Steering wheel arc in front of the driver.
  ctx.strokeStyle = '#17171f';
  ctx.lineWidth = 3.4 * u;
  ctx.beginPath();
  ctx.arc(racer.steer * 3 * u, -46 * u, 15 * u, Math.PI * 1.08, Math.PI * 1.92);
  ctx.stroke();

  // Helmet with stripe and shine.
  const helmY = -74 * u + Math.sin(time * 9 + racer.wobble) * 0.8 * u;
  ctx.fillStyle = racer.helmet;
  ctx.beginPath(); ctx.arc(racer.steer * 2.4 * u, helmY, 15.5 * u, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.arc(racer.steer * 2.4 * u, helmY, 15.5 * u, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = racer.body;
  ctx.fillRect(racer.steer * 2.4 * u - 4.6 * u, helmY - 16 * u, 9.2 * u, 32 * u);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath();
  ctx.ellipse(racer.steer * 2.4 * u - 6 * u, helmY - 7 * u, 5 * u, 3 * u, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(20,16,40,0.35)';
  ctx.lineWidth = Math.max(1, 1.4 * u);
  ctx.beginPath(); ctx.arc(racer.steer * 2.4 * u, helmY, 15.5 * u, 0, Math.PI * 2); ctx.stroke();

  // Shield bubble.
  if (racer.shieldTimer > 0) {
    const pulse = 1 + Math.sin(time * 6) * 0.03;
    ctx.strokeStyle = 'rgba(125,211,252,0.85)';
    ctx.lineWidth = Math.max(1.5, 2.6 * u);
    ctx.fillStyle = 'rgba(56,189,248,0.14)';
    ctx.beginPath();
    ctx.ellipse(0, -42 * u, 56 * u * pulse, 50 * u * pulse, 0, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
  ctx.restore();

  // Rival name tag so the pack reads as eight racers, not traffic.
  if (!isPlayer && wdt > 52) {
    const label = `${racer.position} ${racer.name}`;
    ctx.font = `800 ${Math.max(11, wdt * 0.13)}px "Trebuchet MS", system-ui, sans-serif`;
    const tw = ctx.measureText(label).width + 14;
    panel(ctx, x - tw / 2, y - hgt - 26, tw, 20, 10, 0.45);
    text(ctx, label, x, y - hgt - 15, Math.max(11, wdt * 0.13), '#ffffff', 'center', 800);
  }
}

// ------------------------------------------------------------ particles --
export function drawParticles(ctx, particles) {
  for (const p of particles) {
    const t = p.life / p.maxLife;
    ctx.globalAlpha = clamp(t, 0, 1) * (p.alpha ?? 1);
    if (p.type === 'confetti') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.colour;
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
    } else if (p.type === 'spark') {
      ctx.strokeStyle = p.colour;
      ctx.lineWidth = Math.max(1, p.size * 0.3);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.03, p.y - p.vy * 0.03);
      ctx.stroke();
    } else {
      ctx.fillStyle = p.colour;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * (1.6 - t * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

// Speed lines at the frame edges when the boost is lit.
export function drawSpeedLines(ctx, g, strength) {
  if (strength <= 0.02) return;
  const { w, h, time } = g;
  ctx.strokeStyle = `rgba(255,255,255,${0.35 * strength})`;
  ctx.lineWidth = 2.5;
  for (let i = 0; i < 22; i++) {
    const side = i % 2 ? 1 : -1;
    const y = ((i * 137 + time * 900) % h + h) % h;
    const len = (50 + (i % 5) * 26) * strength;
    const x = side < 0 ? 0 : w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - side * len, y + len * 0.12);
    ctx.stroke();
  }
}

// ------------------------------------------------------------------ HUD --
function drawItemIcon(ctx, item, x, y, size, time) {
  ctx.save();
  ctx.translate(x, y);
  if (item === 'turbo') {
    const grad = ctx.createLinearGradient(0, size * 0.5, 0, -size * 0.55);
    grad.addColorStop(0, '#ff5a2a');
    grad.addColorStop(0.6, '#ff9a2a');
    grad.addColorStop(1, '#ffd166');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.55);
    ctx.quadraticCurveTo(size * 0.42, -size * 0.05, size * 0.3, size * 0.34);
    ctx.quadraticCurveTo(size * 0.16, size * 0.55, 0, size * 0.55);
    ctx.quadraticCurveTo(-size * 0.16, size * 0.55, -size * 0.3, size * 0.34);
    ctx.quadraticCurveTo(-size * 0.42, -size * 0.05, 0, -size * 0.55);
    ctx.fill();
    ctx.fillStyle = '#fff3c4';
    ctx.beginPath();
    ctx.ellipse(0, size * 0.26, size * 0.14, size * 0.22, 0, 0, Math.PI * 2);
    ctx.fill();
  } else if (item === 'shield') {
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = size * 0.09;
    ctx.fillStyle = 'rgba(56,189,248,0.3)';
    ctx.beginPath(); ctx.arc(0, 0, size * 0.42, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.moveTo(0, -size * 0.3);
    ctx.lineTo(size * 0.24, -size * 0.18);
    ctx.lineTo(size * 0.2, size * 0.14);
    ctx.quadraticCurveTo(0, size * 0.34, -size * 0.2, size * 0.14);
    ctx.lineTo(-size * 0.24, -size * 0.18);
    ctx.closePath(); ctx.fill();
  } else if (item === 'banana') {
    drawBanana(ctx, 0, size * 0.42, size * 0.95);
  } else if (item === 'magnet') {
    ctx.strokeStyle = '#e879f9';
    ctx.lineWidth = size * 0.24;
    ctx.lineCap = 'butt';
    ctx.beginPath();
    ctx.arc(0, -size * 0.02, size * 0.3, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-size * 0.3, -size * 0.02); ctx.lineTo(-size * 0.3, size * 0.4);
    ctx.moveTo(size * 0.3, -size * 0.02); ctx.lineTo(size * 0.3, size * 0.4);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-size * 0.42, size * 0.28, size * 0.24, size * 0.16);
    ctx.fillRect(size * 0.18, size * 0.28, size * 0.24, size * 0.16);
  }
  ctx.restore();
  void time;
}

function drawMinimap(ctx, g, x, y, wdt, hgt) {
  panel(ctx, x, y, wdt, hgt, 14, 0.46);
  const pad = 13;
  const pts = g.track.minimap;
  // Points arrive aspect-preserved and centred in the unit box (see
  // buildMinimap); one uniform scale here keeps them that way in any
  // panel shape, and kart dots share the transform so they sit exactly
  // on the outline.
  const scale = Math.min(wdt - pad * 2, hgt - pad * 2);
  const ox = x + (wdt - scale) / 2, oy = y + (hgt - scale) / 2;
  const toPx = (p) => [ox + p.x * scale, oy + p.y * scale];
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const outline = () => {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [px, py] = toPx(p);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.closePath();
  };
  // Dark casing under a pale road ribbon so the circuit reads against
  // the translucent panel and the bright scenery behind it.
  outline();
  ctx.strokeStyle = 'rgba(24,14,44,0.85)';
  ctx.lineWidth = 8;
  ctx.stroke();
  outline();
  ctx.strokeStyle = 'rgba(255,246,232,0.95)';
  ctx.lineWidth = 4.6;
  ctx.stroke();
  outline();
  ctx.strokeStyle = 'rgba(255,90,78,0.95)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  // Start/finish tick across the line at frac 0.
  {
    const [sx, sy] = toPx(pts[0]);
    const [nx, ny] = toPx(pts[1]);
    const dx = nx - sx, dy = ny - sy, len = Math.hypot(dx, dy) || 1;
    const ux = -dy / len, uy = dx / len;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.moveTo(sx - ux * 6, sy - uy * 6);
    ctx.lineTo(sx + ux * 6, sy + uy * 6);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(24,14,44,0.9)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(sx - ux * 6, sy - uy * 6);
    ctx.lineTo(sx, sy);
    ctx.stroke();
  }
  for (const racer of g.racers) {
    const frac = (((racer.dist / g.track.trackLength) % 1) + 1) % 1;
    const p = minimapPoint(pts, frac);
    const [px, py] = toPx(p);
    ctx.fillStyle = racer.body;
    ctx.strokeStyle = racer.isPlayer ? '#ffffff' : 'rgba(20,16,40,0.7)';
    ctx.lineWidth = racer.isPlayer ? 2.5 : 1.2;
    ctx.beginPath();
    ctx.arc(px, py, racer.isPlayer ? 6 : 4.2, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();
  }
}

function drawTower(ctx, g, x, y) {
  const rows = [...g.racers].sort((a, b) => a.position - b.position);
  panel(ctx, x, y, 138, rows.length * 21 + 10, 12, 0.44);
  rows.forEach((r, i) => {
    const ry = y + 16 + i * 21;
    ctx.fillStyle = r.body;
    roundRect(ctx, x + 8, ry - 7, 14, 14, 4); ctx.fill();
    text(ctx, `${r.position}`, x + 30, ry, 13, r.isPlayer ? '#ffd166' : '#ffffff', 'left', 900);
    text(ctx, r.name, x + 48, ry, 13, r.isPlayer ? '#ffd166' : 'rgba(255,255,255,0.92)', 'left', 800);
    if (r.finished) text(ctx, 'FIN', x + 130, ry, 10, '#7dd3fc', 'right', 900);
  });
}

export function drawHUD(ctx, g) {
  const { w, h, player } = g;
  // Lap + times, top left.
  panel(ctx, 18, 16, 212, 86, 16, 0.5);
  text(ctx, `LAP ${Math.min(player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`, 34, 44, 34, '#ffffff', 'left', 900);
  text(ctx, `TIME ${formatTime(player.finished ? player.finishTime : g.raceTime, true)}`, 34, 74, 16, '#ffe3a3', 'left', 800);
  text(ctx, `BEST ${formatTime(player.bestLap)}`, 132, 74, 16, '#a5f3fc', 'left', 800);
  drawMinimap(ctx, g, 18, 112, 158, 160);

  // Position, top right, with the live tower under it.
  panel(ctx, w - 196, 16, 178, 86, 16, 0.5);
  text(ctx, 'POS', w - 180, 40, 17, '#ffe3a3', 'left', 900);
  text(ctx, `${player.position}`, w - 96, 58, 56, '#ffd166', 'center', 900);
  text(ctx, `/8`, w - 44, 66, 26, '#ffffff', 'left', 900);
  if (g.state !== 'finished') drawTower(ctx, g, w - 156, 112);

  // Item slot + drift meter, bottom left.
  const slot = 86;
  panel(ctx, 18, h - slot - 44, slot, slot, 18, 0.55);
  if (player.item) {
    const meta = ITEMS[player.item];
    ctx.strokeStyle = meta.colour;
    ctx.lineWidth = 3;
    roundRect(ctx, 18, h - slot - 44, slot, slot, 18); ctx.stroke();
    drawItemIcon(ctx, player.item, 18 + slot / 2, h - 44 - slot / 2, 58, g.time);
    text(ctx, `${meta.label} [E]`, 18 + slot / 2, h - 30, 14, '#ffffff', 'center', 900);
  } else {
    text(ctx, '?', 18 + slot / 2, h - 44 - slot / 2, 44, 'rgba(255,255,255,0.4)', 'center', 900);
    text(ctx, 'ITEM', 18 + slot / 2, h - 30, 14, 'rgba(255,255,255,0.65)', 'center', 900);
  }
  // Drift charge bar.
  const barW = 168;
  panel(ctx, 116, h - 76, barW + 16, 46, 12, 0.44);
  text(ctx, player.drift ? 'DRIFT!' : 'DRIFT', 128, h - 62, 13, player.drift ? '#ffd166' : 'rgba(255,255,255,0.8)', 'left', 900);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  roundRect(ctx, 128, h - 50, barW, 12, 6); ctx.fill();
  const charge = clamp(player.driftCharge, 0, 1);
  if (charge > 0.01) {
    const grad = ctx.createLinearGradient(128, 0, 128 + barW, 0);
    grad.addColorStop(0, '#38bdf8');
    grad.addColorStop(0.6, '#ff9a2a');
    grad.addColorStop(1, '#ff5a2a');
    ctx.fillStyle = grad;
    roundRect(ctx, 128, h - 50, barW * charge, 12, 6); ctx.fill();
  }
  if (player.coins > 0) text(ctx, `COINS ${player.coins}`, 128, h - 96, 15, '#fde68a', 'left', 900);

  // Speedometer, bottom right.
  const cx = w - 104, cy = h - 30, r = 74;
  panel(ctx, cx - r - 14, cy - r - 16, (r + 14) * 2, r + 46, 18, 0.46);
  const frac = clamp(player.speed / (MAX_SPEED * 1.45), 0, 1);
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 13;
  ctx.beginPath(); ctx.arc(cx, cy, r - 12, Math.PI * 0.95, Math.PI * 2.05); ctx.stroke();
  const arcGrad = ctx.createLinearGradient(cx - r, cy, cx + r, cy);
  arcGrad.addColorStop(0, '#2ec4b6');
  arcGrad.addColorStop(0.6, '#ffd166');
  arcGrad.addColorStop(1, '#ff5a4e');
  ctx.strokeStyle = arcGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 12, Math.PI * 0.95, Math.PI * (0.95 + 1.1 * frac));
  ctx.stroke();
  text(ctx, String(kmh(player.speed)), cx, cy - 26, 44, '#ffffff', 'center', 900);
  text(ctx, 'km/h', cx, cy + 2, 15, '#ffe3a3', 'center', 800);
  if (player.boostTimer > 0) text(ctx, 'BOOST!', cx, cy - r - 2, 19, '#7dd3fc', 'center', 900);

  // Centre message toast (lap calls, item pickups, warnings).
  if (g.message && g.messageTimer > 0 && g.state !== 'finished') {
    const alpha = clamp(g.messageTimer / 0.4, 0, 1);
    ctx.globalAlpha = alpha;
    ctx.font = '900 34px "Trebuchet MS", system-ui, sans-serif';
    const tw = ctx.measureText(g.message).width + 48;
    panel(ctx, w / 2 - tw / 2, 26, tw, 56, 28, 0.55);
    text(ctx, g.message, w / 2, 55, 34, g.messageColour || '#ffd166', 'center', 900);
    ctx.globalAlpha = 1;
  }
  if (g.audio.muted) text(ctx, 'MUTED [M]', w / 2, h - 22, 14, 'rgba(255,255,255,0.75)', 'center', 800);
}

// -------------------------------------------------------------- overlays --
export function drawCountdown(ctx, g) {
  const { w, h } = g;
  const t = g.countdown; // 3.6 -> 0, GO flashes after
  let label = '';
  let colour = '#ffffff';
  if (t > 2.6) label = '3';
  else if (t > 1.6) label = '2';
  else if (t > 0.6) label = '1';
  else if (t > -0.7) { label = 'GO!'; colour = '#4ade80'; }
  if (!label) return;
  const phase = label === 'GO!' ? 1 : 1 - ((t - 0.6) % 1);
  const scale = 1 + Math.max(0, 0.35 - phase * 0.35);
  ctx.save();
  ctx.translate(w / 2, h * 0.34);
  ctx.scale(scale, scale);
  ctx.font = '900 118px "Trebuchet MS", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(24,10,48,0.85)';
  ctx.strokeText(label, 0, 0);
  ctx.fillStyle = colour;
  ctx.fillText(label, 0, 0);
  ctx.restore();
  if (t > 0.6) {
    panel(ctx, w / 2 - 290, 24, 580, 42, 21, 0.55);
    text(ctx, 'HOLD GAS FOR A LAUNCH BOOST ON GO', w / 2, 46, 19, '#ffe3a3', 'center', 800);
  }
}

export function drawTitle(ctx, g) {
  const { w, h, time } = g;
  const grad = ctx.createLinearGradient(0, h * 0.05, 0, h * 0.24);
  grad.addColorStop(0, '#fff3c4');
  grad.addColorStop(0.55, '#ffb35c');
  grad.addColorStop(1, '#ff5a7a');
  ctx.font = '900 84px "Trebuchet MS", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 13;
  ctx.strokeStyle = 'rgba(30,12,58,0.9)';
  ctx.strokeText('CORAL COAST', w / 2, h * 0.1);
  ctx.fillStyle = grad;
  ctx.fillText('CORAL COAST', w / 2, h * 0.1);
  ctx.font = '900 52px "Trebuchet MS", system-ui, sans-serif';
  ctx.lineWidth = 10;
  ctx.strokeText('KART GP', w / 2, h * 0.185);
  ctx.fillStyle = '#7dd3fc';
  ctx.fillText('KART GP', w / 2, h * 0.185);
  text(ctx, '8 karts · 3 laps · items, drifts and a pier shortcut at sunset', w / 2, h * 0.245, 20, '#ffffff', 'center', 700);

  // Start button (click target stored for the input handler).
  const bw = 300, bh = 66, bx = w / 2 - bw / 2, by = h * 0.72;
  const pulse = 1 + Math.sin(time * 4) * 0.02;
  ctx.save();
  ctx.translate(w / 2, by + bh / 2);
  ctx.scale(pulse, pulse);
  const btnGrad = ctx.createLinearGradient(0, -bh / 2, 0, bh / 2);
  btnGrad.addColorStop(0, '#4ade80');
  btnGrad.addColorStop(1, '#16a34a');
  ctx.fillStyle = btnGrad;
  roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 33); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 3;
  roundRect(ctx, -bw / 2, -bh / 2, bw, bh, 33); ctx.stroke();
  text(ctx, 'START RACE', 0, 2, 32, '#ffffff', 'center', 900);
  ctx.restore();
  g.startButton = { x: bx, y: by, w: bw, h: bh };

  panel(ctx, w / 2 - 430, h * 0.845, 860, 86, 16, 0.52);
  text(ctx, 'Drive: Arrows / WASD or mouse   Drift: Shift / Space (release for boost)', w / 2, h * 0.845 + 26, 19, '#ffffff', 'center', 700);
  text(ctx, 'Item: E or click   Pause: P   Restart: R   Mute: M', w / 2, h * 0.845 + 58, 19, '#ffe3a3', 'center', 700);
}

export function drawPause(ctx, g) {
  const { w, h } = g;
  ctx.fillStyle = 'rgba(14,8,36,0.55)';
  ctx.fillRect(0, 0, w, h);
  text(ctx, 'PAUSED', w / 2, h * 0.4, 64, '#ffffff', 'center', 900);
  text(ctx, 'P / Esc resume · R restart · M mute', w / 2, h * 0.4 + 58, 21, '#ffe3a3', 'center', 700);
}

export function drawFinish(ctx, g) {
  const { w, h, player } = g;
  const won = player.position === 1;
  // Banner across the top, scene and confetti stay visible beneath.
  const bw = Math.min(640, w * 0.56);
  panel(ctx, w / 2 - bw / 2, 22, bw, 104, 24, 0.6);
  text(ctx, won ? 'FINISH — YOU WIN!' : 'FINISH!', w / 2, 62, 52, won ? '#ffd166' : '#ffffff', 'center', 900);
  text(ctx, `Position ${player.position} of 8 · Time ${formatTime(player.finishTime)} · Best lap ${formatTime(player.bestLap)}`,
    w / 2, 104, 20, '#ffe3a3', 'center', 800);

  // Results table, right side.
  const rows = [...g.racers].sort((a, b) => a.position - b.position);
  const tw = 320, th = rows.length * 34 + 76;
  const tx = w - tw - 26, ty = h * 0.3;
  panel(ctx, tx, ty, tw, th, 18, 0.62);
  text(ctx, 'RESULTS', tx + tw / 2, ty + 30, 24, '#ffd166', 'center', 900);
  rows.forEach((r, i) => {
    const ry = ty + 66 + i * 34;
    if (r.isPlayer) {
      ctx.fillStyle = 'rgba(255,209,102,0.22)';
      roundRect(ctx, tx + 10, ry - 15, tw - 20, 30, 9); ctx.fill();
    }
    ctx.fillStyle = r.body;
    roundRect(ctx, tx + 20, ry - 10, 20, 20, 6); ctx.fill();
    text(ctx, `${r.position}.`, tx + 52, ry, 19, '#ffffff', 'left', 900);
    text(ctx, r.name, tx + 86, ry, 19, r.isPlayer ? '#ffd166' : '#ffffff', 'left', 800);
    const when = r.finished ? formatTime(r.finishTime) : `+${Math.max(0.1, (g.track.trackLength * TOTAL_LAPS - r.dist) / Math.max(2000, r.speed)).toFixed(1)}s`;
    text(ctx, when, tx + tw - 20, ry, 18, '#a5f3fc', 'right', 800);
  });

  // Race-again button.
  const bw2 = 280, bh2 = 60, bx = w / 2 - bw2 - 190, by = h - 96;
  const btnGrad = ctx.createLinearGradient(0, by, 0, by + bh2);
  btnGrad.addColorStop(0, '#ff9a2a');
  btnGrad.addColorStop(1, '#ff5a2a');
  ctx.fillStyle = btnGrad;
  roundRect(ctx, bx, by, bw2, bh2, 30); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 3;
  roundRect(ctx, bx, by, bw2, bh2, 30); ctx.stroke();
  text(ctx, 'RACE AGAIN [R]', bx + bw2 / 2, by + bh2 / 2 + 1, 26, '#ffffff', 'center', 900);
  g.startButton = { x: bx, y: by, w: bw2, h: bh2 };
}
