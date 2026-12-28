/**
 * Filters followed on the Path of Exile website. The game downloads them to OnlineFilters in its
 * own folder, each in a file named by a code, without ".filter". They start with a header:
 *   #Online Item Filter
 *   #name:Default Semi-Strict
 *   #version:1.0.0c
 *   ...
 * PoEssential only reads them: the game replaces them when their author updates them.
 */
import { closeSync, openSync, readdirSync, readSync } from "node:fs";
import { join } from "node:path";
import { BASE_COPY_PREFIX } from "./lootFilter.js";

const FOLDER = "OnlineFilters";
const FIRST_LINE = "#Online Item Filter";
/** The saved main filter of a followed one: no file name can be it (those end in ".filter"). */
const ID = /^followed~([A-Za-z0-9_-]{1,40})$/;
/** More than anyone follows; keeps a full folder from slowing the page. */
const MOST = 200;

export interface FollowedFilter {
  /** "followed~<code>": what the settings keep as the main filter. */
  id: string;
  /** Its name on the website. */
  name: string;
  /** The version its author gave it. */
  version?: string;
}

export const isFollowed = (base: string): boolean => ID.test(base);

/** The file a followed filter's id stands for; undefined for any other main filter. */
export function followedFile(folder: string, base: string): string | undefined {
  const code = ID.exec(base)?.[1];
  return code ? join(folder, FOLDER, code) : undefined;
}

/** The name and version in the header, or undefined when the text isn't a followed filter. */
export function followedHeader(text: string): { name?: string; version?: string } | undefined {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== FIRST_LINE) return undefined;
  const field = (key: string, most: number) => {
    const line = lines.slice(1, 20).find((l) => l.startsWith(`#${key}:`));
    return line?.slice(key.length + 2).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, most) || undefined;
  };
  const [name, version] = [field("name", 80), field("version", 30)];
  return { ...(name ? { name } : {}), ...(version ? { version } : {}) };
}

/**
 * The filter without that header. Its dates change without the filter changing, which would call
 * our file out of date, and a copy isn't an online filter any more.
 */
export function withoutHeader(text: string): string {
  if (!followedHeader(text)) return text;
  return text.replace(/^\uFEFF/, "").replace(/^#Online Item Filter[^\n]*\n(?:#[A-Za-z]+:[^\n]*\n)*/, "");
}

function head(file: string): string {
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(2048);
    return buf.toString("utf8", 0, readSync(fd, buf, 0, buf.length, 0));
  } finally {
    closeSync(fd);
  }
}

/** The followed filters in the game's folder, by name. */
export function followedFilters(folder: string): FollowedFilter[] {
  let codes: string[];
  try {
    codes = readdirSync(join(folder, FOLDER)).filter((f) => isFollowed(`followed~${f}`)).slice(0, MOST);
  } catch {
    return []; // Nothing followed yet.
  }
  return codes
    .flatMap((code) => {
      try {
        const h = followedHeader(head(join(folder, FOLDER, code)));
        return h ? [{ id: `followed~${code}`, name: h.name ?? code, ...(h.version ? { version: h.version } : {}) }] : [];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

/** PoE1: the file name of the copy our filter imports. The code is all of it, so it stays the same when the author renames the filter. */
export function followedCopyName(base: string): string {
  return `${BASE_COPY_PREFIX}Followed ${ID.exec(base)?.[1] ?? ""}.filter`;
}
