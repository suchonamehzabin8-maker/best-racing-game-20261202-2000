[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/suchonamehzabin8-maker/best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/suchonamehzabin8-maker/best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

# Apex Circuit GP

A complete top-down circuit racer in the browser: three themed tracks, three
cars with different characters, five AI rivals, three laps, and a finish line
that means something. Built with plain canvas and WebAudio — no libraries, no
assets, no network. It plays fully offline.

## The racing

- **3 tracks**, each a closed circuit with red/white kerbs, a checkered
  start/finish line under a gantry, and a live minimap so the circuit shape is
  always readable:
  - **Harbor Loop** — wide and flowing past the marina, boats and a packed
    grandstand.
  - **Canyon Ridge** — sunset hairpins between rocks and cacti. Brake early.
  - **Neon Bay** — tight night streets with glowing kerbs, neon signs and
    headlight cones.
- **3 cars** with Speed / Grip / Boost stat bars: the balanced **Falcon GT**,
  the flat-out but loose **Viper X**, and the glue-footed **Lynx Grip**.
- **5 AI rivals** (Mara, Kenji, Lena, Omar, Iris) who follow the racing line,
  brake for corners, avoid each other and fight back with mild rubber-banding.
- **Real race structure**: grid start with 3-2-1-GO lights, 4 checkpoint gates
  per lap so shortcuts don't count, live position P1–P6, lap counter, current /
  last / best lap times, wrong-way warning, a FINAL LAP banner, and a results
  screen with standings, gaps and a trophy for the win.
- **Driving feel**: grip-limited cornering that rewards braking early, a
  handbrake drift with slip angle, persistent skid marks and tire smoke, a
  nitro meter filled by clean cornering and drifting, off-track runoff that
  slows you down with dust, kerb rumble, barrier scrapes with sparks, and
  car-to-car bumps.
- **HUD**: big LAP counter, position, race clock, lap-times panel, standings,
  a dial speedometer with digital km/h, nitro bar and the track minimap.
- **Sound**: fully synthesized WebAudio — engine pitch tied to speed, skid
  hiss, checkpoint chimes, countdown beeps, lap jingles and a finish fanfare.

## How to play

Pick a track (← →) and a car (↑ ↓), then press ENTER or click START RACE.
Wait for the green light, then race 3 laps. Pass every glowing checkpoint gate
in order — cutting across the infield won't count. Fill the nitro meter by
drifting and cornering cleanly, spend it on the straights, and beat all five
rivals to the flag. Your best lap per track is remembered between visits.

## Controls

| Input | Action |
| --- | --- |
| W / ↑ | Accelerate |
| S / ↓ | Brake / reverse |
| A D / ← → | Steer |
| SPACE | Handbrake (drift) |
| SHIFT / E | Nitro boost |
| P / Esc | Pause / resume |
| R | Restart race |
| M | Mute / unmute |
| Mouse hold | Accelerate and steer toward the pointer |
| Mouse click | Menus and buttons |

## Run it

Serve the `game/` folder with any static file server and open it in a desktop
browser, for example:

```sh
cd game
python3 -m http.server 8080
# open http://localhost:8080
```

Add `?seed=N` for a deterministic race, or `?shot=title|play|night|finish`
(with `&seed=N`) to stage the screenshot scenes.

To produce the make.fun hand-in (copies `game/` and `screenshots/` to the
output directory and writes `dossier.json`):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

- `main.ts` — the hand-in program (Node 22+, standard library only).
- `vendor/makefun-game.ts` — make.fun's dossier library, copied byte-identical.
- `game/index.html`, `game/style.css` — the page shell.
- `game/src/tracks.js` — track definitions, spline geometry, cars and rivals.
- `game/src/world.js` — DOM-free race simulation: physics, AI, checkpoints,
  laps, positions, particles. Deterministic per seed; testable in Node.
- `game/src/render.js` — canvas rendering: pre-rendered circuits, cars, HUD,
  title and results screens.
- `game/src/input.js` — keyboard and mouse input.
- `game/src/audio.js` — synthesized WebAudio sound.
- `game/src/shots.js` — deterministic screenshot scenes.
- `game/src/main.js` — boot, screens and the fixed-step loop.
- `screenshots/` — four real renders of the game (1280×720).

## License

MIT — see [LICENSE](LICENSE).
