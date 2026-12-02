// Race simulation for Apex Circuit GP: car physics, AI drivers, checkpoints,
// laps, positions, particles and skid marks. DOM-free and deterministic for a
// given seed, so Node tests can drive whole races headlessly.
import { buildTrack, clamp, indexAtS, kappaAhead, locate, pointAtS, CARS, RIVALS } from './tracks.js';

export const STEP = 1 / 60;
export const RACE_LAPS = 3;
export const GATE_FRACTIONS = [0, 0.25, 0.5, 0.75];
const KERB_W = 16;
const RUNOFF = 84; // px of runoff beyond the kerb before the barrier
const CAR_R = 17; // collision radius
const COUNTDOWN = 3.6;

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function makeCar(spec, isPlayer, rng) {
  return {
    name: spec.name,
    isPlayer,
    carIndex: spec.carIndex,
    color: spec.color, accent: spec.accent, dark: spec.dark, number: spec.number,
    skill: spec.skill, aggression: spec.aggression,
    lineOffset: (rng() - 0.5) * 44,
    x: 0, y: 0, vx: 0, vy: 0, heading: 0,
    steerVis: 0, throttleVis: 0, braking: false, boosting: false, drifting: false,
    speed: 0, fwdSpeed: 0, latSpeed: 0,
    sampleIndex: 0, s: 0, lat: 0, progress: 0, prevS: 0,
    lap: 1, nextGate: 1, lapStart: 0, lastLap: 0, bestLap: 0, curLap: 0,
    finished: false, finishTime: 0, position: 6,
    nitro: 0.35, scrapeCool: 0, bumpCool: 0, cleanTime: 0,
    wrongWay: false, offTrack: false, onKerb: false,
    avgSpeed: 200, skidL: null, skidR: null,
    input: { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false },
  };
}

export function createWorld(trackDef, playerCarIndex, seed) {
  const rng = mulberry32(seed);
  const track = buildTrack(trackDef);
  const L = track.length;

  const playerSpec = CARS[playerCarIndex];
  const cars = [];
  cars.push(makeCar({
    name: 'YOU', carIndex: playerCarIndex,
    color: playerSpec.color, accent: playerSpec.accent, dark: playerSpec.dark, number: playerSpec.number,
    skill: 1, aggression: 0.5,
  }, true, rng));
  for (const r of RIVALS) {
    cars.push(makeCar({
      name: r.name, carIndex: r.car, color: r.color, accent: r.accent, dark: r.dark, number: r.number,
      skill: r.skill, aggression: r.aggression,
    }, false, rng));
  }

  const state = {
    track, cars, player: cars[0],
    phase: 'countdown', // countdown | racing | finished
    countdownT: COUNTDOWN, countdownStage: 3,
    time: 0, raceTime: 0,
    events: [],
    particles: [], skids: [],
    banner: null, bannerT: 0,
    playerPosition: 6,
    results: null,
    rng,
  };

  // Grid: two columns behind the start line; the player starts 4th.
  const gridOrder = [1, 2, 3, 0, 4, 5]; // indexes into cars, pole first
  gridOrder.forEach((carIdx, slot) => {
    const car = cars[carIdx];
    const row = Math.floor(slot / 2);
    const col = slot % 2;
    const s = -46 - row * 62;
    const lat = (col === 0 ? -1 : 1) * track.halfW * 0.42;
    const p = pointAtS(track, s);
    car.x = p.x + p.nx * lat;
    car.y = p.y + p.ny * lat;
    car.heading = Math.atan2(p.ty, p.tx);
    const loc = locate(track, car.x, car.y, indexAtS(track, s));
    car.sampleIndex = loc.index;
    car.s = loc.s; car.prevS = loc.s; car.lat = loc.lat;
    car.progress = s; // negative: behind the line
    car.lap = 1; car.nextGate = 1; car.lapStart = 0;
  });
  updatePositions(state);
  return state;
}

function carSpec(car) { return CARS[car.carIndex]; }

function emit(state, type, car, extra) {
  state.events.push({ type, car: car ? car.name : '', isPlayer: !!(car && car.isPlayer), ...extra });
}

function setBanner(state, text, sub, seconds) {
  state.banner = { text, sub: sub || '' };
  state.bannerT = seconds || 2.2;
}

// ------------------------------------------------------------------ AI brain

/**
 * The AI controller: pure-pursuit steering toward a point on the racing line,
 * braking for the tightest corner within braking distance. Used for the five
 * rivals and (in tests and screenshots) as the player's autopilot.
 * `pace` scales target speeds (rubber-banding / shot staging).
 */
