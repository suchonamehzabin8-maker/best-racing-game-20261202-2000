// Apex Circuit GP — boot, screens and the fixed-step game loop.
// Screens: title (track/car select) -> race (countdown, 3 laps) -> results.
// ?seed=N makes a race deterministic; ?shot=title|play|night|finish stages a
// screenshot scene and sets window.__shotReady when painted.
import { createWorld, stepWorld, STEP } from './world.js';
import { TRACK_DEFS } from './tracks.js';
import { createRenderer, LAYOUT, VIEW_W, VIEW_H } from './render.js';
import { createInput, inRect, ACT } from './input.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const renderer = createRenderer(canvas);

const BEST_PREFIX = 'apex-circuit-gp-best-';

function readBestLaps() {
  const out = {};
  for (const def of TRACK_DEFS) {
    try {
      const v = Number.parseFloat(window.localStorage.getItem(BEST_PREFIX + def.id) ?? '');
      out[def.id] = Number.isFinite(v) && v > 0 ? v : 0;
    } catch {
      out[def.id] = 0;
    }
  }
  return out;
}

function saveBestLap(trackId, lap) {
  try {
    window.localStorage.setItem(BEST_PREFIX + trackId, String(lap));
  } catch {
    // Storage may be unavailable (private windows); the best lap just won't persist.
  }
}

function announce(message) {
  status.textContent = message;
}

function runShot(name) {
  document.body.classList.add('shot');
  const scene = stageShot(name, seed);
  const ui = {
    tracks: TRACK_DEFS, trackIndex: scene.trackIndex || 0, carIndex: scene.carIndex || 0,
    bestLaps: { harbor: 24.6, canyon: 0, neon: 0 }, time: 1.2, paused: false, muted: false,
  };
  let painted = 0;
  function paint() {
    if (scene.screen === 'title') renderer.drawTitle(ui);
    else if (scene.screen === 'results') renderer.drawResults(scene.state, ui);
    else renderer.drawRace(scene.state, ui);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  const input = createInput(canvas, VIEW_W, VIEW_H);
  const audio = createAudio();
  let screen = 'title'; // title | race | results
  let trackIndex = 0;
  let carIndex = 0;
  let state = null;
  let paused = false;
  let bestLaps = readBestLaps();
  let accumulator = 0;
  let last = performance.now();
  let elapsed = 0;
  let wasBoosting = false;
  let resultsAnnounced = false;

  function startRace() {
    state = createWorld(TRACK_DEFS[trackIndex], carIndex, seed + Math.floor(elapsed * 1000));
    screen = 'race';
    paused = false;
    resultsAnnounced = false;
    accumulator = 0;
    audio.unlock();
    announce(`Race starting on ${TRACK_DEFS[trackIndex].name}. Watch the lights.`);
  }

  function toTitle() {
    screen = 'title';
    state = null;
    paused = false;
    audio.silence();
    announce('Apex Circuit GP. Choose a track and car, then start the race.');
  }

  function handleTitleActions(actions, click) {
    if (actions & ACT.left) { trackIndex = (trackIndex + TRACK_DEFS.length - 1) % TRACK_DEFS.length; audio.click(); }
    if (actions & ACT.right) { trackIndex = (trackIndex + 1) % TRACK_DEFS.length; audio.click(); }
    if (actions & ACT.up) { carIndex = (carIndex + 2) % 3; audio.click(); }
    if (actions & ACT.down) { carIndex = (carIndex + 1) % 3; audio.click(); }
    if (click) {
      LAYOUT.trackCards.forEach((r, i) => { if (inRect(click, r)) { trackIndex = i; audio.click(); } });
      LAYOUT.carCards.forEach((r, i) => { if (inRect(click, r)) { carIndex = i; audio.click(); } });
      if (inRect(click, LAYOUT.startButton)) { startRace(); return; }
    }
    if (actions & ACT.confirm) startRace();
  }

  function handleRaceActions(actions, click) {
    void click;
    if (actions & ACT.pause) {
      paused = !paused;
      announce(paused ? 'Paused.' : 'Racing.');
      if (paused) audio.silence();
    }
    if (actions & ACT.restart) startRace();
    if (actions & ACT.quit && paused) toTitle();
  }

  function handleResultsActions(actions, click) {
    if (actions & ACT.confirm || (click && inRect(click, LAYOUT.againButton))) startRace();
    else if (actions & ACT.pause) toTitle();
  }

  function onEvents(events) {
    for (const e of events) {
      if (e.type === 'countBeep') audio.beep();
      else if (e.type === 'go') { audio.go(); announce('Go!'); }
      else if (e.type === 'checkpoint' && e.isPlayer) audio.checkpoint();
      else if (e.type === 'lap' && e.isPlayer) {
        audio.lap();
        announce(`Lap ${e.lap} of 3.`);
      } else if (e.type === 'finalLap') { audio.finalLap(); announce('Final lap!'); }
      else if (e.type === 'bump') audio.bump();
      else if (e.type === 'scrape' && e.isPlayer) audio.scrape();
      else if (e.type === 'raceOver') {
        audio.fanfare(e.position === 1);
        announce(e.position === 1 ? 'You win the race!' : `You finished P${e.position}.`);
      }
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dtReal = Math.min((now - last) / 1000, 0.25);
    last = now;
    elapsed += dtReal;
    const actions = input.takeActions();
    const click = input.takeClick();
    if (actions & ACT.mute) {
      const muted = audio.toggleMute();
      announce(muted ? 'Sound off.' : 'Sound on.');
    }
    if (click) audio.unlock();

    if (screen === 'title') {
      handleTitleActions(actions, click);
      renderer.drawTitle({ tracks: TRACK_DEFS, trackIndex, carIndex, bestLaps, time: elapsed, paused: false, muted: audio.muted });
      return;
    }
    if (screen === 'results') {
      handleResultsActions(actions, click);
      if (screen === 'results') renderer.drawResults(state, { tracks: TRACK_DEFS, trackIndex, carIndex, bestLaps, time: elapsed, paused: false, muted: audio.muted });
      return;
    }

    // Race screen.
    handleRaceActions(actions, click);
    if (screen !== 'race') return;
    if (!paused) {
      accumulator += dtReal;
      const drive = input.driveInput();
      while (accumulator >= STEP && screen === 'race') {
        const events = stepWorld(state, STEP, drive);
        onEvents(events);
        accumulator -= STEP;
        if (state.phase === 'finished' && !resultsAnnounced) {
          resultsAnnounced = true;
          const best = state.player.bestLap;
          const trackId = TRACK_DEFS[trackIndex].id;
          if (best > 0 && (bestLaps[trackId] === 0 || best < bestLaps[trackId])) {
            bestLaps[trackId] = best;
            saveBestLap(trackId, best);
          }
          screen = 'results';
        }
      }
      if (state.player.boosting && !wasBoosting) audio.nitro();
      wasBoosting = state.player.boosting;
      audio.update(state.player, state.phase === 'racing');
    }
    if (screen === 'race') {
      renderer.drawRace(state, { tracks: TRACK_DEFS, trackIndex, carIndex, bestLaps, time: elapsed, paused, muted: audio.muted });
    } else if (screen === 'results') {
      renderer.drawResults(state, { tracks: TRACK_DEFS, trackIndex, carIndex, bestLaps, time: elapsed, paused: false, muted: audio.muted });
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === 'race' && !paused) {
      paused = true;
      audio.silence();
      announce('Paused.');
    }
  });

  announce('Apex Circuit GP. Choose a track and car, then start the race.');
  requestAnimationFrame(frame);
}

if (shotName) runShot(shotName);
else runGame();
