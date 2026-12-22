// track.js — the Coral Coast circuit: segment road, scenery, item rows,
// boost pads, coin arcs, the pier shortcut and the minimap outline.

export const SEG_LEN = 200;          // world units per road segment
export const RUMBLE = 3;             // segments per rumble-strip colour swap
export const ROAD_W = 2100;          // half the road width, world units
export const CAM_H = 1180;           // camera height above the road
export const CAM_DEPTH = 0.84;       // 1 / tan(fieldOfView / 2), fov ~100 deg
export const PLAYER_Z = CAM_H * CAM_DEPTH;
export const DRAW_DIST = 175;        // segments drawn ahead of the camera
export const MAX_SPEED = SEG_LEN * 62;
export const TOTAL_LAPS = 3;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeIn = (a, b, t) => a + (b - a) * t * t;
export const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);
export const overlap = (x1, w1, x2, w2, pct = 1) => {
  const half = (w1 + w2) / 2 * pct;
  return Math.abs(x1 - x2) < half;
};

// One road segment: two projected ends, a curve, a theme and everything
// standing on it (sprites, item boxes, coins, boost pads, bananas).
function makeSegment(index, curve, y1, y2, theme) {
  return {
    index,
    curve,
    theme,
    p1: { world: { x: 0, y: y1, z: index * SEG_LEN }, camera: {}, screen: {} },
    p2: { world: { x: 0, y: y2, z: (index + 1) * SEG_LEN }, camera: {}, screen: {} },
    sprites: [],
    boxes: [],
    coins: [],
    pad: 0,            // 0 = no boost pad, otherwise the pad lane offset
    shortcut: false,   // pier boardwalk: fast even off the asphalt
    startLine: false,
    fog: 0,
    clip: 0,
    looped: false,
  };
}

// Builds the whole circuit. Sections are named so the minimap, the signs and
// the race commentary can all talk about the same corners.
export function buildTrack(seed = 7) {
  const rng = mulberry32(seed);
  const segments = [];
  const sections = [];
  let theme = 'beach';

  const lastY = () => (segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y);

  function addSegment(curve, y) {
    const n = segments.length;
    segments.push(makeSegment(n, curve, lastY(), y, theme));
  }

  function addRoad(enter, hold, leave, curve, dy) {
    const startY = lastY();
    const endY = startY + dy * SEG_LEN;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) addSegment(easeIn(0, curve, n / enter), easeInOut(startY, endY, n / total));
    for (let n = 0; n < hold; n++) addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    for (let n = 0; n < leave; n++) addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
  }

  const straight = (n) => addRoad(n, n, n, 0, 0);
  const curveRoad = (n, curve, dy = 0) => addRoad(n, n, n, curve, dy);
  const hill = (n, dy) => addRoad(n, n, n, 0, dy);

  function section(name, build) {
    const from = segments.length;
    build();
    sections.push({ name, from, to: segments.length - 1 });
  }

  // --- The lap, corner by corner -------------------------------------------
  section('Start Straight', () => { theme = 'beach'; straight(16); });
  section('Coral Curve', () => curveRoad(14, 2.2, 6));
  section('Palm Esses', () => { curveRoad(11, -3.0, 4); curveRoad(11, 3.4, -3); });
  section('Lighthouse Hill', () => { theme = 'hill'; hill(14, 26); curveRoad(12, -2.4, 8); });
  section('Item Row Bend', () => { theme = 'beach'; curveRoad(13, 3.8, -14); straight(8); });
  section('Sunset Straight', () => { straight(15); hill(10, -8); });
  section('Harbour Hairpin', () => { theme = 'harbour'; curveRoad(12, -5.2, 2); curveRoad(10, -4.2, 0); });
  section('Pier Shortcut', () => { theme = 'pier'; curveRoad(13, 2.6, 5); straight(9); });
  section('Balloon Climb', () => { theme = 'hill'; hill(13, 20); curveRoad(12, 3.0, 4); });
  section('Banana Bend', () => { theme = 'beach'; curveRoad(12, -3.6, -16); curveRoad(10, 2.8, -6); });
  section('Grandstand Run', () => { straight(14); curveRoad(10, 1.8, -4); });
  section('Final Sweep', () => { curveRoad(13, -2.6, 0); straight(12); });

  // Flatten the seam so the lap loops without a step.
  const seamY = segments[segments.length - 1].p2.world.y;
  for (let i = 0; i < segments.length; i++) {
    const t = i / segments.length;
    segments[i].p1.world.y -= seamY * t;
    segments[i].p2.world.y -= seamY * (i + 1) / segments.length;
  }

  const trackLength = segments.length * SEG_LEN;
  segments[2].startLine = true;
  segments[3].startLine = true;

  decorate(segments, sections, rng);
  placePickups(segments);
  markShortcut(segments, sections);

  return { segments, sections, trackLength, minimap: buildMinimap(segments) };
}