export function aiInput(state, car, pace) {
  const track = state.track;
  const spec = carSpec(car);
  const speed = car.speed;
  const look = clamp(speed * 0.62 + 70, 90, 430);
  const targetS = car.s + look;
  const tp = pointAtS(track, targetS);
  let offset = tp.line + car.lineOffset * 0.6;
  // Avoidance: shift away from a car just ahead in our lane, and if we are
  // boxed in behind a slower car, match its speed instead of ramming it.
  let followCap = Infinity;
  for (const other of state.cars) {
    if (other === car) continue;
    const dx = other.x - car.x;
    const dy = other.y - car.y;
    const d2 = dx * dx + dy * dy;
    if (d2 < 180 * 180) {
      const ahead = dx * Math.cos(car.heading) + dy * Math.sin(car.heading);
      if (ahead > 0) {
        const side = dx * -Math.sin(car.heading) + dy * Math.cos(car.heading);
        offset += (side > 0 ? -1 : 1) * 58 * (0.5 + car.aggression * 0.5);
        if (ahead < 84 && Math.abs(side) < 30) followCap = Math.min(followCap, other.speed + 10);
      }
    }
  }
  offset = clamp(offset, -track.halfW * 0.78, track.halfW * 0.78);
  const tx = tp.x + tp.nx * offset;
  const ty = tp.y + tp.ny * offset;
  const want = Math.atan2(ty - car.y, tx - car.x);
  const err = wrapAngle(want - car.heading);
  const steer = clamp(err * 2.1, -1, 1);

  // Target speed: corner speed for the tightest bend we must brake for.
  const gripLat = spec.gripLat * (0.94 + car.skill * 0.1) * pace;
  let targetSpeed = spec.topSpeed * car.skill * pace;
  const horizon = clamp(speed * speed / (2 * 480) + 130, 160, 720);
  const steps = 14;
  for (let i = 1; i <= steps; i++) {
    const d = (i / steps) * horizon;
    const kap = kappaAhead(track, car.s + d - 40, 90);
    if (kap > 1e-5) {
      const vc = Math.sqrt(gripLat / kap);
      const allowed = Math.sqrt(vc * vc + 2 * 470 * d);
      if (allowed < targetSpeed) targetSpeed = allowed;
    }
  }
  targetSpeed = clamp(targetSpeed, 120, spec.topSpeed * 1.02);
  if (followCap < targetSpeed) targetSpeed = Math.max(110, followCap);
  const input = { throttle: 0, brake: 0, steer, handbrake: false, nitro: false };
  if (speed < targetSpeed - 6) input.throttle = 1;
  else if (speed > targetSpeed + 14) input.brake = clamp((speed - targetSpeed) / 90, 0.25, 1);
  else input.throttle = 0.35;
  if (Math.abs(err) > 0.55 && speed > 200) input.brake = Math.max(input.brake, 0.5);
  // Nitro on straights when the meter is healthy.
  if (car.nitro > 0.55 && Math.abs(err) < 0.08 && kappaAhead(track, car.s, 240) < 0.0016) input.nitro = true;
  return input;
}

// ------------------------------------------------------------------ physics

