import { app } from "electron";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { PobEngine } from "./pob/engine.js";
import { ensureTrees, installEngine, POB_REPO } from "./pob/managed.js";
import type { EngineEntry } from "./pob/engineList.js";

/**
 * Approval test for a Path of Building release (run by CI, see .github/workflows/pob-engine.yml):
 *
 *   electron . --engine-check [v2.70.0] [--out result.json] [--fixtures dir] [--items dir]
 *
 * Installs the release exactly as players get it (managed.ts), then loads real builds and
 * compares real items through the bridge. Passing means the bridge works with that PoB version
 * and its numbers look sane; CI then adds it to the approved list. Exit code 0 = passed.
 */
export async function runEngineCheck(argv: string[], log: (event: string, detail?: unknown) => void): Promise<number> {
  const opt = (name: string) => {
    const i = argv.indexOf(name);
    const v = i >= 0 ? argv[i + 1] : undefined;
    return v && !v.startsWith("--") ? v : undefined;
  };
  const repoRoot = join(app.getAppPath(), "..");
  const fixtures = opt("--fixtures") ?? join(repoRoot, "importer", "tests", "fixtures", "pob-testbuilds");
  const itemsDir = opt("--items") ?? join(repoRoot, "importer", "examples", "items");
  const out = opt("--out");
  const checks: { name: string; ok: boolean; detail?: unknown }[] = [];
  const result: Record<string, unknown> = { checks };
  let engine: PobEngine | undefined;
  try {
    let tag = opt("--engine-check");
    if (!tag) {
      const res = await fetch(`https://api.github.com/repos/${POB_REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json", "User-Agent": "PoEssential CI" } });
      tag = ((await res.json()) as { tag_name?: string }).tag_name;
    }
    if (!tag || !/^v?\d+(\.\d+)+$/.test(tag)) throw new Error(`No usable PoB release tag (${tag}).`);
    const manifest = Buffer.from(await (await fetch(`https://raw.githubusercontent.com/${POB_REPO}/${tag}/manifest.xml`)).arrayBuffer());
    const entry: EngineEntry = {
      pob: tag.replace(/^v/, ""),
      tag,
      manifestSha256: createHash("sha256").update(manifest).digest("hex"),
      approvedAt: new Date().toISOString(),
    };
    Object.assign(result, { entry });

    const t0 = Date.now();
    const dir = await installEngine({ entry, enginesDir: join(tmpdir(), `poessential-engine-check-${process.pid}`) });
    checks.push({ name: "install", ok: true, detail: { ms: Date.now() - t0, dir } });

    engine = new PobEngine(dir, log, () => undefined, (xml) => ensureTrees(dir, xml).then(() => undefined));
    const ping = await engine.ping();
    checks.push({ name: "start", ok: !!ping.ok && ping.version === entry.pob, detail: ping });

    const items = readdirSync(itemsDir).filter((f) => f.endsWith(".txt")).map((f) => ({ name: f, text: readFileSync(join(itemsDir, f), "utf8") }));
    for (const file of readdirSync(fixtures).filter((f) => f.endsWith(".xml"))) {
      const xml = readFileSync(join(fixtures, file), "utf8");
      const name = basename(file, ".xml");
      try {
        const loaded = await engine.loadCharacter(xml, createHash("sha256").update(xml).digest("hex"), name);
        const s = loaded.stats ?? {};
        const dps = Math.max(s.FullDPS ?? 0, s.CombinedDPS ?? 0, s.TotalDPS ?? 0, s.TotalDot ?? 0, s.MinionCombinedDPS ?? 0);
        const ok = loaded.ok && (s.Life ?? 0) > 0 && dps > 0;
        checks.push({ name: `load ${name}`, ok, detail: { life: s.Life, dps: Math.round(dps), ehp: Math.round(s.TotalEHP ?? 0) } });
        let compared = 0;
        for (const item of items) {
          const cmp = await engine.compare(item.text);
          if (cmp.ok && cmp.results.length) compared++;
        }
        checks.push({ name: `compare items with ${name}`, ok: compared > 0, detail: { compared, of: items.length } });
      } catch (err) {
        checks.push({ name: `load ${name}`, ok: false, detail: err instanceof Error ? err.message : String(err) });
      }
    }
  } catch (err) {
    checks.push({ name: "setup", ok: false, detail: err instanceof Error ? err.message : String(err) });
  } finally {
    engine?.stop();
  }
  result.passed = checks.length > 2 && checks.every((c) => c.ok);
  const text = JSON.stringify(result, null, 2);
  console.log(`ENGINE_CHECK_RESULT ${text}`);
  if (out) writeFileSync(out, text);
  return result.passed ? 0 : 1;
}
