// Deterministic screenshot scenes behind ?shot=title|play|night|finish.
// Each scene drives the real simulation with the AI autopilot at the wheel,
// so the captured frame is a moment a real race produces.
import { createWorld, stepWorld, aiInput, STEP } from './world.js';
import { pointAtS, kappaAhead, TRACK_DEFS } from './tracks.js';

function placeCar(state, car, s, lat, speed) {
  const p = pointAtS(state.track, s);
  car.x = p.x + p.nx * lat;
  car.y = p.y + p.ny * lat;
  car.heading = Math.atan2(p.ty, p.tx);
  car.vx = p.tx * speed;
  car.vy = p.ty * speed;
  car.speed = speed;
  car.fwdSpeed = speed;
  car.s = s;
  car.prevS = s;
  car.lat = lat;
  car.sampleIndex = p.index;
}

/** Step the world with the autopilot driving the player until `done` or the cap. */
function drive(state, done, capSeconds, pace) {
  const cap = Math.floor(capSeconds / STEP);
  for (let i = 0; i < cap; i++) {
    const input = aiInput(state, state.player, pace || 1.02);
    stepWorld(state, STEP, input);
    if (done(state)) return true;
  }
  return false;
}

export function stageShot(name, seed) {
  if (name === 'title') {
    return { screen: 'title', trackIndex: 0, carIndex: 0, state: null };
  }
  if (name === 'night') {
    const state = createWorld(TRACK_DEFS[2], 1, seed);
    // Run until the player reaches a tight bend at speed, then drift it.
    drive(state, (st) => st.phase === 'racing' && st.player.speed > 335 && kappaAhead(st.track, st.player.s, 120) > 0.0045 && st.raceTime > 15, 60, 1.02);
    const rival = state.cars[1];
    placeCar(state, rival, state.player.s - 115, state.player.lat + 56, state.player.speed * 0.94);
    rival.progress = state.player.progress - 115;
    const rival2 = state.cars[3];
    placeCar(state, rival2, state.player.s + 150, state.player.lat - 44, state.player.speed * 0.97);
    rival2.progress = state.player.progress + 150;
    for (let i = 0; i < 14; i++) {
      const input = aiInput(state, state.player, 1.02);
      input.handbrake = true;
      input.steer = Math.sign(input.steer || 1) * Math.min(1, Math.abs(input.steer) + 0.45);
      input.throttle = 1;
      stepWorld(state, STEP, input);
    }
    return { screen: 'race', state };
  }
  if (name === 'finish') {
    const state = createWorld(TRACK_DEFS[0], 1, seed);
    drive(state, (st) => st.phase === 'finished', 240, 1.09);
    return { screen: 'results', state };
  }
  // play (default): Harbor Loop, lap 2, closing on the start/finish line
  // with the pack around and nitro burning.
  const state = createWorld(TRACK_DEFS[0], 0, seed);
  const L = state.track.length;
  drive(state, (st) => st.player.lap === 2 && st.player.s > L * 0.962 && st.player.s < L * 0.992, 90, 1.02);
  const player = state.player;
  // Stage a close pack around the player for the cover frame.
  const offsets = [-95, -190, 90, -285, 200];
  const lats = [-48, 46, -32, 26, 58];
  state.cars.forEach((car, i) => {
    if (car.isPlayer) return;
    const s = player.s + offsets[i - 1];
    placeCar(state, car, s, lats[i - 1], Math.max(240, player.speed * 0.96));
    car.progress = player.progress + offsets[i - 1];
    car.lap = player.lap;
    car.nextGate = player.nextGate;
  });
  player.nitro = 0.85;
  for (let i = 0; i < 26; i++) {
    const input = aiInput(state, player, 1.02);
    input.nitro = true;
    input.throttle = 1;
    stepWorld(state, STEP, input);
  }
  return { screen: 'race', state };
}
