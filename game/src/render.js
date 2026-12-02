// Canvas renderer for Apex Circuit GP: pre-rendered themed circuits, vector
// cars, particles, HUD, title and results screens. Logical field 1280x720.
import { clamp, pointAtS, CARS } from './tracks.js';
import { formatTime, RACE_LAPS } from './world.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

// Mouse hit-rects for the title/results screens (shared with input handling).
export const LAYOUT = {
  trackCards: [0, 1, 2].map((i) => ({ x: 90 + i * 376, y: 196, w: 348, h: 168 })),
  carCards: [0, 1, 2].map((i) => ({ x: 90 + i * 376, y: 392, w: 348, h: 158 })),
  startButton: { x: 490, y: 596, w: 300, h: 58 },
  againButton: { x: 490, y: 600, w: 300, h: 54 },
};

const THEMES = {
  harbor: {
    ground: '#57a75a', ground2: '#4c9950', runoff: '#cbb98a', asphalt: '#3d434c', asphalt2: '#454c56',
    kerbA: '#e33f2e', kerbB: '#f5f5f5', line: '#e8edf2', water: '#2e7fc2', water2: '#3f97d9',
    sand: '#e6d29a', tree: '#2e7d3b', tree2: '#3d9b4e', hud: '#0d2b1d',
  },
  canyon: {
    ground: '#c98a4b', ground2: '#bd7f42', runoff: '#a96f38', asphalt: '#4a4038', asphalt2: '#54493f',
    kerbA: '#e33f2e', kerbB: '#f5f5f5', line: '#f2e3c8', rock: '#8a5a33', rock2: '#a06a3a',
    cactus: '#3f7d44', mesa: '#b06a35', hud: '#2b1a0d',
  },
  neon: {
    ground: '#141a2e', ground2: '#111627', runoff: '#1d2440', asphalt: '#232838', asphalt2: '#293044',
    kerbA: '#ff3fd4', kerbB: '#2ee6ff', line: '#9fd8ff', building: '#1c2338', building2: '#232c47',
    window: '#ffd76a', neonA: '#ff3fd4', neonB: '#2ee6ff', hud: '#0a0e1e',
  },
};