function stepCar(state, car, dt, racing) {
  const track = state.track;
  const spec = carSpec(car);
  const inp = car.input;
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const rx = -fy;
  const ry = fx;
  let fwd = car.vx * fx + car.vy * fy;
  let lat = car.vx * rx + car.vy * ry;
  const speed = Math.hypot(car.vx, car.vy);

  const loc = locate(track, car.x, car.y, car.sampleIndex);
  car.sampleIndex = loc.index;
  car.lat = loc.lat;
  car.offTrack = Math.abs(loc.lat) > track.halfW + KERB_W;
  car.onKerb = !car.offTrack && Math.abs(loc.lat) > track.halfW;

  // Steering: turn rate is capped by lateral grip, so fast corners demand braking.
  const steerIn = racing ? inp.steer : 0;
  car.steerVis += (steerIn - car.steerVis) * Math.min(1, dt * 10);
  const gripLat = spec.gripLat;
  let turnRate = steerIn * 2.85 * clamp(speed / 150, 0, 1);
  const maxTurn = (gripLat * 1.12) / Math.max(speed, 60);
  if (Math.abs(turnRate) > maxTurn) turnRate = Math.sign(turnRate) * maxTurn;
  if (inp.handbrake && racing) turnRate *= 1.4;
  if (fwd < -4) turnRate = -turnRate; // steering flips in reverse
  car.heading = wrapAngle(car.heading + turnRate * dt);

  // Recompute axes after the heading change, keep the velocity vector.
  const nfx = Math.cos(car.heading);
  const nfy = Math.sin(car.heading);
  const nrx = -nfy;
  const nry = nfx;
  fwd = car.vx * nfx + car.vy * nfy;
  lat = car.vx * nrx + car.vy * nry;

  // Lateral grip kills sideways velocity; the handbrake loosens it for drifts.
  const gripRate = spec.gripRate * (inp.handbrake && racing ? 0.22 : 1) * (car.offTrack ? 0.55 : 1);
  lat *= Math.exp(-gripRate * dt);
  car.drifting = Math.abs(lat) > 52 && speed > 150;

  // Longitudinal forces.
  const boosting = racing && inp.nitro && car.nitro > 0.02 && fwd > 30;
  car.boosting = boosting;
  let top = spec.topSpeed * (boosting ? 1.27 : 1);
  if (car.offTrack) top *= 0.46;
  if (racing) {
    if (inp.throttle > 0) {
      const a = spec.accel * inp.throttle * clamp(1 - fwd / top, 0, 1.15);
      fwd += a * dt;
    }
    if (boosting) {
      fwd += spec.boostPower * dt;
      car.nitro = Math.max(0, car.nitro - 0.42 * dt);
      spawnFlames(state, car);
    }
    if (inp.brake > 0) {
      if (fwd > 6) fwd -= 540 * inp.brake * dt;
      else fwd = Math.max(-125, fwd - 190 * inp.brake * dt);
    }
    if (inp.handbrake) fwd -= fwd * 0.55 * dt;
  }
  car.braking = racing && inp.brake > 0.05 && fwd > 6;
  car.throttleVis = racing ? inp.throttle : 0;

  // Drag: gentle on asphalt, heavy off it, a rumble on the kerbs.
  const drag = car.offTrack ? 1.5 : car.onKerb ? 0.5 : 0.16;
  fwd *= Math.exp(-drag * dt);
  if (fwd > top) fwd = top + (fwd - top) * Math.exp(-2.2 * dt);

  car.vx = nfx * fwd + nrx * lat;
  car.vy = nfy * fwd + nry * lat;
  car.x += car.vx * dt;
  car.y += car.vy * dt;
  car.fwdSpeed = fwd;
  car.latSpeed = lat;
  car.speed = Math.hypot(car.vx, car.vy);

  // Barrier: clamp to the runoff edge, scrub speed, spark.
  const loc2 = locate(track, car.x, car.y, car.sampleIndex);
  car.sampleIndex = loc2.index;
  const limit = track.halfW + KERB_W + RUNOFF;
  if (Math.abs(loc2.lat) > limit) {
    const smp = track.samples[loc2.index];
    const side = Math.sign(loc2.lat);
    car.x = smp.x + smp.nx * side * limit + smp.tx * (loc2.s - smp.s);
    car.y = smp.y + smp.ny * side * limit + smp.ty * (loc2.s - smp.s);
    const vn = car.vx * smp.nx + car.vy * smp.ny;
    car.vx -= smp.nx * vn * 1.3;
    car.vy -= smp.ny * vn * 1.3;
    car.vx *= 0.8; car.vy *= 0.8;
    car.cleanTime = 0;
    if (car.scrapeCool <= 0) {
      car.scrapeCool = 0.18;
      emit(state, 'scrape', car);
      spawnSparks(state, car);
    }
  }
  car.scrapeCool = Math.max(0, car.scrapeCool - dt);
  car.bumpCool = Math.max(0, car.bumpCool - dt);
  car.cleanTime += dt;

  // Nitro economy: drifting and clean cornering fill the meter.
  if (racing && !boosting) {
    if (car.drifting) car.nitro = Math.min(1, car.nitro + 0.24 * dt);
    else if (!car.offTrack && Math.abs(steerIn) > 0.32 && car.speed > 210 && car.cleanTime > 0.8) {
      car.nitro = Math.min(1, car.nitro + 0.055 * dt);
    }
  }

  // Progress, gates, laps.
  const loc3 = locate(track, car.x, car.y, car.sampleIndex);
  car.sampleIndex = loc3.index;
  let ds = loc3.s - car.prevS;
  const L = track.length;
  if (ds > L / 2) ds -= L;
  if (ds < -L / 2) ds += L;
  car.progress += ds;
  car.prevS = loc3.s;
  car.s = loc3.s;
  car.lat = loc3.lat;
  const smp = track.samples[loc3.index];
  const along = car.vx * smp.tx + car.vy * smp.ty;
  car.wrongWay = racing && along < -45 && car.speed > 55;
  car.avgSpeed += (car.speed - car.avgSpeed) * Math.min(1, dt * 0.25);

  if (racing && !car.finished) {
    const gateS = GATE_FRACTIONS[car.nextGate] * L;
    const target = car.nextGate === 0 ? car.lap * L : (car.lap - 1) * L + gateS;
    if (car.progress >= target) {
      if (car.nextGate === 0) {
        const lapTime = state.raceTime - car.lapStart;
        car.lastLap = lapTime;
        if (car.bestLap === 0 || lapTime < car.bestLap) car.bestLap = lapTime;
        car.lapStart = state.raceTime;
        if (car.lap >= RACE_LAPS) {
          car.finished = true;
          car.finishTime = state.raceTime;
          emit(state, 'finish', car);
          if (car.isPlayer) finishRace(state);
        } else {
          car.lap += 1;
          emit(state, 'lap', car, { lap: car.lap, lapTime });
          if (car.isPlayer) {
            if (car.lap === RACE_LAPS) { setBanner(state, 'FINAL LAP', 'Bring it home!', 2.4); emit(state, 'finalLap', car); }
            else setBanner(state, `LAP ${car.lap} / ${RACE_LAPS}`, `Last lap ${formatTime(lapTime)}`, 1.8);
          }
        }
      } else {
        emit(state, 'checkpoint', car, { gate: car.nextGate });
      }
      car.nextGate = (car.nextGate + 1) % 4;
    }
  }
  car.curLap = racing ? state.raceTime - car.lapStart : 0;

  // Effects: skids, smoke, dust.
  updateEffectsForCar(state, car, dt);
}

