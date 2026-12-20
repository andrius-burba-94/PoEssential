// Renders the tour videos with HyperFrames and puts them where the app looks for them:
//   node tour-videos/render.mjs [--game poe2] [--only guide] [--encode-only]
// For each video: HyperFrames renders tour-videos/.work/<game>/<video>/ to a large MP4, ffmpeg
// shrinks it (the app ships these, so size matters) and takes the poster frame.
// Result: src/renderer/tour/<game>/<video>.mp4 and .jpg, or docs/videos/<video>.mp4 and .jpg for
// the README's own videos. Needs ffmpeg on the PATH.
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { forGame, VIDEOS } from "./videos/index.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const arg = (name) => ((i) => (i >= 0 ? process.argv[i + 1] : undefined))(process.argv.indexOf(name));
const games = arg("--game") ? [arg("--game")] : ["poe2", "poe1"];
const only = arg("--only")?.split(",");
const encodeOnly = process.argv.includes("--encode-only");
/** The HyperFrames CLI. Set HYPERFRAMES to use another copy (e.g. the one a Claude skill installed). */
const HF = process.env.HYPERFRAMES || "npx --yes hyperframes@0.10.46";
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: ["ignore", "ignore", "inherit"], shell: true });

for (const game of games) {
  for (const video of VIDEOS) {
    if (only && !only.includes(video.id)) continue;
    if (!forGame(video, game)) continue;
    const project = join(here, ".work", game, video.id);
    if (!existsSync(join(project, "index.html"))) throw new Error(`${game}/${video.id}: not built yet (run build.mjs first)`);
    const raw = join(here, ".work", "out", game, `${video.id}.raw.mp4`);
    mkdirSync(join(here, ".work", "out", game), { recursive: true });
    if (!encodeOnly) run(`${HF} render --quality delivery -o "${raw}"`, project);
    const outDir = video.readme ? join(here, "../../docs/videos") : join(here, "../src/renderer/tour", game);
    mkdirSync(outDir, { recursive: true });
    const mp4 = join(outDir, `${video.id}.mp4`);
    // No sound (the tour plays them muted, in a loop); CRF 31 keeps the text crisp at about 1 MB per 15 s.
    run(`ffmpeg -y -loglevel error -i "${raw}" -an -c:v libx264 -preset veryslow -crf 31 -pix_fmt yuv420p -movflags +faststart "${mp4}"`);
    run(`ffmpeg -y -loglevel error -ss ${video.poster} -i "${raw}" -frames:v 1 -vf scale=1280:720:flags=lanczos -q:v 4 "${join(outDir, `${video.id}.jpg`)}"`);
    console.log(`${game}/${video.id}: ${(statSync(mp4).size / 1024 / 1024).toFixed(2)} MB`);
  }
}
