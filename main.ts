// BotArena hand-in program (Node 22, standard library only).
// The app itself is the static site under game/ (index.html plus plain ES
// modules, no build step, no network). This program copies game/ and
// screenshots/ into the output directory and writes dossier.json with the
// kit's vendored dossier builder, unchanged, so the gate can rebuild the
// same dossier byte for byte. It runs twice in the grader and must write
// identical bytes both times: everything here is a pure copy of repo files.
//
// Local check:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const repoRoot = dirname(fileURLToPath(import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The dossier caps this competition's gate applies. Only the source-text cap
// shapes the dossier bytes; the rest make this program refuse, locally and
// loudly, exactly what the gate would refuse silently.
const caps = {
  text_max_bytes: 163_840,
  screenshots: { max: 4, max_bytes: 262_144 },
  game_max_files: 993,
  game_max_bytes: 50_331_648,
  game_path_max_bytes: 1_000,
};

mkdirSync(outputDir, { recursive: true });
for (const part of ['game', 'screenshots']) {
  const source = join(repoRoot, part);
  if (!existsSync(source)) {
    console.error(`BotArena: ${part}/ is missing beside main.ts`);
    process.exit(1);
  }
  cpSync(source, join(outputDir, part), { recursive: true });
}

// The brief wants four screenshots (arena, replay, leaderboard, comparison);
// fail here with a readable line rather than at the gate if one is missing.
const shotCount = readdirSync(join(repoRoot, 'screenshots')).filter((name) => !name.startsWith('.')).length;
if (shotCount < 3 || shotCount > 4) {
  console.error(`BotArena: screenshots/ holds ${shotCount} images, the gate takes 3 or 4`);
  process.exit(1);
}

try {
  const dossier = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(`BotArena handed in to ${outputDir}: game/, screenshots/, dossier.json (${dossier.length} bytes).`);
} catch (error) {
  if (error instanceof DossierError) {
    console.error(`BotArena: dossier refused — ${error.message}`);
    process.exit(1);
  }
  throw error;
}
