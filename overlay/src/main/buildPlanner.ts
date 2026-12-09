import { app } from "electron";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { guideKey, MAX_BUILD_FILE_CHARS, parseBuildFile, type BuildFile } from "@poe-build-checker/importer";
import { game } from "./game.js";

/**
 * PoE2's in-game Build Planner folder (Documents\My Games\Path of Exile 2\BuildPlanner): guide
 * sites' "Download Build File" saves .build files there. Files of the same guide (same link, or
 * author and name) are listed as one guide whose files are its loadouts.
 */

export interface PlannerGuide {
  key: string;
  name: string;
  author?: string;
  link?: string;
  /** Loadout names, one per file ("Early", "Uber Endgame"…). */
  variants: string[];
  files: string[];
  modified: string;
}

export interface PlannerState {
  available: boolean;
  folder: string;
  guides: PlannerGuide[];
  /** Files that couldn't be read. */
  skipped: number;
}

export function plannerFolder(): string {
  return join(app.getPath("documents"), "My Games", game().filterFolderName, "BuildPlanner");
}

interface Read {
  file: string;
  parsed: BuildFile;
  mtime: number;
}

function readAll(folder: string): { files: Read[]; skipped: number } {
  let names: string[] = [];
  try {
    names = readdirSync(folder).filter((f) => f.toLowerCase().endsWith(".build"));
  } catch {
    return { files: [], skipped: 0 };
  }
  const files: Read[] = [];
  let skipped = 0;
  for (const file of names.slice(0, 300)) {
    try {
      const full = join(folder, file);
      const st = statSync(full);
      if (!st.isFile() || st.size > MAX_BUILD_FILE_CHARS) {
        skipped++;
        continue;
      }
      files.push({ file, parsed: parseBuildFile(readFileSync(full, "utf8"), file), mtime: st.mtimeMs });
    } catch {
      skipped++;
    }
  }
  return { files, skipped };
}

function group(files: Read[]): Map<string, Read[]> {
  const groups = new Map<string, Read[]>();
  for (const f of files) {
    const k = guideKey(f.parsed);
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push(f);
  }
  return groups;
}

const variantName = (name: string) => {
  const i = name.indexOf(" - ");
  return i > 0 ? name.slice(0, i).trim() : name;
};

/** The guides in the Build Planner folder, newest first. Only for PoE2. */
export function plannerState(): PlannerState {
  const folder = plannerFolder();
  if (game().id !== "poe2") return { available: false, folder, guides: [], skipped: 0 };
  const { files, skipped } = readAll(folder);
  const guides: PlannerGuide[] = [...group(files)].map(([key, list]) => {
    const first = list[0]!.parsed;
    const name = list
      .map((f) => {
        const i = f.parsed.name.indexOf(" - ");
        return i > 0 ? f.parsed.name.slice(i + 3) : f.parsed.name;
      })
      .sort((a, b) => b.length - a.length)[0]!;
    return {
      key,
      name,
      ...(first.author ? { author: first.author } : {}),
      ...(first.link ? { link: first.link } : {}),
      variants: list.map((f) => (list.length > 1 ? variantName(f.parsed.name) : f.parsed.name)),
      files: list.map((f) => f.file),
      modified: new Date(Math.max(...list.map((f) => f.mtime))).toISOString(),
    };
  });
  guides.sort((a, b) => b.modified.localeCompare(a.modified));
  return { available: true, folder, guides, skipped };
}

/** The files of one listed guide, read again now (they may have changed since the list). */
export function plannerFiles(key: string): { name: string; text: string }[] {
  const folder = plannerFolder();
  const { files } = readAll(folder);
  const list = group(files).get(key);
  if (!list?.length) throw new Error("Those Build Planner files aren't in the folder any more.");
  return list.map((f) => ({ name: f.file, text: readFileSync(join(folder, f.file), "utf8") }));
}