function seededRand(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function panel(ctx, x, y, w, h, fill) {
  ctx.fillStyle = fill || 'rgba(8,12,20,0.72)';
  roundRect(ctx, x, y, w, h, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

// ------------------------------------------------------------ track painting

function edgePoint(smp, off) {
  return { x: smp.x + smp.nx * off, y: smp.y + smp.ny * off };
}

function paintTrack(state) {
  const track = state.track;
  const theme = THEMES[track.def.theme];
  const pad = 420;
  const w = Math.ceil(track.bounds.maxX - track.bounds.minX + pad * 2);
  const h = Math.ceil(track.bounds.maxY - track.bounds.minY + pad * 2);
  const ox = track.bounds.minX - pad;
  const oy = track.bounds.minY - pad;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.translate(-ox, -oy);
  const rng = seededRand(1234 + track.def.name.length * 77);
  const samples = track.samples;
  const halfW = track.halfW;
  const kerbW = 16;

  // Ground.
  ctx.fillStyle = theme.ground;
  ctx.fillRect(ox, oy, w, h);
  ctx.fillStyle = theme.ground2;
  for (let i = 0; i < 260; i++) {
    const x = ox + rng() * w;
    const y = oy + rng() * h;
    ctx.beginPath();
    ctx.ellipse(x, y, 30 + rng() * 90, 18 + rng() * 50, rng() * 3, 0, Math.PI * 2);
    ctx.fill();
  }

  paintSceneryBase(ctx, state, theme, rng, ox, oy, w, h);

  // Runoff apron under the kerbs.
  traceBand(ctx, samples, halfW + kerbW + 26, theme.runoff);
  // Kerbs: alternating blocks each side.
  paintKerbs(ctx, samples, halfW, kerbW, theme);
  // Asphalt.
  traceBand(ctx, samples, halfW, theme.asphalt);
  // Asphalt texture: speckles + faint racing-line darkening.
  ctx.fillStyle = theme.asphalt2;
  for (let i = 0; i < samples.length; i += 2) {
    const s = samples[i];
    const off = (rng() - 0.5) * halfW * 1.7;
    ctx.fillRect(s.x + s.nx * off, s.y + s.ny * off, 3, 3);
  }
  ctx.strokeStyle = 'rgba(0,0,0,0.16)';
  ctx.lineWidth = 26;
  ctx.beginPath();
  samples.forEach((s, i) => {
    const x = s.x + s.nx * s.line;
    const y = s.y + s.ny * s.line;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.stroke();

  // Edge lines + dashed centre line.
  ctx.strokeStyle = theme.line;
  ctx.lineWidth = 4;
  for (const side of [-1, 1]) {
    ctx.beginPath();
    samples.forEach((s, i) => {
      const p = edgePoint(s, side * (halfW - 3));
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 3;
  ctx.setLineDash([18, 22]);
  ctx.beginPath();
  samples.forEach((s, i) => { if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y); });
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);

  paintStartLine(ctx, state, theme);
  paintGridSlots(ctx, state);
  paintGantry(ctx, state, theme);
  paintSceneryTop(ctx, state, theme, rng);
  paintTireStacks(ctx, state, theme);

  return { canvas, ox, oy, w, h };
}

function traceBand(ctx, samples, half, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  samples.forEach((s, i) => {
    const p = edgePoint(s, half);
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  });
  for (let i = samples.length - 1; i >= 0; i--) {
    const p = edgePoint(samples[i], -half);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.fill();
}

function paintKerbs(ctx, samples, halfW, kerbW, theme) {
  const glow = theme === THEMES.neon;
  for (const side of [-1, 1]) {
    for (let i = 0; i < samples.length; i++) {
      const a = samples[i];
      const b = samples[(i + 1) % samples.length];
      const block = Math.floor(a.s / 30) % 2 === 0;
      ctx.fillStyle = block ? theme.kerbA : theme.kerbB;
      if (glow) { ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 10; }
      const p1 = edgePoint(a, side * halfW);
      const p2 = edgePoint(b, side * halfW);
      const p3 = edgePoint(b, side * (halfW + kerbW));
      const p4 = edgePoint(a, side * (halfW + kerbW));
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.lineTo(p3.x, p3.y); ctx.lineTo(p4.x, p4.y);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.shadowBlur = 0;
}

function paintStartLine(ctx, state, theme) {
  const track = state.track;
  const p0 = pointAtS(track, 0);
  const cols = 8;
  const cellW = (track.halfW * 2) / cols;
  const cellH = 13;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < cols; c++) {
      ctx.fillStyle = (r + c) % 2 === 0 ? '#f5f5f5' : '#14181f';
      const lat = -track.halfW + c * cellW;
      const along = (r - 1) * cellH;
      const x = p0.x + p0.nx * lat + p0.tx * along;
      const y = p0.y + p0.ny * lat + p0.ty * along;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + p0.nx * cellW, y + p0.ny * cellW);
      ctx.lineTo(x + p0.nx * cellW + p0.tx * cellH, y + p0.ny * cellW + p0.ty * cellH);
      ctx.lineTo(x + p0.tx * cellH, y + p0.ty * cellH);
      ctx.closePath();
      ctx.fill();
    }
  }
  void theme;
}

function paintGridSlots(ctx, state) {
  const track = state.track;
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 3;
  for (let slot = 0; slot < 6; slot++) {
    const row = Math.floor(slot / 2);
    const col = slot % 2;
    const s = -46 - row * 62;
    const lat = (col === 0 ? -1 : 1) * track.halfW * 0.42;
    const p = pointAtS(track, s);
    const cx = p.x + p.nx * lat;
    const cy = p.y + p.ny * lat;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.atan2(p.ty, p.tx));
    ctx.strokeRect(-26, -15, 52, 30);
    ctx.restore();
  }
}

function paintGantry(ctx, state, theme) {
  const track = state.track;
  const p = pointAtS(track, 6);
  const half = track.halfW + 34;
  const ang = Math.atan2(p.ty, p.tx);
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(ang);
  // Posts.
  ctx.fillStyle = '#2b313b';
  ctx.fillRect(-7, -half - 8, 14, 16);
  ctx.fillRect(-7, half - 8, 14, 16);
  // Banner beam across the track.
  const grad = ctx.createLinearGradient(0, -half, 0, half);
  grad.addColorStop(0, '#e33f2e');
  grad.addColorStop(0.5, '#f5f5f5');
  grad.addColorStop(1, '#e33f2e');
  ctx.fillStyle = grad;
  ctx.fillRect(-11, -half, 22, half * 2);
  ctx.strokeStyle = '#14181f';
  ctx.lineWidth = 2;
  ctx.strokeRect(-11, -half, 22, half * 2);
  ctx.save();
  ctx.rotate(Math.PI / 2);
  ctx.fillStyle = '#14181f';
  ctx.font = '900 17px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('APEX CIRCUIT GP', 0, 1);
  ctx.restore();
  ctx.restore();
  void theme;
}

function distToTrack(track, x, y) {
  let best = Infinity;
  for (let i = 0; i < track.count; i += 4) {
    const s = track.samples[i];
    const d = Math.hypot(x - s.x, y - s.y);
    if (d < best) best = d;
  }
  return best;
}

function paintSceneryBase(ctx, state, theme, rng, ox, oy, w, h) {
  const track = state.track;
  if (track.def.theme === 'harbor') {
    // Marina water along the south edge of the world.
    const wy = oy + h * 0.86;
    const grad = ctx.createLinearGradient(0, wy, 0, oy + h);
    grad.addColorStop(0, theme.water2);
    grad.addColorStop(1, theme.water);
    ctx.fillStyle = grad;
    ctx.fillRect(ox, wy, w, oy + h - wy);
    ctx.fillStyle = theme.sand;
    ctx.fillRect(ox, wy - 14, w, 14);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 26; i++) {
      const x = ox + rng() * w;
      const y = wy + 16 + rng() * (h * 0.12);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + 24 + rng() * 30, y);
      ctx.stroke();
    }
    // Boats.
    for (let i = 0; i < 7; i++) {
      const x = ox + 120 + rng() * (w - 240);
      const y = wy + 30 + rng() * (h * 0.1);
      ctx.fillStyle = ['#f5f5f5', '#e33f2e', '#ffd23f', '#2f7df6'][i % 4];
      ctx.beginPath();
      ctx.moveTo(x - 20, y); ctx.lineTo(x + 20, y); ctx.lineTo(x + 12, y + 9); ctx.lineTo(x - 12, y + 9);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(x, y - 2); ctx.lineTo(x, y - 26); ctx.lineTo(x + 15, y - 2);
      ctx.closePath(); ctx.fill();
    }
  } else if (track.def.theme === 'canyon') {
    // Distant mesas in the corners.
    ctx.fillStyle = theme.mesa;
    const mesa = (x, y, mw, mh) => {
      ctx.beginPath();
      ctx.moveTo(x - mw / 2, y + mh / 2);
      ctx.lineTo(x - mw / 3, y - mh / 2);
      ctx.lineTo(x + mw / 3, y - mh / 2);
      ctx.lineTo(x + mw / 2, y + mh / 2);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(255,220,170,0.25)';
      ctx.fillRect(x - mw / 3, y - mh / 2, (mw * 2) / 3, 8);
      ctx.fillStyle = theme.mesa;
    };
    mesa(ox + 210, oy + 150, 340, 130);
    mesa(ox + w - 190, oy + 170, 300, 115);
    mesa(ox + w - 240, oy + h - 150, 360, 125);
    mesa(ox + 230, oy + h - 170, 280, 105);
  } else {
    // City blocks with lit windows, kept clear of the circuit.
    for (let i = 0; i < 46; i++) {
      const x = ox + 40 + rng() * (w - 80);
      const y = oy + 40 + rng() * (h - 80);
      const bw = 70 + rng() * 130;
      const bh = 60 + rng() * 110;
      if (distToTrack(track, x, y) < track.halfW + 190) continue;
      ctx.fillStyle = rng() < 0.5 ? theme.building : theme.building2;
      ctx.fillRect(x - bw / 2, y - bh / 2, bw, bh);
      ctx.strokeStyle = 'rgba(120,160,255,0.25)';
      ctx.strokeRect(x - bw / 2, y - bh / 2, bw, bh);
      for (let wy2 = y - bh / 2 + 10; wy2 < y + bh / 2 - 8; wy2 += 14) {
        for (let wx = x - bw / 2 + 8; wx < x + bw / 2 - 8; wx += 13) {
          if (rng() < 0.55) {
            ctx.fillStyle = rng() < 0.8 ? theme.window : theme.neonB;
            ctx.globalAlpha = 0.5 + rng() * 0.5;
            ctx.fillRect(wx, wy2, 6, 8);
          }
        }
      }
      ctx.globalAlpha = 1;
    }
  }
}

function paintSceneryTop(ctx, state, theme, rng) {
  const track = state.track;
  const b = track.bounds;
  const clear = track.halfW + 120;
  if (track.def.theme === 'harbor') {
    // Grandstand beside the start straight.
    const p = pointAtS(track, 90);
    const gx = p.x + p.nx * (track.halfW + 120);
    const gy = p.y + p.ny * (track.halfW + 120);
    ctx.save();
    ctx.translate(gx, gy);
    ctx.rotate(Math.atan2(p.ty, p.tx));
    ctx.fillStyle = '#dfe6ee';
    ctx.fillRect(-150, -34, 300, 68);
    ctx.fillStyle = '#e33f2e';
    ctx.fillRect(-150, -40, 300, 10);
    const crowd = ['#ffd23f', '#2f7df6', '#ff5fa2', '#37e08b', '#f5f5f5', '#e33f2e'];
    for (let i = 0; i < 190; i++) {
      ctx.fillStyle = crowd[Math.floor(rng() * crowd.length)];
      ctx.fillRect(-144 + rng() * 288, -28 + rng() * 54, 5, 5);
    }
    ctx.restore();
    // Trees.
    for (let i = 0; i < 90; i++) {
      const x = b.minX - 260 + rng() * (b.maxX - b.minX + 520);
      const y = b.minY - 260 + rng() * (b.maxY - b.minY + 520);
      if (distToTrack(track, x, y) < clear) continue;
      const r = 13 + rng() * 17;
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.beginPath(); ctx.arc(x + 4, y + 5, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = theme.tree;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = theme.tree2;
      ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.62, 0, Math.PI * 2); ctx.fill();
    }
  } else if (track.def.theme === 'canyon') {
    for (let i = 0; i < 110; i++) {
      const x = b.minX - 260 + rng() * (b.maxX - b.minX + 520);
      const y = b.minY - 260 + rng() * (b.maxY - b.minY + 520);
      if (distToTrack(track, x, y) < clear) continue;
      if (rng() < 0.55) {
        // Rock cluster.
        const r = 12 + rng() * 26;
        ctx.fillStyle = theme.rock;
        ctx.beginPath();
        ctx.moveTo(x - r, y + r * 0.6);
        ctx.lineTo(x - r * 0.4, y - r * 0.7);
        ctx.lineTo(x + r * 0.5, y - r * 0.5);
        ctx.lineTo(x + r, y + r * 0.6);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = theme.rock2;
        ctx.beginPath();
        ctx.moveTo(x - r * 0.4, y - r * 0.7);
        ctx.lineTo(x + r * 0.5, y - r * 0.5);
        ctx.lineTo(x + r * 0.2, y);
        ctx.lineTo(x - r * 0.2, y - r * 0.1);
        ctx.closePath(); ctx.fill();
      } else {
        // Cactus.
        ctx.fillStyle = theme.cactus;
        ctx.fillRect(x - 4, y - 18, 8, 30);
        ctx.fillRect(x - 12, y - 8, 5, 12);
        ctx.fillRect(x - 12, y - 8, 9, 4);
        ctx.fillRect(x + 7, y - 13, 5, 14);
        ctx.fillRect(x + 3, y - 13, 9, 4);
        ctx.beginPath(); ctx.arc(x, y - 18, 4, 0, Math.PI * 2); ctx.fill();
      }
    }
  } else {
    // Neon signs + street-light glow pools near corners.
    const signs = ['NEON BAY', 'APEX GP', 'TURBO', 'NITRO', 'DRIFT', 'MIDNIGHT'];
    for (let i = 0; i < signs.length; i++) {
      const s = (i / signs.length) * track.length + 260;
      const p = pointAtS(track, s);
      const side = i % 2 === 0 ? 1 : -1;
      const x = p.x + p.nx * side * (track.halfW + 95);
      const y = p.y + p.ny * side * (track.halfW + 95);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(Math.atan2(p.ty, p.tx));
      const col = i % 2 === 0 ? theme.neonA : theme.neonB;
      ctx.fillStyle = 'rgba(10,14,28,0.92)';
      ctx.fillRect(-64, -16, 128, 32);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.shadowColor = col;
      ctx.shadowBlur = 14;
      ctx.strokeRect(-64, -16, 128, 32);
      ctx.fillStyle = col;
      ctx.font = '900 17px Arial, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(signs[i], 0, 1);
      ctx.restore();
    }
    ctx.shadowBlur = 0;
    for (let i = 0; i < track.count; i += 26) {
      const s = track.samples[i];
      const side = (i / 26) % 2 === 0 ? 1 : -1;
      const x = s.x + s.nx * side * (track.halfW + 42);
      const y = s.y + s.ny * side * (track.halfW + 42);
      const grad = ctx.createRadialGradient(x, y, 2, x, y, 85);
      grad.addColorStop(0, 'rgba(150,210,255,0.20)');
      grad.addColorStop(1, 'rgba(150,210,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(x, y, 85, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#cfe9ff';
      ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function paintTireStacks(ctx, state, theme) {
  const track = state.track;
  // Stacks on the outside of the tightest corners.
  const sorted = [...track.samples].sort((a, b2) => Math.abs(b2.kappa) - Math.abs(a.kappa));
  const placed = [];
  for (const s of sorted) {
    if (placed.length >= 12) break;
    if (placed.some((p) => Math.abs(p.s - s.s) < 420)) continue;
    placed.push(s);
    const side = s.kappa > 0 ? -1 : 1; // outside of the bend
    const x = s.x + s.nx * side * (track.halfW + 46);
    const y = s.y + s.ny * side * (track.halfW + 46);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3 - (r === 2 ? 1 : 0); c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#1c2129' : '#e33f2e';
        ctx.beginPath();
        ctx.arc(x + (c - 1) * 15, y + (r - 1) * 13, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.beginPath();
        ctx.arc(x + (c - 1) * 15 - 2, y + (r - 1) * 13 - 2, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  void theme;
}

// ------------------------------------------------------------------ cars

function drawCarShape(ctx, car, scale, opts) {
  const o = opts || {};
  ctx.save();
  ctx.scale(scale, scale);
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.beginPath();
  ctx.ellipse(2, 4, 25, 13, 0, 0, Math.PI * 2);
  ctx.fill();
  // Wheels.
  ctx.fillStyle = '#11141a';
  const wheel = (x, y, steer) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(steer || 0);
    ctx.fillRect(-6, -3.4, 12, 6.8);
    ctx.restore();
  };
  wheel(15, -11.5, (o.steer || 0) * 0.42);
  wheel(15, 11.5, (o.steer || 0) * 0.42);
  wheel(-15, -11.5, 0);
  wheel(-15, 11.5, 0);
  // Body: tapered nose, wide rear.
  const body = ctx.createLinearGradient(-24, 0, 24, 0);
  body.addColorStop(0, car.dark);
  body.addColorStop(0.45, car.color);
  body.addColorStop(1, car.color);
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.moveTo(24, 0);
  ctx.quadraticCurveTo(23, -8, 14, -10);
  ctx.lineTo(-8, -11.5);
  ctx.quadraticCurveTo(-22, -11, -23, -6);
  ctx.lineTo(-23, 6);
  ctx.quadraticCurveTo(-22, 11, -8, 11.5);
  ctx.lineTo(14, 10);
  ctx.quadraticCurveTo(23, 8, 24, 0);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  // Livery stripe.
  ctx.fillStyle = car.accent;
  ctx.beginPath();
  ctx.moveTo(23, -2.6);
  ctx.lineTo(-20, -2.6);
  ctx.lineTo(-20, 2.6);
  ctx.lineTo(23, 2.6);
  ctx.quadraticCurveTo(24.5, 0, 23, -2.6);
  ctx.closePath();
  ctx.fill();
  // Cockpit canopy.
  const glass = ctx.createLinearGradient(-6, -7, 8, 7);
  glass.addColorStop(0, '#bfe6ff');
  glass.addColorStop(0.5, '#3a5a78');
  glass.addColorStop(1, '#16242f');
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.ellipse(2, 0, 9.5, 6.4, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath();
  ctx.ellipse(5, -2.4, 4, 1.8, -0.4, 0, Math.PI * 2);
  ctx.fill();
  // Rear wing.
  ctx.fillStyle = car.dark;
  ctx.fillRect(-25, -13, 5.5, 26);
  ctx.fillStyle = car.accent;
  ctx.fillRect(-25, -13, 2, 26);
  // Number roundel.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-11, 0, 6.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#14181f';
  ctx.font = '900 9.5px Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(car.number), -11, 0.5);
  // Brake lights.
  if (o.braking) {
    ctx.fillStyle = '#ff2a1e';
    ctx.shadowColor = '#ff2a1e';
    ctx.shadowBlur = 9;
    ctx.fillRect(-24.4, -9, 2.4, 5);
    ctx.fillRect(-24.4, 4, 2.4, 5);
    ctx.shadowBlur = 0;
  }
  ctx.restore();
}

function drawCar(ctx, car, theme, time) {
  ctx.save();
  ctx.translate(car.x, car.y);
  // Headlight cones at night.
  if (theme === 'neon') {
    ctx.save();
    ctx.rotate(car.heading);
    ctx.globalCompositeOperation = 'lighter';
    const grad = ctx.createRadialGradient(20, 0, 4, 20, 0, 170);
    grad.addColorStop(0, 'rgba(255,240,190,0.20)');
    grad.addColorStop(1, 'rgba(255,240,190,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(18, -7);
    ctx.lineTo(175, -52);
    ctx.lineTo(175, 52);
    ctx.lineTo(18, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.rotate(car.heading);
  // Nitro flame core.
  if (car.boosting) {
    const flick = 0.8 + Math.sin(time * 47 + car.number) * 0.25;
    const grad = ctx.createLinearGradient(-24, 0, -24 - 34 * flick, 0);
    grad.addColorStop(0, 'rgba(255,255,255,0.95)');
    grad.addColorStop(0.3, 'rgba(110,200,255,0.85)');
    grad.addColorStop(1, 'rgba(40,90,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-24, -5);
    ctx.lineTo(-24 - 36 * flick, 0);
    ctx.lineTo(-24, 5);
    ctx.closePath();
    ctx.fill();
  }
  drawCarShape(ctx, car, 1, { steer: car.steerVis, braking: car.braking });
  ctx.restore();
  // Name tag for rivals (and a marker for the player).
  ctx.save();
  ctx.font = '700 11px Arial, sans-serif';
  ctx.textAlign = 'center';
  const label = car.isPlayer ? '▼ YOU' : car.name.split(' ')[0].toUpperCase();
  const w = ctx.measureText(label).width + 12;
  ctx.fillStyle = car.isPlayer ? 'rgba(227,63,46,0.88)' : 'rgba(8,12,20,0.62)';
  roundRect(ctx, car.x - w / 2, car.y - 34, w, 16, 8);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, car.x, car.y - 25.5);
  ctx.restore();
}

// ------------------------------------------------------------------ renderer

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  let painted = null;
  let paintedFor = null;
  let camX = 0;
  let camY = 0;
  let camInit = false;

  function ensurePaint(state) {
    if (paintedFor !== state.track) {
      painted = paintTrack(state);
      paintedFor = state.track;
      camInit = false;
    }
  }

  function drawRace(state, ui) {
    ensurePaint(state);
    const player = state.player;
    const theme = state.track.def.theme;
    // Camera: follow with look-ahead, zoom out a touch at speed.
    const lookX = player.x + player.vx * 0.32;
    const lookY = player.y + player.vy * 0.32;
    if (!camInit) { camX = lookX; camY = lookY; camInit = true; }
    camX += (lookX - camX) * 0.12;
    camY += (lookY - camY) * 0.12;
    const zoom = 1.02 - clamp(player.speed / 620, 0, 1) * 0.16 - (player.boosting ? 0.03 : 0);

    ctx.fillStyle = THEMES[theme].ground;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.save();
    ctx.translate(VIEW_W / 2, VIEW_H / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-camX, -camY);
    ctx.drawImage(painted.canvas, painted.ox, painted.oy);

    // Skid marks.
    ctx.lineCap = 'round';
    for (const s of state.skids) {
      ctx.strokeStyle = `rgba(18,18,22,${(0.42 * s.life).toFixed(3)})`;
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
    }
    // Particles under cars (smoke/dust), then cars, then sparks/flames.
    for (const p of state.particles) {
      if (p.kind === 'smoke' || p.kind === 'dust') drawParticle(ctx, p, theme);
    }
    const sorted = [...state.cars].sort((a, b) => a.y - b.y);
    for (const car of sorted) drawCar(ctx, car, theme, state.time);
    for (const p of state.particles) {
      if (p.kind === 'spark' || p.kind === 'flame') drawParticle(ctx, p, theme);
    }
    // Checkpoint gate flashes: draw the player's next gate as a glowing line.
    if (state.phase === 'racing' && !player.finished) {
      const gateS = [0, 0.25, 0.5, 0.75][player.nextGate] * state.track.length;
      const gp = pointAtS(state.track, gateS);
      const dist = Math.hypot(gp.x - player.x, gp.y - player.y);
      if (dist < 900) {
        const pulse = 0.55 + Math.sin(state.time * 6) * 0.25;
        ctx.strokeStyle = `rgba(55,224,139,${pulse.toFixed(3)})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(gp.x - gp.nx * state.track.halfW, gp.y - gp.ny * state.track.halfW);
        ctx.lineTo(gp.x + gp.nx * state.track.halfW, gp.y + gp.ny * state.track.halfW);
        ctx.stroke();
      }
    }
    ctx.restore();

    drawSpeedStreaks(state);
    drawHUD(state, ui);
    if (state.phase === 'countdown') drawCountdown(state);
    if (state.bannerT > 0 && state.banner) drawBanner(state);
    if (player.wrongWay && state.phase === 'racing') drawWrongWay(state);
    if (ui.paused) drawPaused();
  }

  function drawParticle(ctx2, p, theme) {
    const t = p.life / p.maxLife;
    if (p.kind === 'smoke') {
      ctx2.fillStyle = `rgba(225,228,232,${(0.4 * (1 - t)).toFixed(3)})`;
      ctx2.beginPath();
      ctx2.arc(p.x, p.y, p.size * (0.6 + t * 1.5), 0, Math.PI * 2);
      ctx2.fill();
    } else if (p.kind === 'dust') {
      ctx2.fillStyle = theme === 'canyon' ? `rgba(205,160,105,${(0.42 * (1 - t)).toFixed(3)})` : `rgba(150,135,95,${(0.4 * (1 - t)).toFixed(3)})`;
      ctx2.beginPath();
      ctx2.arc(p.x, p.y, p.size * (0.6 + t * 1.4), 0, Math.PI * 2);
      ctx2.fill();
    } else if (p.kind === 'spark') {
      ctx2.fillStyle = `rgba(255,205,70,${(1 - t).toFixed(3)})`;
      ctx2.beginPath();
      ctx2.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx2.fill();
    } else if (p.kind === 'flame') {
      ctx2.fillStyle = t < 0.4 ? 'rgba(180,225,255,0.8)' : `rgba(70,130,255,${(0.7 * (1 - t)).toFixed(3)})`;
      ctx2.beginPath();
      ctx2.arc(p.x, p.y, p.size * (1 - t * 0.6), 0, Math.PI * 2);
      ctx2.fill();
    }
  }

  function drawSpeedStreaks(state) {
    const player = state.player;
    const sp = player.speed;
    if (sp < 360) return;
    const n = Math.floor((sp - 360) / 22) + (player.boosting ? 5 : 0);
    const ang = Math.atan2(player.vy, player.vx);
    ctx.strokeStyle = 'rgba(255,255,255,0.20)';
    ctx.lineWidth = 2;
    for (let i = 0; i < n; i++) {
      const seed = (i * 137.5 + Math.floor(state.time * 24) * 61.7) % 1;
      const r = 300 + seed * 420;
      const a = ang + Math.PI + (seed - 0.5) * 1.9;
      const x = VIEW_W / 2 + Math.cos(a) * r;
      const y = VIEW_H / 2 + Math.sin(a) * r * 0.62;
      const len = 26 + seed * 46;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - Math.cos(ang) * len, y - Math.sin(ang) * len);
      ctx.stroke();
    }
  }

  function drawHUD(state, ui) {
    const player = state.player;
    ctx.textBaseline = 'alphabetic';
    // Lap + position panel (top-left).
    panel(ctx, 18, 16, 218, 108);
    ctx.fillStyle = '#ffd23f';
    ctx.font = '900 37px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`LAP ${Math.min(player.lap, RACE_LAPS)}/${RACE_LAPS}`, 34, 62);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 30px Arial, sans-serif';
    ctx.fillText(`P${state.playerPosition}/6`, 34, 100);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '700 15px Arial, sans-serif';
    ctx.fillText(state.track.def.name.toUpperCase(), 118, 100);

    // Lap times panel (left, under lap panel).
    panel(ctx, 18, 134, 218, 96);
    ctx.font = '700 14px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.fillText('CURRENT', 34, 160);
    ctx.fillText('LAST LAP', 34, 186);
    ctx.fillText('BEST LAP', 34, 212);
    ctx.font = '900 18px Arial, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'right';
    ctx.fillText(formatTime(player.curLap), 220, 160);
    ctx.fillText(formatTime(player.lastLap), 220, 186);
    ctx.fillStyle = '#37e08b';
    ctx.fillText(formatTime(player.bestLap), 220, 212);
    ctx.textAlign = 'left';

    // Race time (top centre).
    panel(ctx, 540, 16, 200, 52);
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 27px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(formatTime(state.raceTime), 640, 53);
    ctx.textAlign = 'left';

    drawMinimap(state);
    drawSpeedometer(state);
    drawNitroBar(state);

    // Standings mini-list (right, under minimap).
    panel(ctx, 1046, 196, 216, 150);
    ctx.font = '900 14px Arial, sans-serif';
    ctx.fillStyle = '#ffd23f';
    ctx.fillText('STANDINGS', 1062, 220);
    const sorted = [...state.cars].sort((a, b) => a.position - b.position);
    sorted.forEach((car, i) => {
      const y = 244 + i * 17;
      ctx.fillStyle = car.color;
      ctx.fillRect(1062, y - 10, 10, 10);
      ctx.fillStyle = car.isPlayer ? '#ffd23f' : '#ffffff';
      ctx.font = car.isPlayer ? '900 13.5px Arial, sans-serif' : '700 13.5px Arial, sans-serif';
      ctx.fillText(`${car.position}. ${car.isPlayer ? 'YOU' : car.name}`, 1080, y);
    });

    // Sound / pause hints.
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '700 12.5px Arial, sans-serif';
    ctx.fillText(ui.muted ? 'M: sound off' : 'M: sound on', 20, 706);
    ctx.textAlign = 'right';
    ctx.fillText('P: pause · R: restart', 1262, 706);
    ctx.textAlign = 'left';
  }

  function drawMinimap(state) {
    const track = state.track;
    const x = 1046;
    const y = 16;
    const w = 216;
    const h = 168;
    panel(ctx, x, y, w, h);
    const b = track.bounds;
    const scale = Math.min((w - 26) / (b.maxX - b.minX), (h - 26) / (b.maxY - b.minY));
    const cx = x + w / 2;
    const cy = y + h / 2;
    const mx = (wx) => cx + (wx - (b.minX + b.maxX) / 2) * scale;
    const my = (wy) => cy + (wy - (b.minY + b.maxY) / 2) * scale;
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    track.samples.forEach((s, i) => {
      if (i === 0) ctx.moveTo(mx(s.x), my(s.y)); else ctx.lineTo(mx(s.x), my(s.y));
    });
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(20,24,31,0.85)';
    ctx.lineWidth = 2.4;
    ctx.stroke();
    // Start tick.
    const s0 = track.samples[0];
    ctx.fillStyle = '#ffd23f';
    ctx.fillRect(mx(s0.x) - 3, my(s0.y) - 3, 6, 6);
    for (const car of state.cars) {
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.arc(mx(car.x), my(car.y), car.isPlayer ? 5.5 : 4.2, 0, Math.PI * 2);
      ctx.fill();
      if (car.isPlayer) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.font = '900 11px Arial, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('TRACK MAP', x + 12, y + 18);
  }

  function drawSpeedometer(state) {
    const player = state.player;
    const kmh = Math.round(Math.abs(player.fwdSpeed) * 0.62);
    const cx = 1148;
    const cy = 598;
    const r = 88;
    panel(ctx, cx - r - 14, cy - r - 14, (r + 14) * 2, (r + 14) * 2);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10,14,22,0.9)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 2;
    ctx.stroke();
    const a0 = Math.PI * 0.75;
    const a1 = Math.PI * 2.25;
    const maxKmh = 360;
    // Coloured arc.
    ctx.beginPath();
    ctx.arc(cx, cy, r - 12, a0, a0 + (a1 - a0) * clamp(kmh / maxKmh, 0, 1));
    ctx.strokeStyle = player.boosting ? '#2ee6ff' : kmh > 280 ? '#e33f2e' : '#ffd23f';
    ctx.lineWidth = 7;
    ctx.stroke();
    // Ticks + numbers.
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 12px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let v = 0; v <= maxKmh; v += 40) {
      const a = a0 + (a1 - a0) * (v / maxKmh);
      const x1 = cx + Math.cos(a) * (r - 20);
      const y1 = cy + Math.sin(a) * (r - 20);
      const x2 = cx + Math.cos(a) * (r - 28);
      const y2 = cy + Math.sin(a) * (r - 28);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (v % 80 === 0) ctx.fillText(String(v), cx + Math.cos(a) * (r - 42), cy + Math.sin(a) * (r - 42));
    }
    // Needle.
    const na = a0 + (a1 - a0) * clamp(kmh / maxKmh, 0, 1);
    ctx.strokeStyle = '#ff2a1e';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(na) * 12, cy - Math.sin(na) * 12);
    ctx.lineTo(cx + Math.cos(na) * (r - 24), cy + Math.sin(na) * (r - 24));
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(cx, cy, 7, 0, Math.PI * 2); ctx.fill();
    // Digital readout.
    ctx.font = '900 30px Arial, sans-serif';
    ctx.fillText(String(kmh), cx, cy + 38);
    ctx.font = '700 12px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('km/h', cx, cy + 58);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
  }

  function drawNitroBar(state) {
    const player = state.player;
    const x = 18;
    const y = 636;
    const w = 300;
    const h = 30;
    panel(ctx, x, y, w, h + 26);
    ctx.fillStyle = '#2ee6ff';
    ctx.font = '900 14px Arial, sans-serif';
    ctx.fillText('⚡ NITRO — SHIFT / E', x + 14, y + 20);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    roundRect(ctx, x + 14, y + 28, w - 28, 14, 7);
    ctx.fill();
    const fillW = (w - 28) * clamp(player.nitro, 0, 1);
    if (fillW > 2) {
      const grad = ctx.createLinearGradient(x + 14, 0, x + 14 + fillW, 0);
      grad.addColorStop(0, '#2f7df6');
      grad.addColorStop(1, '#2ee6ff');
      ctx.fillStyle = grad;
      roundRect(ctx, x + 14, y + 28, fillW, 14, 7);
      ctx.fill();
    }
    if (player.nitro >= 0.99) {
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 12px Arial, sans-serif';
      ctx.fillText('FULL!', x + w - 58, y + 20);
    }
  }

  function drawCountdown(state) {
    const stage = state.countdownStage;
    const cx = VIEW_W / 2;
    panel(ctx, cx - 120, 92, 240, 92);
    for (let i = 0; i < 3; i++) {
      const lit = stage <= 2 - i + 1 && stage >= 1 ? (3 - stage) > i : false;
      const on = stage >= 1 && i < 4 - stage;
      ctx.beginPath();
      ctx.arc(cx - 56 + i * 56, 128, 20, 0, Math.PI * 2);
      ctx.fillStyle = on ? '#ff2a1e' : 'rgba(255,255,255,0.18)';
      if (on) { ctx.shadowColor = '#ff2a1e'; ctx.shadowBlur = 18; }
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 2;
      ctx.stroke();
      void lit;
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 24px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(stage === 0 ? 'GO!' : `READY… ${stage}`, cx, 172);
    ctx.textAlign = 'left';
  }

  function drawBanner(state) {
    const a = clamp(state.bannerT / 0.4, 0, 1);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.textAlign = 'center';
    ctx.font = '900 56px Arial, sans-serif';
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(8,12,20,0.85)';
    ctx.strokeText(state.banner.text, VIEW_W / 2, 210);
    ctx.fillStyle = state.banner.text === 'GO!' ? '#37e08b' : '#ffd23f';
    ctx.fillText(state.banner.text, VIEW_W / 2, 210);
    if (state.banner.sub) {
      ctx.font = '800 22px Arial, sans-serif';
      ctx.lineWidth = 6;
      ctx.strokeText(state.banner.sub, VIEW_W / 2, 244);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(state.banner.sub, VIEW_W / 2, 244);
    }
    ctx.restore();
    ctx.textAlign = 'left';
  }

  function drawWrongWay(state) {
    if (Math.floor(state.time * 3) % 2 === 0) return;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '900 40px Arial, sans-serif';
    ctx.lineWidth = 9;
    ctx.strokeStyle = 'rgba(8,12,20,0.85)';
    ctx.strokeText('⚠ WRONG WAY ⚠', VIEW_W / 2, 320);
    ctx.fillStyle = '#ff2a1e';
    ctx.fillText('⚠ WRONG WAY ⚠', VIEW_W / 2, 320);
    ctx.restore();
    ctx.textAlign = 'left';
  }

  function drawPaused() {
    ctx.fillStyle = 'rgba(5,8,14,0.62)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    panel(ctx, 440, 280, 400, 160);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 44px Arial, sans-serif';
    ctx.fillText('PAUSED', 640, 348);
    ctx.font = '700 18px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText('P / Esc — resume · R — restart · Q — title', 640, 392);
    ctx.textAlign = 'left';
  }

  // ------------------------------------------------------------ title screen

  function drawTrackMini(ctx2, trackDef, x, y, w, h, stroke) {
    // Cheap outline from control points (scaled like buildTrack does).
    const cxp = trackDef.points.reduce((a, p) => a + p.x, 0) / trackDef.points.length;
    const cyp = trackDef.points.reduce((a, p) => a + p.y, 0) / trackDef.points.length;
    const pts = trackDef.points.map((p) => ({ x: cxp + (p.x - cxp) * 1.34, y: cyp + (p.y - cyp) * 1.34 }));
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    const scale = Math.min((w - 16) / (maxX - minX), (h - 16) / (maxY - minY));
    const mx = (wx) => x + w / 2 + (wx - (minX + maxX) / 2) * scale;
    const my = (wy) => y + h / 2 + (wy - (minY + maxY) / 2) * scale;
    ctx2.strokeStyle = stroke;
    ctx2.lineWidth = 7;
    ctx2.lineJoin = 'round';
    ctx2.beginPath();
    pts.forEach((p, i) => { if (i === 0) ctx2.moveTo(mx(p.x), my(p.y)); else ctx2.lineTo(mx(p.x), my(p.y)); });
    ctx2.closePath();
    ctx2.stroke();
    ctx2.fillStyle = '#ffd23f';
    ctx2.fillRect(mx(pts[0].x) - 3, my(pts[0].y) - 3, 6, 6);
  }

  function drawCheckerStrip(x, y, w, h) {
    const cell = h / 2;
    for (let i = 0; i * cell < w; i++) {
      for (let r = 0; r < 2; r++) {
        ctx.fillStyle = (i + r) % 2 === 0 ? '#f5f5f5' : '#14181f';
        ctx.fillRect(x + i * cell, y + r * cell, cell, cell);
      }
    }
  }

  function drawTitle(ui) {
    const theme = ui.tracks[ui.trackIndex].theme;
    const th = THEMES[theme];
    // Backdrop: theme-tinted gradient + faint giant track outline.
    const grad = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    if (theme === 'harbor') { grad.addColorStop(0, '#7ec8f7'); grad.addColorStop(0.55, '#cdeffd'); grad.addColorStop(1, '#57a75a'); }
    else if (theme === 'canyon') { grad.addColorStop(0, '#f7a54d'); grad.addColorStop(0.55, '#f9c784'); grad.addColorStop(1, '#c98a4b'); }
    else { grad.addColorStop(0, '#0a0e24'); grad.addColorStop(0.6, '#141a3a'); grad.addColorStop(1, '#1d1030'); }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.save();
    ctx.globalAlpha = 0.16;
    drawTrackMini(ctx, ui.tracks[ui.trackIndex], 240, 90, 800, 560, theme === 'neon' ? '#2ee6ff' : '#ffffff');
    ctx.restore();

    // Title block.
    drawCheckerStrip(0, 0, VIEW_W, 16);
    ctx.textAlign = 'center';
    ctx.font = '900 64px Arial, sans-serif';
    ctx.lineWidth = 12;
    ctx.strokeStyle = 'rgba(8,12,20,0.8)';
    ctx.strokeText('APEX CIRCUIT GP', 640, 92);
    const tgrad = ctx.createLinearGradient(0, 40, 0, 95);
    tgrad.addColorStop(0, '#ffe259');
    tgrad.addColorStop(1, '#ff7518');
    ctx.fillStyle = tgrad;
    ctx.fillText('APEX CIRCUIT GP', 640, 92);
    ctx.font = '800 20px Arial, sans-serif';
    ctx.fillStyle = theme === 'neon' ? '#cfe9ff' : '#17301f';
    ctx.fillText('3 tracks · 3 cars · 3 laps · 6 racers — beat the field to the flag!', 640, 126);
    ctx.font = '700 15px Arial, sans-serif';
    ctx.fillStyle = theme === 'neon' ? 'rgba(207,233,255,0.75)' : 'rgba(23,48,31,0.8)';
    ctx.fillText('← → choose track · ↑ ↓ choose car · ENTER or click START', 640, 152);
    ctx.textAlign = 'left';

    // Track cards.
    ui.tracks.forEach((def, i) => {
      const r = LAYOUT.trackCards[i];
      const sel = i === ui.trackIndex;
      panel(ctx, r.x, r.y, r.w, r.h, sel ? 'rgba(10,16,26,0.9)' : 'rgba(10,16,26,0.66)');
      if (sel) {
        ctx.strokeStyle = '#ffd23f';
        ctx.lineWidth = 3.5;
        roundRect(ctx, r.x, r.y, r.w, r.h, 12);
        ctx.stroke();
      }
      drawTrackMini(ctx, def, r.x + 14, r.y + 30, 150, 110, THEMES[def.theme].kerbA === '#ff3fd4' ? '#2ee6ff' : '#f5f5f5');
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 21px Arial, sans-serif';
      ctx.fillText(def.name.toUpperCase(), r.x + 176, r.y + 52);
      ctx.font = '700 13.5px Arial, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      wrapText(def.blurb, r.x + 176, r.y + 76, 158, 17);
      ctx.fillStyle = '#ffd23f';
      ctx.font = '900 14px Arial, sans-serif';
      ctx.fillText('DIFFICULTY ' + '●'.repeat(def.difficulty) + '○'.repeat(3 - def.difficulty), r.x + 176, r.y + 140);
      const best = ui.bestLaps[def.id];
      ctx.fillStyle = '#37e08b';
      ctx.font = '800 13.5px Arial, sans-serif';
      ctx.fillText(best ? `BEST LAP ${formatTime(best)}` : 'NO LAP YET', r.x + 18, r.y + r.h - 12);
    });

    // Car cards.
    CARS.forEach((car, i) => {
      const r = LAYOUT.carCards[i];
      const sel = i === ui.carIndex;
      panel(ctx, r.x, r.y, r.w, r.h, sel ? 'rgba(10,16,26,0.9)' : 'rgba(10,16,26,0.66)');
      if (sel) {
        ctx.strokeStyle = '#ffd23f';
        ctx.lineWidth = 3.5;
        roundRect(ctx, r.x, r.y, r.w, r.h, 12);
        ctx.stroke();
      }
      ctx.save();
      ctx.translate(r.x + 92, r.y + 62);
      ctx.rotate(-0.32);
      drawCarShape(ctx, car, 2.1, {});
      ctx.restore();
      ctx.fillStyle = '#ffffff';
      ctx.font = '900 21px Arial, sans-serif';
      ctx.fillText(car.name.toUpperCase(), r.x + 176, r.y + 40);
      ctx.font = '700 12.5px Arial, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      wrapText(car.blurb, r.x + 176, r.y + 60, 160, 16);
      const bars = [['SPEED', car.stats.speed, '#e33f2e'], ['GRIP', car.stats.grip, '#37e08b'], ['BOOST', car.stats.boost, '#2ee6ff']];
      bars.forEach(([label, v, col], bi) => {
        const by = r.y + 96 + bi * 19;
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.font = '900 11.5px Arial, sans-serif';
        ctx.fillText(label, r.x + 176, by + 4);
        ctx.fillStyle = 'rgba(255,255,255,0.16)';
        roundRect(ctx, r.x + 232, by - 6, 100, 11, 5);
        ctx.fill();
        ctx.fillStyle = col;
        roundRect(ctx, r.x + 232, by - 6, 100 * v, 11, 5);
        ctx.fill();
      });
    });

    // Start button + controls line.
    const sb = LAYOUT.startButton;
    const pulse = 0.9 + Math.sin(ui.time * 4) * 0.1;
    ctx.fillStyle = '#e33f2e';
    roundRect(ctx, sb.x, sb.y, sb.w, sb.h, 14);
    ctx.fill();
    ctx.strokeStyle = `rgba(255,210,63,${pulse.toFixed(3)})`;
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 27px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🏁 START RACE', sb.x + sb.w / 2, sb.y + 39);
    ctx.font = '700 14.5px Arial, sans-serif';
    ctx.fillStyle = theme === 'neon' ? 'rgba(207,233,255,0.85)' : 'rgba(23,48,31,0.9)';
    ctx.fillText('WASD / arrows drive · SPACE drift · SHIFT nitro · P pause · M mute · mouse hold steers', 640, 690);
    ctx.textAlign = 'left';
    drawCheckerStrip(0, VIEW_H - 16, VIEW_W, 16);
  }

  function wrapText(text, x, y, maxW, lineH) {
    const words = text.split(' ');
    let line = '';
    let ly = y;
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxW && line) {
        ctx.fillText(line, x, ly);
        line = word;
        ly += lineH;
      } else line = test;
    }
    if (line) ctx.fillText(line, x, ly);
  }

  // ------------------------------------------------------------ results

  function drawResults(state, ui) {
    drawRace(state, { ...ui, paused: false });
    ctx.fillStyle = 'rgba(5,8,14,0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const results = state.results || [];
    const playerRow = results.find((r) => r.isPlayer);
    panel(ctx, 290, 92, 700, 486, 'rgba(8,12,20,0.92)');
    ctx.textAlign = 'center';
    ctx.font = '900 40px Arial, sans-serif';
    ctx.fillStyle = '#ffd23f';
    ctx.fillText('RACE RESULTS', 640, 150);
    ctx.font = '800 17px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(`${state.track.def.name} · ${RACE_LAPS} laps`, 640, 178);
    if (playerRow && playerRow.position === 1) drawTrophy(640, 222);
    else if (playerRow) {
      ctx.font = '900 30px Arial, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`YOU FINISHED P${playerRow.position}`, 640, 240);
    }
    // Table header.
    const tx = 330;
    const ty = 294;
    ctx.font = '900 14px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.textAlign = 'left';
    ctx.fillText('POS', tx, ty);
    ctx.fillText('DRIVER', tx + 70, ty);
    ctx.fillText('CAR', tx + 300, ty);
    ctx.textAlign = 'right';
    ctx.fillText('TIME / GAP', tx + 560, ty);
    ctx.fillText('BEST LAP', tx + 660, ty);
    ctx.textAlign = 'left';
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.moveTo(tx, ty + 8); ctx.lineTo(tx + 660, ty + 8); ctx.stroke();
    results.forEach((r, i) => {
      const y = ty + 38 + i * 34;
      if (r.isPlayer) {
        ctx.fillStyle = 'rgba(255,210,63,0.16)';
        roundRect(ctx, tx - 10, y - 22, 680, 30, 8);
        ctx.fill();
      }
      ctx.fillStyle = r.color;
      ctx.fillRect(tx + 44, y - 13, 14, 14);
      ctx.font = r.isPlayer ? '900 19px Arial, sans-serif' : '800 18px Arial, sans-serif';
      ctx.fillStyle = r.isPlayer ? '#ffd23f' : '#ffffff';
      ctx.fillText(`P${r.position}`, tx, y);
      ctx.fillText(r.isPlayer ? 'YOU' : r.name, tx + 70, y);
      ctx.font = '700 16px Arial, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillText(r.carName, tx + 300, y);
      ctx.textAlign = 'right';
      ctx.font = '900 18px Arial, sans-serif';
      ctx.fillStyle = '#ffffff';
      const timeText = r.position === 1 && r.time ? formatTime(r.time)
        : r.isPlayer && r.time ? formatTime(r.time)
        : `+${Math.max(0, r.gap).toFixed(1)}s`;
      ctx.fillText(timeText, tx + 560, y);
      ctx.fillStyle = '#37e08b';
      ctx.fillText(formatTime(r.bestLap), tx + 660, y);
      ctx.textAlign = 'left';
    });
    if (playerRow) {
      ctx.textAlign = 'center';
      ctx.font = '800 17px Arial, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(`Your time ${formatTime(playerRow.time)} · best lap ${formatTime(playerRow.bestLap)}`, 640, 540);
      ctx.textAlign = 'left';
    }
    const ab = LAYOUT.againButton;
    ctx.fillStyle = '#e33f2e';
    roundRect(ctx, ab.x, ab.y, ab.w, ab.h, 14);
    ctx.fill();
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.font = '900 23px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ENTER — RACE AGAIN', ab.x + ab.w / 2, ab.y + 36);
    ctx.font = '700 14.5px Arial, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fillText('ESC — back to title', 640, 684);
    ctx.textAlign = 'left';
  }

  function drawTrophy(cx, cy) {
    ctx.save();
    ctx.translate(cx, cy);
    const gold = ctx.createLinearGradient(0, -34, 0, 30);
    gold.addColorStop(0, '#ffe259');
    gold.addColorStop(1, '#e8a00c');
    ctx.fillStyle = gold;
    ctx.beginPath();
    ctx.moveTo(-24, -30);
    ctx.lineTo(24, -30);
    ctx.quadraticCurveTo(24, 2, 8, 10);
    ctx.lineTo(6, 20);
    ctx.lineTo(-6, 20);
    ctx.lineTo(-8, 10);
    ctx.quadraticCurveTo(-24, 2, -24, -30);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#9a6a00';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(-28, -18, 10, Math.PI * 0.5, Math.PI * 1.6);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(28, -18, 10, Math.PI * 1.4, Math.PI * 0.5);
    ctx.stroke();
    ctx.fillStyle = '#9a6a00';
    ctx.fillRect(-16, 20, 32, 7);
    ctx.fillStyle = '#fff3c4';
    ctx.font = '900 20px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('★', 0, -6);
    ctx.font = '900 21px Arial, sans-serif';
    ctx.fillStyle = '#ffd23f';
    ctx.fillText('VICTORY!', 0, 52);
    ctx.restore();
    ctx.textAlign = 'left';
  }

  return { drawRace, drawTitle, drawResults };
}
