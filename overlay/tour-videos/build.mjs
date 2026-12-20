// Writes one HyperFrames project per tour video and game from the filmed pictures:
//   node tour-videos/build.mjs [--game poe2] [--only guide]
// Each lands in tour-videos/.work/<game>/<video>/ (index.html, assets/). Then check and render
// it with HyperFrames (see tour-videos/README.md).
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Demo } from "./kit.mjs";
import { forGame, VIDEOS } from "./videos/index.mjs";

const here = fileURLToPath(new URL(".", import.meta.url));
const arg = (name) => ((i) => (i >= 0 ? process.argv[i + 1] : undefined))(process.argv.indexOf(name));
const games = arg("--game") ? [arg("--game")] : ["poe2", "poe1"];
const only = arg("--only")?.split(",");
const fonts = join(here, "../src/renderer/fonts");

for (const game of games) {
  for (const video of VIDEOS) {
    if (only && !only.includes(video.id)) continue;
    if (!forGame(video, game)) continue;
    const dir = join(here, ".work", game, video.id);
    if (!existsSync(join(dir, "manifest.json"))) {
      console.error(`${game}/${video.id}: not filmed yet (run capture.mjs first)`);
      process.exitCode = 1;
      continue;
    }
    const m = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    const d = new Demo({ duration: video.duration, world: video.world?.(m) ?? m.size });
    video.story(d, m, game);
    writeFileSync(join(dir, "index.html"), d.render());
    mkdirSync(join(dir, "assets/fonts"), { recursive: true });
    for (const f of readdirSync(fonts)) if (/-latin\.woff2$/.test(f)) copyFileSync(join(fonts, f), join(dir, "assets/fonts", f));
    writeFileSync(join(dir, "hyperframes.json"), JSON.stringify({ $schema: "https://hyperframes.heygen.com/schema/hyperframes.json", registry: "https://raw.githubusercontent.com/heygen-com/hyperframes/main/registry", paths: { blocks: "compositions", components: "compositions/components", assets: "assets" }, media: { autoProxy: true }, authoringSkill: "hyperframes" }, null, 2));
    writeFileSync(join(dir, "meta.json"), JSON.stringify({ id: `poessential-tour-${video.id}-${game}`, name: `PoEssential tour: ${video.id} (${game})` }, null, 2));
    console.log(`built ${game}/${video.id}`);
  }
}
