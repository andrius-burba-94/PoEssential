import { closeSync, fstatSync, openSync, readSync } from "node:fs";

/**
 * "Report a problem": a GitHub issue opened in the player's browser with the details filled in.
 * The app never sends anything itself: the player reads the issue and submits it.
 * Issues are public, so the log is cleaned first (cleanLog) and shown before it's copied.
 */
export const REPO_URL = "https://github.com/andrius-burba-94/PoEssential";

export type ReportKind = "bug" | "idea";
export const isReportKind = (v: unknown): v is ReportKind => v === "bug" || v === "idea";

/** Windows opens links of up to 2081 characters (Electron's shell.openExternal). */
const MAX_URL = 2000;
const MAX_TEXT = 10_000;
/** GitHub takes 65536 characters in an issue, with the description and details beside the log. */
const MAX_LOG = 40_000;
const MAX_LOG_LINES = 300;
const MAX_DETAIL = 160;

/** What to replace in anything that ends up in a public issue. */
export interface Personal {
  /** The home folder, for the name in it. */
  home: string;
  user: string;
  /** Character and guide names, as the app knows them now. */
  names: readonly string[];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Log details that name the player's character, guide or build. */
const NAME_KEYS = new Set(["label"]);
/** Events whose whole detail is private: other programs' names (logged by old versions), the guide's name. */
const DROP_DETAIL = new Set(["foreground", "guide-updated"]);

/**
 * A path runs to its closing quote or the end of the line: folder names have spaces, brackets and
 * apostrophes in them ("O'Brien"), so losing some words after it is the safe side.
 */
const PATH_REST = `(?:[^"'<>|\\r\\n]|'(?=[\\p{L}\\p{N}]))*`;
const PATHS = [
  `(?:file:///?)?(?<!\\p{L})[A-Za-z]:[\\\\/]${PATH_REST}`,
  `\\\\\\\\[^\\s\\\\"'<>|]+\\\\${PATH_REST}`,
  `(?:file://)?(?<![\\p{L}\\p{N}_])(?<!https:/)/[^\\s/"'<>|]+/${PATH_REST}`,
].map((p) => new RegExp(p, "gu"));

/** A file of the app's own (or of Path of Building's) at a path's end stays, so an error still says where it was. */
const shortPath = (path: string) => {
  const file = /[\\/]([\w.-]+\.(?:js|cjs|lua|dll|exe|node)(?::\d+)*\)?)$/i.exec(path)?.[1];
  return file ? `<path>/${file}` : "<path>";
};

/** Text without folders, link addresses, or the names in `personal`. */
export function cleanText(text: string, personal: Personal): string {
  // Links keep the site only: a guide's or a build's own address can point at its owner.
  let out = text.replace(/\bhttps?:\/\/([^\s/"'<>?#]+)[^\s"'<>]*/gi, (_m, host: string) => `https://${host.replace(/^.*@/, "")}/…`);
  for (const p of PATHS) out = out.replace(p, shortPath);
  const user = [personal.user, personal.home.split(/[\\/]/).pop() ?? ""].map((s) => [s, "<user>"] as const);
  const names = personal.names.map((s) => [s, "<name>"] as const);
  // Longest first, so a name inside another doesn't leave the rest of it behind.
  for (const [s, mark] of [...names, ...user].sort((a, b) => b[0].length - a[0].length)) {
    if (s.trim().length < 3) continue;
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escape(s)}(?![\\p{L}\\p{N}])`, "giu"), mark);
  }
  return out;
}

function cleanValue(v: unknown, personal: Personal, key?: string): unknown {
  if (key && NAME_KEYS.has(key) && v) return "<name>";
  if (typeof v === "string") return cleanText(v, personal);
  if (Array.isArray(v)) return v.map((x) => cleanValue(x, personal));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cleanValue(x, personal, k)]));
  return v;
}

function cleanLine(line: string, personal: Personal): string {
  const m = /^(\S+Z) ([\w-]+) (.*)$/.exec(line);
  if (!m) return cleanText(line, personal);
  const [, at, event, detail] = m as unknown as [string, string, string, string];
  if (DROP_DETAIL.has(event)) return `${at} ${event}`;
  if (detail.startsWith("{")) {
    try {
      return `${at} ${event} ${JSON.stringify(cleanValue(JSON.parse(detail), personal))}`;
    } catch {
      // Cut short by the log's line limit: its names can't be told apart from the rest.
      return `${at} ${event} <too long>`;
    }
  }
  return `${at} ${event} ${cleanText(detail, personal)}`;
}

/** The last lines of a log, safe to post in public. */
export function cleanLog(raw: string, personal: Personal): string {
  const lines = raw.split(/\r?\n/).filter((l) => l.trim()).slice(-MAX_LOG_LINES).map((l) => cleanLine(l, personal));
  let size = 0;
  let from = lines.length;
  while (from > 0 && size + lines[from - 1]!.length + 1 <= MAX_LOG) size += lines[--from]!.length + 1;
  return lines.slice(from).join("\n");
}

/** The end of a file, from the start of a line; "" when there is no such file. */
function tail(file: string, bytes: number): string {
  let fd: number | undefined;
  try {
    fd = openSync(file, "r");
    const { size } = fstatSync(fd);
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    const text = buf.toString("utf8", 0, readSync(fd, buf, 0, buf.length, start));
    return start ? text.slice(text.indexOf("\n") + 1) : text;
  } catch {
    return "";
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** The recent log, cleaned; the full log before it too, when a new one has only just been started. */
export function recentLog(file: string, personal: Personal): string {
  const bytes = MAX_LOG * 4;
  const now = tail(file, bytes);
  return cleanLog(now.length < MAX_LOG ? `${tail(`${file}.old`, bytes)}\n${now}` : now, personal);
}

export type Details = [name: string, value: string][];

/** The details as they're shown and sent: cleaned, on one line, not too long. */
export function cleanDetails(details: Details, personal: Personal): Details {
  return details.map(([k, v]) => {
    const text = cleanText(v, personal).replace(/\s+/g, " ").trim();
    return [k, text.length > MAX_DETAIL ? `${text.slice(0, MAX_DETAIL)}…` : text];
  });
}

/**
 * The link that opens the issue form (.github/ISSUE_TEMPLATE/<kind>.yml; the parameters are its
 * field ids). What doesn't fit in a link comes back as `paste`, for the clipboard.
 */
export function reportLink(kind: ReportKind, text: string, details: Details): { url: string; paste?: string } {
  const what = text.trim().slice(0, MAX_TEXT);
  const system = kind === "bug" ? details.map(([k, v]) => `${k}: ${v}`).join("\n") : "";
  const link = (fields: Record<string, string>) => {
    const q = new URLSearchParams({ template: `${kind}.yml` });
    for (const [k, v] of Object.entries(fields)) if (v) q.set(k, v);
    return `${REPO_URL}/issues/new?${q}`;
  };
  const full = link({ what, system });
  if (full.length <= MAX_URL) return { url: full };
  const without = link({ system });
  if (what && without.length <= MAX_URL) return { url: without, paste: what };
  return { url: link({}), paste: [what, system].filter(Boolean).join("\n\n") };
}