function updateEffectsForCar(state, car, dt) {
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const rx = -fy;
  const ry = fx;
  const rearX = car.x - fx * 15;
  const rearY = car.y - fy * 15;
  const sliding = (car.drifting || (car.input.handbrake && car.speed > 120)) && state.phase === 'racing';
  const wheels = [
    { key: 'skidL', x: rearX + rx * 10, y: rearY + ry * 10 },
    { key: 'skidR', x: rearX - rx * 10, y: rearY - ry * 10 },
  ];
  for (const w of wheels) {
    if (sliding) {
      if (car[w.key]) {
        state.skids.push({ x1: car[w.key].x, y1: car[w.key].y, x2: w.x, y2: w.y, life: 1 });
        if (state.skids.length > 900) state.skids.splice(0, state.skids.length - 900);
      }
      car[w.key] = { x: w.x, y: w.y };
    } else car[w.key] = null;
  }
  const rng = state.rng;
  if (sliding && rng() < 0.75) {
    state.particles.push({
      kind: 'smoke', x: rearX + (rng() - 0.5) * 14, y: rearY + (rng() - 0.5) * 14,
      vx: -car.vx * 0.12 + (rng() - 0.5) * 30, vy: -car.vy * 0.12 + (rng() - 0.5) * 30,
      life: 0, maxLife: 0.7 + rng() * 0.5, size: 7 + rng() * 8,
    });
  }
  if (car.offTrack && car.speed > 90 && rng() < 0.6) {
    state.particles.push({
      kind: 'dust', x: rearX + (rng() - 0.5) * 18, y: rearY + (rng() - 0.5) * 18,
      vx: -car.vx * 0.18 + (rng() - 0.5) * 40, vy: -car.vy * 0.18 + (rng() - 0.5) * 40,
      life: 0, maxLife: 0.6 + rng() * 0.4, size: 6 + rng() * 9,
    });
  }
  if (state.particles.length > 420) state.particles.splice(0, state.particles.length - 420);
}

function spawnFlames(state, car) {
  const fx = Math.cos(car.heading);
  const fy = Math.sin(car.heading);
  const rng = state.rng;
  for (let i = 0; i < 2; i++) {
    state.particles.push({
      kind: 'flame',
      x: car.x - fx * 24 + (rng() - 0.5) * 6, y: car.y - fy * 24 + (rng() - 0.5) * 6,
      vx: -fx * (160 + rng() * 120) + car.vx * 0.25, vy: -fy * (160 + rng() * 120) + car.vy * 0.25,
      life: 0, maxLife: 0.16 + rng() * 0.12, size: 8 + rng() * 7,
    });
  }
}

