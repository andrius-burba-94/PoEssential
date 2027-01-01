import { app } from "electron";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { importBuild } from "@poe-build-checker/importer";
import { game } from "./game.js";
import { skillGroups } from "./guide.js";
import { isPobFolder, PobEngine } from "./pob/engine.js";
import { headlineDps } from "./pob/impact.js";
import { ensureTrees, fetchManifest, installEngine, pobRepo } from "./pob/managed.js";
import type { EngineEntry } from "./pob/engineList.js";

/** The build with two skill groups added in front: `gem` alone, which is its main skill now, and its first group at level 1. */
function withOddMainSkill(xml: string, gem: string): string {
  const first = /<Skill\s[^>]*>[\s\S]*?<\/Skill>/.exec(xml)?.[0].replace(/\blevel="\d+"/g, 'level="1"') ?? "";
  const added = `<Skill enabled="true" mainActiveSkill="1" mainActiveSkillCalcs="1"><Gem nameSpec="${gem}" level="1" quality="0" enabled="true"/></Skill>${first}`;
  const sets = /<SkillSet\s[^>]*>/.test(xml) ? /<SkillSet\s[^>]*[^/]>/g : /<Skills\b[^>]*>/g;
  return xml.replace(sets, (open) => open + added).replace(/\bmainSocketGroup="\d+"/g, 'mainSocketGroup="1"');
}

