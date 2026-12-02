// Track definitions and spline geometry for Apex Circuit GP.
// A circuit is a closed Catmull-Rom spline through hand-placed control points,
// sampled into evenly spaced points with tangents, normals and curvature.
// Everything here is DOM-free so the same math runs in Node tests.

export const SAMPLE_SPACING = 9; // world px between spline samples

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
  };
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Build the sampled centerline for a control-point loop.
 * Returns samples [{x,y,tx,ty,nx,ny,s,kappa,line}] plus total length and bounds.
 * `line` is the racing-line lateral offset (px, + = left normal side) at each sample.
 */
export function buildTrack(def) {
  // Control points are authored compactly, then scaled up so a lap lasts
  // a satisfying ~20 seconds at racing speed.
  const cx = def.points.reduce((a, p) => a + p.x, 0) / def.points.length;
  const cy = def.points.reduce((a, p) => a + p.y, 0) / def.points.length;
  const pts = def.points.map((p) => ({ x: cx + (p.x - cx) * 1.34, y: cy + (p.y - cy) * 1.34 }));
  const n = pts.length;
  // Dense raw curve first, then resample at even spacing.
  const raw = [];
  const per = 60;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i + n - 1) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    for (let j = 0; j < per; j++) raw.push(catmullRom(p0, p1, p2, p3, j / per));
  }
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1];
    const b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const totalRaw = cum[cum.length - 1];
  const count = Math.max(120, Math.round(totalRaw / SAMPLE_SPACING));
  const samples = [];
  let seg = 0;
  for (let i = 0; i < count; i++) {
    const target = (i / count) * totalRaw;
    while (seg < raw.length - 1 && cum[seg + 1] < target) seg++;
    const a = raw[seg % raw.length];
    const b = raw[(seg + 1) % raw.length];
    const segLen = Math.max(1e-6, cum[seg + 1] - cum[seg]);
    const f = (target - cum[seg]) / segLen;
    samples.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, s: 0, tx: 1, ty: 0, nx: 0, ny: 1, kappa: 0, line: 0 });
  }
  // Tangents, normals, arc length, curvature.
  let length = 0;
  for (let i = 0; i < count; i++) {
    const prev = samples[(i + count - 1) % count];
    const next = samples[(i + 1) % count];
    const cur = samples[i];
    let dx = next.x - prev.x;
    let dy = next.y - prev.y;
    const m = Math.hypot(dx, dy) || 1;
    cur.tx = dx / m;
    cur.ty = dy / m;
    cur.nx = -cur.ty;
    cur.ny = cur.tx;
    cur.s = length;
    length += Math.hypot(next.x - cur.x, next.y - cur.y);
  }
  for (let i = 0; i < count; i++) {
    const prev = samples[(i + count - 1) % count];
    const next = samples[(i + 1) % count];
    const aPrev = Math.atan2(prev.ty, prev.tx);
    const aNext = Math.atan2(next.ty, next.tx);
    const ds = 2 * (length / count);
    samples[i].kappa = wrapAngle(aNext - aPrev) / ds;
  }
  // Racing line: lean toward the inside of each bend, then smooth heavily so
  // the line flows instead of zig-zagging. Sign: with n = (-ty, tx) the inside
  // of a bend with kappa > 0 is the +n side (verified by the Node sim test).
  const maxOff = def.width * 0.34;
  for (let i = 0; i < count; i++) {
    samples[i].line = clamp(samples[i].kappa * 4200, -maxOff, maxOff);
  }
  for (let pass = 0; pass < 3; pass++) {
    const src = samples.map((s) => s.line);
    for (let i = 0; i < count; i++) {
      let sum = 0;
      for (let k = -14; k <= 14; k++) sum += src[(i + k + count) % count];
      samples[i].line = sum / 29;
    }
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of samples) {
    minX = Math.min(minX, s.x); maxX = Math.max(maxX, s.x);
    minY = Math.min(minY, s.y); maxY = Math.max(maxY, s.y);
  }
  return {
    def, samples, count, length,
    width: def.width, halfW: def.width / 2,
    bounds: { minX, minY, maxX, maxY },
    spacing: length / count,
  };
}

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

/** Sample index nearest to arc position s (s may be any real; wraps). */
export function indexAtS(track, s) {
  const L = track.length;
  const wrapped = ((s % L) + L) % L;
  return Math.floor(wrapped / track.spacing) % track.count;
}

/** Interpolated centerline point (with tangent/normal) at arc position s. */
export function pointAtS(track, s) {
  const L = track.length;
  const wrapped = ((s % L) + L) % L;
  const f = wrapped / track.spacing;
  const i0 = Math.floor(f) % track.count;
  const i1 = (i0 + 1) % track.count;
  const frac = f - Math.floor(f);
  const a = track.samples[i0];
  const b = track.samples[i1];
  const lerp = (u, v) => u + (v - u) * frac;
  let tx = lerp(a.tx, b.tx);
  let ty = lerp(a.ty, b.ty);
  const m = Math.hypot(tx, ty) || 1;
  tx /= m; ty /= m;
  return { x: lerp(a.x, b.x), y: lerp(a.y, b.y), tx, ty, nx: -ty, ny: tx, kappa: lerp(a.kappa, b.kappa), line: lerp(a.line, b.line), index: i0 };
}

/**
 * Locate a world position on the track: nearest sample near `hint` index,
 * refined by projection. Returns {index, s, lat, dist} where lat is the
 * signed lateral offset (+ = left normal side).
 */