// Palms, umbrellas, rocks, huts, signs, the grandstand and the lighthouse.
function decorate(segments, sections, rng) {
  const n = segments.length;
  for (let i = 0; i < n; i++) {
    const seg = segments[i];
    const r = rng();
    if (i % 2 === 0 && r < 0.62) {
      seg.sprites.push({ type: 'palm', offset: -(1.8 + rng() * 2.4), scale: 0.8 + rng() * 0.65, flip: rng() < 0.5 });
    }
    if (i % 3 === 0 && rng() < 0.58) {
      seg.sprites.push({ type: 'palm', offset: 1.8 + rng() * 2.6, scale: 0.75 + rng() * 0.75, flip: rng() < 0.5 });
    }
    if (i % 17 === 5) seg.sprites.push({ type: 'umbrella', offset: rng() < 0.5 ? -2.3 : 2.4, scale: 1, hue: Math.floor(rng() * 4) });
    if (i % 23 === 9) seg.sprites.push({ type: 'rock', offset: rng() < 0.5 ? -1.9 : 2.0, scale: 0.8 + rng() * 0.7 });
    if (i % 29 === 13) seg.sprites.push({ type: 'hut', offset: rng() < 0.5 ? -2.9 : 3.0, scale: 1, hue: Math.floor(rng() * 3) });
    if (i % 11 === 4) seg.sprites.push({ type: 'lamp', offset: -1.48, scale: 0.88 });
    if (i % 11 === 9) seg.sprites.push({ type: 'lamp', offset: 1.48, scale: 0.88 });
    if (seg.theme === 'harbour' && i % 7 === 2) {
      seg.sprites.push({ type: 'crate', offset: rng() < 0.5 ? -1.8 : 1.85, scale: 0.9 + rng() * 0.4 });
    }
  }
  // Start gantry, grandstands and flags around the grid.
  segments[4].sprites.push({ type: 'arch', offset: 0, scale: 1 });
  for (const i of [0, 6, 12, 18]) {
    if (segments[i]) segments[i].sprites.push({ type: 'grandstand', offset: -3.6, scale: 1.1 });
    if (segments[i + 3]) segments[i + 3].sprites.push({ type: 'grandstand', offset: 3.7, scale: 1.0 });
  }
  for (let i = 0; i < 22; i += 2) {
    segments[i].sprites.push({ type: 'flag', offset: -1.35, scale: 1, hue: i % 4 });
    segments[i + 1].sprites.push({ type: 'flag', offset: 1.35, scale: 1, hue: (i + 2) % 4 });
  }
  // The lighthouse watches over its hill; signs name every corner.
  const hill = sections.find((s) => s.name === 'Lighthouse Hill');
  if (hill) {
    segments[hill.from + 16].sprites.push({ type: 'lighthouse', offset: 3.4, scale: 1.5 });
    segments[hill.from + 30].sprites.push({ type: 'lighthouse', offset: -3.8, scale: 1.1 });
  }
  for (const s of sections) {
    if (s.from > 4) segments[s.from].sprites.push({ type: 'sign', offset: -1.7, scale: 1, text: s.name.toUpperCase() });
  }
  const pier = sections.find((s) => s.name === 'Pier Shortcut');
  if (pier) segments[pier.from - 2].sprites.push({ type: 'sign', offset: 1.75, scale: 1.15, text: 'SHORTCUT ->' });
}

