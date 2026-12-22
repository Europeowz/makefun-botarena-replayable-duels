/**
 * main.ts — BotArena hand-in program (Node 22, standard library only).
 * 
 * Responsibilities:
 * 1. Resolves the current source directory and output destination directory (defaults to /output).
 * 2. Recursively copies game assets (`game/`) and optional screenshots (`screenshots/`) to the output directory.
 * 3. Invokes the game kit's `buildDossier` function with standard resource bounds and options.
 * 4. Writes the generated dossier bundle as `dossier.json` to the output directory.
 * 
 * Local test execution:
 *   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
 */

import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier } from "./vendor/makefun-game.ts";

// Resolve base paths and output directory configuration
const here = fileURLToPath(new URL(".", import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

// Ensure output and asset directories exist, then copy game files and screenshots
mkdirSync(out, { recursive: true });
cpSync(join(here, "game"), join(out, "game"), { recursive: true });
mkdirSync(join(out, "screenshots"), { recursive: true });
if (existsSync(join(here, "screenshots"))) {
  cpSync(join(here, "screenshots"), join(out, "screenshots"), { recursive: true });
}

// Generate execution dossier using the kit library API
const dossier = buildDossier(out, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
});

// Write out the compiled dossier and log status
writeFileSync(join(out, "dossier.json"), dossier);
console.log(`BotArena dossier.json written (${dossier.length} bytes)`);