export function locate(track, x, y, hint) {
  const { samples, count } = track;
  let best = hint % count;
  if (best < 0) best += count;
  let bestD2 = Infinity;
  const window = 34;
  for (let k = -window; k <= window; k++) {
    const i = (best + k + count * 2) % count;
    const dx = x - samples[i].x;
    const dy = y - samples[i].y;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  }
  if (bestD2 > 160 * 160) {
    // Lost the thread (teleport / big shunt): fall back to a global search.
    for (let i = 0; i < count; i += 3) {
      const dx = x - samples[i].x;
      const dy = y - samples[i].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
    for (let k = -3; k <= 3; k++) {
      const i = (best + k + count) % count;
      const dx = x - samples[i].x;
      const dy = y - samples[i].y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
  }
  const smp = samples[best];
  const dx = x - smp.x;
  const dy = y - smp.y;
  const along = dx * smp.tx + dy * smp.ty;
  const lat = dx * smp.nx + dy * smp.ny;
  return { index: best, s: smp.s + along, lat, dist: Math.hypot(dx, dy) };
}

/** Curvature demand ahead: the tightest |kappa| within `dist` px ahead of s. */
export function kappaAhead(track, s, dist) {
  const steps = Math.max(2, Math.round(dist / track.spacing));
  const i0 = indexAtS(track, s);
  let worst = 0;
  for (let k = 0; k <= steps; k++) {
    const kap = Math.abs(track.samples[(i0 + k) % track.count].kappa);
    if (kap > worst) worst = kap;
  }
  return worst;
}

// ------------------------------------------------------------------ content

export const TRACK_DEFS = [
  {
    id: 'harbor',
    name: 'Harbor Loop',
    theme: 'harbor',
    width: 196,
    difficulty: 1,
    blurb: 'Wide and flowing, past the marina and grandstand.',
    points: [
      { x: 500, y: 1500 }, { x: 520, y: 900 }, { x: 760, y: 520 }, { x: 1250, y: 380 },
      { x: 1780, y: 430 }, { x: 2150, y: 700 }, { x: 2280, y: 1150 }, { x: 2050, y: 1520 },
      { x: 1620, y: 1650 }, { x: 1180, y: 1560 }, { x: 880, y: 1680 }, { x: 640, y: 1660 },
    ],
  },
  {
    id: 'canyon',
    name: 'Canyon Ridge',
    theme: 'canyon',
    width: 168,
    difficulty: 2,
    blurb: 'Sunset hairpins between the rocks. Brake early.',
    points: [
      { x: 480, y: 1600 }, { x: 460, y: 1000 }, { x: 700, y: 620 }, { x: 1150, y: 760 },
      { x: 1300, y: 420 }, { x: 1750, y: 380 }, { x: 2050, y: 640 }, { x: 1900, y: 980 },
      { x: 2250, y: 1250 }, { x: 2050, y: 1620 }, { x: 1500, y: 1500 }, { x: 1050, y: 1700 },
      { x: 700, y: 1780 },
    ],
  },
  {
    id: 'neon',
    name: 'Neon Bay',
    theme: 'neon',
    width: 158,
    difficulty: 3,
    blurb: 'Tight night streets under the city lights.',
    points: [
      { x: 520, y: 1550 }, { x: 500, y: 950 }, { x: 780, y: 600 }, { x: 1200, y: 680 },
      { x: 1350, y: 400 }, { x: 1700, y: 470 }, { x: 1850, y: 800 }, { x: 2200, y: 900 },
      { x: 2150, y: 1300 }, { x: 1750, y: 1420 }, { x: 1500, y: 1150 }, { x: 1100, y: 1300 },
      { x: 900, y: 1650 }, { x: 650, y: 1720 },
    ],
  },
];

export const CARS = [
  {
    id: 'falcon', name: 'Falcon GT', number: 7,
    color: '#e33f2e', accent: '#ffd23f', dark: '#8f1d12',
    topSpeed: 528, accel: 315, gripRate: 7.6, gripLat: 640, boostPower: 265,
    stats: { speed: 0.72, grip: 0.74, boost: 0.7 },
    blurb: 'Balanced all-rounder.',
  },
  {
    id: 'viper', name: 'Viper X', number: 13,
    color: '#7b2ff7', accent: '#37e08b', dark: '#43157f',
    topSpeed: 572, accel: 335, gripRate: 5.7, gripLat: 545, boostPower: 300,
    stats: { speed: 0.95, grip: 0.52, boost: 0.85 },
    blurb: 'Fastest in a straight line, loose in corners.',
  },
  {
    id: 'lynx', name: 'Lynx Grip', number: 21,
    color: '#ffb400', accent: '#22303c', dark: '#9a6a00',
    topSpeed: 498, accel: 292, gripRate: 9.6, gripLat: 735, boostPower: 235,
    stats: { speed: 0.55, grip: 0.96, boost: 0.58 },
    blurb: 'Sticks to the road like glue.',
  },
];

export const RIVALS = [
  { name: 'Mara Voss', car: 1, color: '#2f7df6', accent: '#ffffff', dark: '#144a96', number: 4, skill: 0.958, aggression: 0.7 },
  { name: 'Kenji Sato', car: 2, color: '#37e08b', accent: '#123524', dark: '#177a45', number: 9, skill: 0.942, aggression: 0.5 },
  { name: 'Lena Ortiz', car: 0, color: '#ff5fa2', accent: '#ffffff', dark: '#a12a5c', number: 11, skill: 0.928, aggression: 0.8 },
  { name: 'Omar Haddad', car: 1, color: '#f2f2f2', accent: '#e33f2e', dark: '#8a8a8a', number: 3, skill: 0.912, aggression: 0.6 },
  { name: 'Iris Novak', car: 2, color: '#26c6da', accent: '#0d2b33', dark: '#11707f', number: 18, skill: 0.896, aggression: 0.4 },
];