/**
 * Approval test for a Path of Building release (run by CI, see .github/workflows/pob-engine.yml):
 *
 *   electron . --engine-check [v2.70.0] [--engine-commit <sha>] [--out result.json] [--fixtures dir] [--items dir]
 *   electron . --engine-check --engine-dir <PoB folder>      (an installed PoB, e.g. the Linux Flatpak's)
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
  // Each game's builds and items (run with --game poe2 for PoE2's Path of Building).
  const poe2 = game().id === "poe2";
  const fixtures = opt("--fixtures") ?? join(repoRoot, "importer", "tests", "fixtures", poe2 ? "pob-testbuilds-poe2" : "pob-testbuilds");
  const itemsDir = opt("--items") ?? join(repoRoot, "importer", "examples", poe2 ? "items-poe2" : "items");
  const out = opt("--out");
  const checks: { name: string; ok: boolean; detail?: unknown }[] = [];
  const result: Record<string, unknown> = { checks, game: game().id };
  let engine: PobEngine | undefined;
  const github = async <T>(path: string): Promise<T> => {
    const res = await fetch(`https://api.github.com/repos/${pobRepo()}/${path}`, { headers: { Accept: "application/vnd.github+json", "User-Agent": "PoEssential CI" } });
    if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${path}.`);
    return (await res.json()) as T;
  };
  try {
    let dir: string;
    let expectVersion: string;
    const installed = opt("--engine-dir");
    if (installed) {
      // An existing Path of Building folder: nothing is downloaded or changed.
      if (!isPobFolder(installed)) throw new Error(`Not a Path of Building folder: ${installed}`);
      const version = /<Version\b[^>]*\bnumber="([^"]+)"/.exec(readFileSync(join(installed, "manifest.xml"), "utf8"))?.[1];
      if (!version) throw new Error("The Path of Building folder has no version in manifest.xml.");
      Object.assign(result, { installed: { dir: installed, version } });
      dir = installed;
      expectVersion = version;
    } else {
      let tag = opt("--engine-check");
      if (!tag) {
        tag = (await github<{ tag_name?: string }>("releases/latest")).tag_name;
      }
      if (!tag || !/^v?\d+(\.\d+)+$/.test(tag)) throw new Error(`No usable PoB release tag (${tag}).`);
      // From here on the exact commit: a tag can be moved to other files.
      const commit = opt("--engine-commit") ?? (await github<{ sha?: string }>(`commits/${tag}`)).sha;
      if (!commit || !/^[0-9a-f]{40}$/.test(commit)) throw new Error(`Couldn't find the commit of PoB ${tag}.`);
      const manifest = await fetchManifest(commit);
      const entry: EngineEntry = {
        pob: tag.replace(/^v/, ""),
        tag,
        commit,
        manifestSha256: createHash("sha256").update(manifest).digest("hex"),
        approvedAt: new Date().toISOString(),
      };
      Object.assign(result, { entry });

      const t0 = Date.now();
      dir = await installEngine({ entry, enginesDir: join(tmpdir(), `poessential-engine-check-${process.pid}`) });
      checks.push({ name: "install", ok: true, detail: { ms: Date.now() - t0, dir } });
      expectVersion = entry.pob;
    }

    const engineDir = dir;
    engine = installed
      ? new PobEngine(engineDir, log, () => undefined)
      : new PobEngine(engineDir, log, () => undefined, (xml) => ensureTrees(engineDir, xml).then(() => undefined));
    const t1 = Date.now();
    const ping = await engine.ping();
    checks.push({ name: "start", ok: !!ping.ok && ping.version === expectVersion, detail: { ...ping, ms: Date.now() - t1 } });
    // bridge.lua keeps PoB's code from writing files, running commands and loading native code.
    const sandbox = await engine.sandbox();
    checks.push({ name: "sandbox", ok: sandbox.ok && sandbox.open.length === 0, detail: { open: sandbox.open } });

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
        // --describe: what PoB loaded, for every loadout (tree spec n with item/skill set n).
        if (argv.includes("--describe")) {
          const specs = [...xml.matchAll(/<Spec\s/g)].length || 1;
          for (let n = 1; n <= specs; n++) {
            const l = specs > 1 ? await engine.loadCharacter(xml, `${name}#${n}`, name, [n, n, n, 1]) : loaded;
            const st = l.stats ?? {};
            // Each DPS choice: every skill (Full DPS), then each skill on its own.
            const full = await engine.applyDps({ mode: "full" });
            const perSkill: Record<string, number> = {};
            for (const skill of (full.skills ?? []).slice(0, 40)) {
              const one = await engine.applyDps({ mode: "skill", skill });
              perSkill[skill] = Math.round(Math.max(one.stats?.CombinedDPS ?? 0, one.stats?.MinionCombinedDPS ?? 0));
            }
            await engine.applyDps({ mode: "full" });
            checks.push({ name: `describe ${name} #${n}`, ok: true, detail: { life: st.Life, es: st.EnergyShield, dps: Math.round(Math.max(st.FullDPS ?? 0, st.CombinedDPS ?? 0, st.TotalDPS ?? 0)), mainSkill: l.mainSkill, fullDps: Math.round(full.stats?.FullDPS ?? 0), perSkill, ...(await engine.describe()) } });
          }
        }
        // A build saved with a skill without damage as its main one (PoB's character import does
        // that), and a weaker second copy of its first skill: DPS still is for a skill that has some.
        const own = await engine.applyDps({ mode: "skill", skill: loaded.mainSkill });
        const odd = withOddMainSkill(xml, poe2 ? "Freezing Mark" : "Clarity");
        const oddLoad = await engine.loadCharacter(odd, `${name}#odd`, name);
        const missing = await engine.applyDps({ mode: "skill", skill: "A skill no build has" });
        const again = await engine.applyDps({ mode: "skill", skill: loaded.mainSkill });
        const [ownDps, missingDps, againDps] = [own, missing, again].map((r) => Math.round(headlineDps(r.stats ?? {}).value));
        checks.push({
          name: `main skill of ${name}`,
          ok: missing.found === false && missingDps! > 0 && againDps! >= ownDps! * 0.99,
          detail: { mainSkill: loaded.mainSkill, dps: ownDps, oddMainSkill: oddLoad.mainSkill, missingDps, againDps },
        });
        await engine.loadCharacter(xml, createHash("sha256").update(xml).digest("hex"), name);

        let compared = 0;
        let firstError: string | undefined;
        for (const item of items) {
          const cmp = await engine.compare(item.text);
          if (cmp.ok && cmp.results.length) compared++;
          else firstError ??= cmp.error ?? `no slot for ${item.name}`;
        }
        // The hover cards of the build's gems: each says what the gem does. A few gems of these older
        // builds have left the game since, so PoB has nothing on them.
        const { build } = await importBuild(xml);
        const gems = build.loadouts.flatMap((l) => skillGroups(build, l).flatMap((g) => g.gems));
        const t2 = Date.now();
        const answer = await engine.gemCards(gems);
        const cards = answer.cards ?? [];
        const unknown = gems.filter((_, i) => !cards[i]).map((g) => g.name);
        const silent = cards.flatMap((c) => (c && !c.sections.some((s) => s.desc.length || s.stats.length) ? [c.name] : []));
        checks.push({
          name: `gem cards of ${name}`,
          ok: answer.ok && !answer.failed && !silent.length && cards.length === gems.length && unknown.length <= gems.length / 4,
          detail: { gems: gems.length, ms: Date.now() - t2, unknown, silent, ...(answer.failed ? { failed: answer.failed } : {}), ...(argv.includes("--gem-cards") ? { cards } : {}) },
        });
        checks.push({ name: `compare items with ${name}`, ok: compared > 0, detail: { compared, of: items.length, ...(firstError ? { firstError } : {}) } });
      } catch (err) {
        checks.push({ name: `load ${name}`, ok: false, detail: err instanceof Error ? err.message : String(err) });
      }
    }
  } catch (err) {
    checks.push({ name: "setup", ok: false, detail: err instanceof Error ? err.message : String(err) });
  } finally {
    engine?.stop();
  }
  result.passed = checks.length > (opt("--engine-dir") ? 1 : 2) && checks.every((c) => c.ok);
  const text = JSON.stringify(result, null, 2);
  console.log(`ENGINE_CHECK_RESULT ${text}`);
  if (out) writeFileSync(out, text);
  return result.passed ? 0 : 1;
}
