// Apex Circuit GP — make.fun hand-in program (Node 22+, standard library only).
//
// The entry is the game/ folder beside this file: a plain static browser game
// (game/index.html plus its ES modules, no network, no libraries) with four
// JPEG screenshots in screenshots/. Running this program copies game/ and
// screenshots/ into the output directory ($MAKEFUN_OUTPUT_DIR, else /output)
// and writes dossier.json there with the vendored make.fun library — the
// summary the judge reads.
//
// The output directory itself is never removed, only emptied: in the grader
// it is a bind mount, and removing it would fail. Re-running over a previous
// hand-in therefore produces exactly the same dossier.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's caps for this bounty. Only text_max_bytes shapes the dossier
// text; the rest make this program refuse exactly what the scorer refuses.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function emptyContents(dir: string): void {
  for (const entry of readdirSync(dir)) {
    rmSync(join(dir, entry), { recursive: true, force: true });
  }
}

mkdirSync(out, { recursive: true });
emptyContents(out);
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log(`main.ts: handed in game/ + screenshots/ to ${out} and wrote dossier.json`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(refusalReport(out, err));
  process.exitCode = 1;
}

// ---- refusal reporting -----------------------------------------------------
// buildDossier stops at the first problem it meets; the report below walks
// the copied entry and lists every cap or rule it breaks, so one local run
// shows everything that needs fixing.

function refusalReport(dir: string, err: Error): string {
  const problems: string[] = [];
  const num = (v: number): string => v.toLocaleString('en-US');

  const gameDir = join(dir, 'game');
  if (!existsSync(gameDir) || !lstatSync(gameDir).isDirectory()) {
    problems.push('game/ is missing or not a directory');
  } else {
    let entries = 0;
    let bytes = 0;
    let hasIndex = false;
    const stack: string[] = [''];
    while (stack.length > 0) {
      const rel = stack.pop() as string;
      for (const e of readdirSync(rel === '' ? gameDir : join(gameDir, rel), { withFileTypes: true })) {
        const path = rel === '' ? e.name : `${rel}/${e.name}`;
        entries++;
        const pathBytes = Buffer.byteLength(path);
        if (pathBytes > (caps.game_path_max_bytes ?? 1000)) {
          problems.push(`game/${path}: path is ${num(pathBytes)} bytes (max ${num(caps.game_path_max_bytes ?? 1000)})`);
        }
        const st = lstatSync(join(gameDir, path));
        if (st.isDirectory()) stack.push(path);
        else if (st.isFile()) {
          bytes += st.size;
          if (path === 'index.html') hasIndex = true;
        } else problems.push(`game/${path}: symbolic link or special file (plain files only)`);
      }
    }
    if (!hasIndex) problems.push('game/index.html is missing');
    if (entries > (caps.game_max_files ?? Infinity)) {
      problems.push(`game/ holds ${num(entries)} files and directories (max ${num(caps.game_max_files ?? 0)})`);
    }
    if (bytes > (caps.game_max_bytes ?? Infinity)) {
      problems.push(`game/ files total ${num(bytes)} bytes (max ${num(caps.game_max_bytes ?? 0)})`);
    }
  }

  const shotsDir = join(dir, 'screenshots');
  if (!existsSync(shotsDir) || !lstatSync(shotsDir).isDirectory()) {
    problems.push('screenshots/ is missing or not a directory');
  } else {
    const shots = readdirSync(shotsDir, { withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    const maxShots = caps.screenshots?.max ?? 4;
    const maxShotBytes = caps.screenshots?.max_bytes ?? 262144;
    if (shots.length === 0) problems.push('screenshots/ holds no image');
    if (shots.length > maxShots) problems.push(`screenshots/ holds ${shots.length} files (max ${maxShots}): ${shots.join(', ')}`);
    for (const name of shots) {
      const path = join(shotsDir, name);
      const size = lstatSync(path).size;
      if (size > maxShotBytes) problems.push(`screenshots/${name}: ${num(size)} bytes (max ${num(maxShotBytes)})`);
      const head = readFileSync(path).subarray(0, 8);
      const isPng = head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
      const isJpeg = head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
      if (!isPng && !isJpeg) problems.push(`screenshots/${name}: neither PNG nor JPEG`);
    }
  }

  if (problems.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: the entry breaks ${problems.length} rule${problems.length === 1 ? '' : 's'}:`,
    ...problems.map((p) => `  - ${p}`),
    `(buildDossier reported: ${err.message})`,
  ].join('\n');
}