function spawnSparks(state, car) {
  const rng = state.rng;
  for (let i = 0; i < 7; i++) {
    const a = rng() * Math.PI * 2;
    const sp = 90 + rng() * 220;
    state.particles.push({
      kind: 'spark', x: car.x, y: car.y,
      vx: Math.cos(a) * sp + car.vx * 0.3, vy: Math.sin(a) * sp + car.vy * 0.3,
      life: 0, maxLife: 0.25 + rng() * 0.25, size: 2 + rng() * 2,
    });
  }
}

function collideCars(state) {
  const cars = state.cars;
  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d2 = dx * dx + dy * dy;
      const min = CAR_R * 2;
      if (d2 >= min * min || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      const nx = dx / d;
      const ny = dy / d;
      const push = (min - d) / 2;
      a.x -= nx * push; a.y -= ny * push;
      b.x += nx * push; b.y += ny * push;
      const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rel < 0) {
        const impulse = -rel * 0.62;
        a.vx -= nx * impulse; a.vy -= ny * impulse;
        b.vx += nx * impulse; b.vy += ny * impulse;
        a.vx *= 0.94; a.vy *= 0.94;
        b.vx *= 0.94; b.vy *= 0.94;
        a.cleanTime = 0; b.cleanTime = 0;
        if (a.bumpCool <= 0 && b.bumpCool <= 0) {
          a.bumpCool = 0.3; b.bumpCool = 0.3;
          emit(state, 'bump', a.isPlayer ? a : b);
          spawnSparks(state, a);
        }
      }
    }
  }
}

function updatePositions(state) {
  const sorted = [...state.cars].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progress - a.progress;
  });
  sorted.forEach((car, i) => { car.position = i + 1; });
  state.playerPosition = state.player.position;
  return sorted;
}

function finishRace(state) {
  state.phase = 'finished';
  const player = state.player;
  const sorted = updatePositions(state);
  const winnerTime = Math.min(...state.cars.filter((c) => c.finished).map((c) => c.finishTime));
  state.results = sorted.map((car) => {
    let gap = 0;
    if (!car.finished) {
      const remaining = RACE_LAPS * state.track.length - car.progress;
      const est = state.raceTime + remaining / Math.max(car.avgSpeed, 140);
      gap = est - winnerTime;
    } else gap = car.finishTime - winnerTime;
    return {
      name: car.name, isPlayer: car.isPlayer, color: car.color, accent: car.accent, number: car.number,
      carName: CARS[car.carIndex].name, position: car.position,
      time: car.finished ? car.finishTime : 0, gap, bestLap: car.bestLap,
    };
  });
  emit(state, 'raceOver', player, { position: player.position });
}

export function formatTime(t) {
  if (!t || t <= 0) return '--:--.-';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/** Advance the whole race one fixed step. `playerInput` drives the player car. */
export function stepWorld(state, dt, playerInput) {
  state.events.length = 0;
  state.time += dt;
  if (state.bannerT > 0) state.bannerT -= dt;

  if (state.phase === 'countdown') {
    state.countdownT -= dt;
    const stage = state.countdownT > 2.4 ? 3 : state.countdownT > 1.2 ? 2 : state.countdownT > 0 ? 1 : 0;
    if (stage !== state.countdownStage) {
      state.countdownStage = stage;
      emit(state, stage === 0 ? 'go' : 'countBeep', null, { stage });
      if (stage === 0) {
        state.phase = 'racing';
        state.raceTime = 0;
        for (const car of state.cars) car.lapStart = 0;
        setBanner(state, 'GO!', '', 1.0);
      }
    }
  }
  const racing = state.phase === 'racing';
  if (racing) state.raceTime += dt;

  // Inputs.
  state.player.input = playerInput;
  for (const car of state.cars) {
    if (car.isPlayer) continue;
    // Mild rubber-banding: chase the player when far behind, ease off when far ahead.
    const gap = state.player.progress - car.progress;
    const pace = clamp(1 + gap / 9000, 0.94, 1.045);
    car.input = aiInput(state, car, pace);
  }

  for (const car of state.cars) stepCar(state, car, dt, racing);
  collideCars(state);
  updatePositions(state);

  // Particles and skids age out.
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const p = state.particles[i];
    p.life += dt;
    if (p.life >= p.maxLife) { state.particles.splice(i, 1); continue; }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vx *= Math.exp(-2.4 * dt);
    p.vy *= Math.exp(-2.4 * dt);
  }
  for (let i = state.skids.length - 1; i >= 0; i--) {
    state.skids[i].life -= dt / 14;
    if (state.skids[i].life <= 0) state.skids.splice(i, 1);
  }
  return state.events;
}