// Item-box rows, coin arcs and boost pads, spread around the lap so a kart
// that is behind always has a comeback within reach.
function placePickups(segments) {
  const n = segments.length;
  const at = (frac) => segments[Math.floor(frac * n) % n];

  for (const frac of [0.07, 0.27, 0.47, 0.66, 0.85]) {
    const seg = at(frac);
    for (const offset of [-0.68, -0.23, 0.23, 0.68]) {
      seg.boxes.push({ offset, active: true, respawn: 0, spin: offset * 5 });
    }
  }
  // Coin arcs reward the racing line through the fast corners.
  for (const [frac, lean] of [[0.16, -0.5], [0.38, 0.45], [0.58, -0.4], [0.78, 0.5], [0.93, -0.3]]) {
    for (let k = 0; k < 6; k++) {
      const seg = segments[(Math.floor(frac * n) + k * 2) % n];
      seg.coins.push({ offset: lean + Math.sin(k / 5 * Math.PI) * 0.35 * Math.sign(lean), active: true, respawn: 0 });
    }
  }
  // Boost pads on the straights: two lanes, pick one and commit.
  for (const frac of [0.03, 0.33, 0.52, 0.72, 0.97]) {
    at(frac).pad = -0.45;
    segments[(Math.floor(frac * n) + 1) % n].pad = 0.45;
  }
}

function markShortcut(segments, sections) {
  const pier = sections.find((s) => s.name === 'Pier Shortcut');
  if (!pier) return;
  for (let i = pier.from; i <= pier.to; i++) segments[i].shortcut = true;
}

// Integrate the curve into a closed outline for the minimap. The signed
// curves of a circuit nearly cancel out (left and right corners balance),
// so heading also gets a constant base turn of one full revolution over
// the lap; without it the outline collapses into a skinny diagonal band
// instead of a loop. The curve term then bends that loop into the real
// circuit's character: straights stay straight, corners kink the outline.
function buildMinimap(segments) {
  const pts = [];
  let heading = 0, x = 0, y = 0;
  const baseTurn = (Math.PI * 2) / segments.length;
  for (let i = 0; i < segments.length; i++) {
    heading += segments[i].curve * 0.012 + baseTurn;
    x += Math.sin(heading);
    y -= Math.cos(heading);
    if (i % 6 === 0) pts.push({ x, y, frac: i / segments.length });
  }
  // Close the loop by easing the small residual drift back to the origin.
  const last = pts[pts.length - 1];
  for (let i = 0; i < pts.length; i++) {
    pts[i].x -= last.x * (i / pts.length);
    pts[i].y -= last.y * (i / pts.length);
  }
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const p of pts) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  // One shared scale for both axes, centred in the unit box, so the
  // outline keeps its true proportions instead of being stretched to
  // fill the minimap panel (kart dots use the same points, so they stay
  // exactly on the line).
  const scale = Math.max(1, maxX - minX, maxY - minY);
  const offX = (1 - (maxX - minX) / scale) / 2;
  const offY = (1 - (maxY - minY) / scale) / 2;
  for (const p of pts) {
    p.x = offX + (p.x - minX) / scale;
    p.y = offY + (p.y - minY) / scale;
  }
  return pts;
}

export function findSegment(segments, z) {
  const n = segments.length;
  const idx = Math.floor(z / SEG_LEN) % n;
  return segments[(idx + n) % n];
}

// Where a racer sits on the minimap outline, interpolated between samples.
export function minimapPoint(minimap, frac) {
  const f = ((frac % 1) + 1) % 1;
  let lo = minimap[minimap.length - 1], hi = minimap[0];
  for (let i = 0; i < minimap.length; i++) {
    if (minimap[i].frac <= f) lo = minimap[i];
    if (minimap[i].frac > f) { hi = minimap[i]; break; }
  }
  const span = (hi.frac - lo.frac + 1) % 1 || 1;
  const t = ((f - lo.frac + 1) % 1) / span;
  return { x: lerp(lo.x, hi.x, t), y: lerp(lo.y, hi.y, t) };
}
