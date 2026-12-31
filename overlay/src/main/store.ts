import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, posix, win32 } from "node:path";
import type { SetChoice, SlotTarget } from "@poe-build-checker/importer";
import { cleanAdjust, isAdjusted, type Adjust } from "./filterAdjust.js";
import { cleanLooks, filterFileName, highlightRarities, levellingHide, plainMode, type LevellingHide, type Looks, type PlainMode, type Rarity } from "./lootFilter.js";
import { sanitizeTarget } from "./targets.js";

export interface StoredGuide {
  /** What the user pasted (link or code); XML is kept so no download is needed on start. */
  input: string;
  sourceLabel: string;
  xml: string;
  hash: string;
  importedAt: string;
  /** Last time the guide's link was downloaded again to look for changes (see GuideState.refetch). */
  checkedAt?: string;
  /** When a download brought in a changed guide. */
  updatedAt?: string;
  /** A newer version the player went back from (undo after an update): automatic checks leave it alone. */
  skippedHash?: string;
  /** How well PoEssential read the guide's site when it was downloaded (guide.ts GUIDE_READER). */
  reader?: number;
}

export interface StoredCharacter extends StoredGuide {
  id: string;
  /** Absolute path of the PoB build file it came from; it's re-read when the file changes. */
  file?: string;
  fileMtime?: number;
  /** Picked automatically (latest PoB save) rather than by the user. */
  auto?: boolean;
  /**
   * From the player's account, through Path of Building's saved download (see accountImport.ts):
   * that file, the character's name, the download's time and the engine (PoB folder) that turned
   * it into XML. It's imported again when PoB downloads the character again or the engine changes.
   */
  account?: { file: string; name: string; mtime: number; engine: string };
  /** Skills the character has that the engine importing it didn't know (left out of the build). */
  missingSkills?: string[];
}

/** Loot filter bases switched on by hand, and bases switched off. */
export interface FilterPicks {
  extra: string[];
  skipped: string[];
}

export type Selection = { kind: "loadout"; key: string } | { kind: "sets"; choice: SetChoice };

export interface Settings {
  hotkey: string;
  guide?: StoredGuide;
  selection?: Selection;
  /** Character level used to pick sets from their names (optional). */
  level?: number;
  /** @deprecated single character from earlier versions; moved into `characters` on start. */
  character?: StoredGuide;
  /** Characters (PoB builds) to compare against, for DPS / life / EHP changes. */
  characters?: StoredCharacter[];
  activeCharacterId?: string;
  /** The player removed a character: never pick one by themselves again (see CharacterManager). */
  characterRemoved?: boolean;
  /** Path of Building install folder, if not in the default place. */
  pobDir?: string;
  /** What PoB compares items against: "auto" (character if any, else the guide build), or a fixed choice. */
  pobCompare?: "auto" | "character" | "guide";
  /** Calculations: PoEssential's own, auto-updated PoB copy ("managed", default) or the player's install. */
  pobEngine?: "managed" | "install";
  /** What item comparisons count as DPS: every skill (default) or one skill, by name. */
  pobDps?: { mode: "full" | "skill"; skill?: string };
  /** Loot filter generator options and the last file written. */
  lootFilter?: {
    folder?: string;
    base?: string;
    style?: string;
    fromGuide?: boolean;
    fromCharacter?: boolean;
    /** Before 0.9: similar bases, the same number of tiers both ways. Read as tiersBelow and tiersAbove. */
    tiers?: 0 | 1 | 2 | 3;
    tiersBelow?: number;
    tiersAbove?: number;
    colour?: string;
    /** The player's own look per kind of drop (cleaned by lootFilter.ts's cleanLooks when read). */
    looks?: Looks;
    /** How everything else looks: settings over the main filter (cleaned by filterAdjust.ts when read). */
    adjust?: Adjust;
    /** Bases switched on or off by hand, per guide + character (see picksKey), last changed last. */
    picks?: Record<string, FilterPicks>;
    /** The filter file's name, without ".filter". */
    fileName?: string;
    /** The rarities to highlight; every one when left out. */
    rarities?: Rarity[];
    /** When normal and magic build bases show (lootFilter.ts's PlainMode); "levelling" when left out. */
    plain?: PlainMode;
    /** With plain "crafting": which bases lose their levelling highlight (all when left out). */
    levellingHide?: LevellingHide;
    lastFile?: string;
    lastAt?: string;
    /** A fingerprint of what that file does, to tell when it's out of date (lootFilterFiles.ts). */
    lastPrint?: string;
  };
  /** When the installer's choices file that was last applied was written (see applyInstallerChoices). */
  installerChoicesAt?: number;
  /** The guide before the last import, so an import can be undone. */
  previousGuide?: { guide: StoredGuide; selection?: Selection };
  /** How many times the overlay has been shown (key hints show for the first few). */
  overlayShows?: number;
  /** The same for the price check's pop-up. */
  priceShows?: number;
  /** Which targets items are checked against: the guide's gear (with edits) or the player's own list. */
  targetMode?: "guide" | "custom";
  /** The player's own per-slot targets ("My own list"). */
  customTargets?: Record<string, SlotTarget>;
  /** Edits over a guide's gear, per guide + loadout ("<hash>:<loadoutKey>"); null hides a slot. */
  targetEdits?: Record<string, Record<string, SlotTarget | null>>;
  /** The start screen was answered (or skipped). */
  setupDone?: boolean;
  /** How many tiers below the guide's roll still count as a match (default 2). */
  tierSlack?: 0 | 1 | 2;
  /** Item pictures in the settings window (downloaded once and cached). Default on. */
  itemArt?: boolean;
  /** Download the guide's link again now and then, and take its changes. Default on. */
  guideAutoUpdate?: boolean;
  /** The league the trade site searches in (Guide gap's Trade search), as the site names it. */
  tradeLeague?: string;
  /** Trade searches (Item targets, Guide gap): which listings the trade site shows (its Status filter). */
  tradeStatus?: TradeStatus;
  /** The price check's key; "" when the player removed it. See priceHotkey(). */
  priceHotkey?: string;
  /** The key that travels to the hideout; "" when the player removed it. See hideoutHotkey(). */
  hideoutHotkey?: string;
  /** Price check: search the trade site for listings. Default on. */
  priceSearch?: boolean;
  /** Price check: only listings priced in this currency. Default any. */
  priceCurrency?: PriceCurrency;
  /** Price check: how far below the item's own numbers the minimums start, in percent. Default 0: its own numbers. */
  priceMargin?: PriceMargin;
}

export const PRICE_MARGINS = [0, 10, 20] as const;
export type PriceMargin = (typeof PRICE_MARGINS)[number];
export const DEFAULT_PRICE_MARGIN: PriceMargin = 0;
export const validPriceMargin = (v: unknown): PriceMargin | undefined => PRICE_MARGINS.find((m) => m === v);

/** "Priced in", for the price check's searches: any currency, or only listings in one of these. */
export const PRICE_CURRENCIES = ["any", "exalted", "chaos", "divine"] as const;
export type PriceCurrency = (typeof PRICE_CURRENCIES)[number];
export const validPriceCurrency = (v: unknown): PriceCurrency | undefined => PRICE_CURRENCIES.find((c) => c === v);

/** The trade site's Status filter, in its own order and words (the same on PoE1's and PoE2's site). */
export const TRADE_STATUSES = [
  { id: "securable", label: "Instant Buyout" },
  { id: "available", label: "Instant Buyout and In Person" },
  { id: "onlineleague", label: "In Person (Online in League)" },
  { id: "online", label: "In Person (Online)" },
  { id: "any", label: "Any" },
] as const;
export type TradeStatus = (typeof TRADE_STATUSES)[number]["id"];
/** Instant Buyout: items bought straight from a merchant tab, no whisper. */
export const DEFAULT_TRADE_STATUS: TradeStatus = "securable";

export function validTradeStatus(v: unknown): TradeStatus | undefined {
  return TRADE_STATUSES.find((t) => t.id === v)?.id;
}

/** A tier or two below the guide's roll is a fine item for most players. */
export const DEFAULT_TIER_SLACK = 2;

export const DEFAULT_SETTINGS: Settings = { hotkey: "Ctrl+B" };
const DEFAULT_PRICE_HOTKEY = "Ctrl+G";
/** The same as in Exiled Exchange 2 and Awakened PoE Trade. */
const DEFAULT_HIDEOUT_HOTKEY = "F5";

/** Whether two hotkeys are the same keys, however they're written. */
export function sameHotkey(a: string, b: string): boolean {
  const keys = (s: string) => s.toLowerCase().replace(/control/g, "ctrl").split("+").sort().join("+");
  return keys(a) === keys(b);
}

/** The price check's key ("" = none): Ctrl+G until the player changes it. The item check keeps a key both would have. */
export function priceHotkey(s: Settings): string {
  const key = s.priceHotkey ?? DEFAULT_PRICE_HOTKEY;
  return sameHotkey(key, s.hotkey) ? "" : key;
}

/** The key that travels to the hideout ("" = none): F5 until the player changes it. The item and price checks keep a key they'd share. */
export function hideoutHotkey(s: Settings): string {
  const key = s.hideoutHotkey ?? DEFAULT_HIDEOUT_HOTKEY;
  return sameHotkey(key, s.hotkey) || sameHotkey(key, priceHotkey(s)) ? "" : key;
}

// ---- Validation. settings.json and the settings window's calls are checked field by field, so
// one bad value is dropped instead of stopping the app from starting.

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown, max: number): string | undefined => (typeof v === "string" && v.length <= max ? v : undefined);
const int = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : undefined;
/** Guide and character XML is kept as text; larger than this isn't a real build. */
const MAX_XML_CHARS = 8 * 1024 * 1024;

/** A loadout or set choice, or undefined if it isn't one. */
export function validSelection(v: unknown): Selection | undefined {
  if (!isObj(v)) return undefined;
  if (v.kind === "loadout") {
    const key = str(v.key, 200);
    return key !== undefined ? { kind: "loadout", key } : undefined;
  }
  if (v.kind === "sets" && isObj(v.choice)) {
    const c = v.choice;
    const choice: SetChoice = {};
    for (const k of ["treeSpecIndex", "itemSetId", "skillSetId", "configSetId"] as const) {
      const n = int(c[k], 0, 1_000_000);
      if (n !== undefined) choice[k] = n;
    }
    return { kind: "sets", choice };
  }
  return undefined;
}

/**
 * A local, absolute folder path. Network shares (\\server\share) are refused: the PoB folder
 * decides which DLL is loaded. Windows paths need a drive letter; elsewhere, an absolute path.
 */
export function localFolder(v: unknown, platform: NodeJS.Platform = process.platform): string | undefined {
  const s = str(v, 500)?.trim();
  if (!s || /^[\\/]{2}/.test(s)) return undefined;
  if (platform === "win32") return win32.isAbsolute(s) && /^[A-Za-z]:[\\/]/.test(s) ? s : undefined;
  return posix.isAbsolute(s) && !s.includes("\0") ? s : undefined;
}

function validGuide(v: unknown): StoredGuide | undefined {
  if (!isObj(v)) return undefined;
  const xml = str(v.xml, MAX_XML_CHARS);
  const hash = str(v.hash, 128);
  if (!xml || !hash) return undefined;
  return {
    input: str(v.input, 4 * 1024 * 1024) ?? "",
    sourceLabel: str(v.sourceLabel, 300) ?? "Build",
    xml,
    hash,
    importedAt: str(v.importedAt, 64) ?? new Date(0).toISOString(),
    ...(isoDate(v.checkedAt) ? { checkedAt: isoDate(v.checkedAt) } : {}),
    ...(isoDate(v.updatedAt) ? { updatedAt: isoDate(v.updatedAt) } : {}),
    ...(str(v.skippedHash, 128) ? { skippedHash: str(v.skippedHash, 128) } : {}),
    ...(Number.isInteger(v.reader) && (v.reader as number) > 0 && (v.reader as number) < 1000 ? { reader: v.reader as number } : {}),
  };
}

/** A date as toISOString() writes it, or undefined. */
function isoDate(v: unknown): string | undefined {
  const s = str(v, 40);
  return s && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(s) && Number.isFinite(Date.parse(s)) ? s : undefined;
}

function validCharacter(v: unknown): StoredCharacter | undefined {
  const g = validGuide(v);
  if (!g || !isObj(v)) return undefined;
  const id = str(v.id, 100);
  if (!id) return undefined;
  const file = str(v.file, 1000);
  const fileMtime = typeof v.fileMtime === "number" && Number.isFinite(v.fileMtime) ? v.fileMtime : undefined;
  const a = isObj(v.account) ? v.account : undefined;
  const account =
    a && str(a.file, 1000) && str(a.name, 100) && typeof a.mtime === "number" && Number.isFinite(a.mtime) && str(a.engine, 1000) !== undefined
      ? { file: a.file as string, name: a.name as string, mtime: a.mtime, engine: a.engine as string }
      : undefined;
  const missingSkills = Array.isArray(v.missingSkills) ? v.missingSkills.map((x) => str(x, 100)).filter((x): x is string => !!x).slice(0, 30) : [];
  return {
    ...g,
    id,
    ...(file ? { file } : {}),
    ...(fileMtime !== undefined ? { fileMtime } : {}),
    ...(v.auto === true ? { auto: true } : {}),
    ...(account ? { account } : {}),
    ...(missingSkills.length ? { missingSkills } : {}),
  };
}

function validTargets(v: unknown, source: "guide" | "custom"): Record<string, SlotTarget> {
  const out: Record<string, SlotTarget> = {};
  if (!isObj(v)) return out;
  for (const [slot, t] of Object.entries(v).slice(0, 60)) {
    if (slot.length > 60 || !isObj(t)) continue;
    out[slot] = sanitizeTarget(t, slot, source, isObj(t.guideItem) ? (t.guideItem as SlotTarget["guideItem"]) : undefined);
  }
  return out;
}

/** The most guide + character pairs whose loot filter picks are kept. */
const MAX_PICK_SETS = 200;

/**
 * The guide and character in use, as the key of the loot filter's hand-picked bases. A guide from
 * a link goes by the link, so the picks stay when its author updates it.
 */
export function picksKey(s: Settings): string {
  const g = s.guide;
  const c = s.characters?.find((x) => x.id === s.activeCharacterId) ?? s.characters?.[0];
  const guide = g ? (g.input ? createHash("sha256").update(g.input).digest("hex") : g.hash) : "";
  return `${guide}|${c?.id ?? ""}`;
}

/** Hand-picked bases, or undefined when there are none. */
function validPicks(v: unknown): FilterPicks | undefined {
  if (!isObj(v)) return undefined;
  const names = (x: unknown) => (Array.isArray(x) ? x.map((n) => str(n, 100)).filter((n): n is string => !!n && !/["\r\n]/.test(n)).slice(0, 400) : []);
  const picks = { extra: names(v.extra), skipped: names(v.skipped) };
  return picks.extra.length || picks.skipped.length ? picks : undefined;
}

/** Keeps only well-formed settings; anything else falls back to its default. */
export function validateSettings(raw: unknown): Settings {
  const r = isObj(raw) ? raw : {};
  const s: Settings = { hotkey: str(r.hotkey, 60)?.trim() || DEFAULT_SETTINGS.hotkey };
  const guide = validGuide(r.guide);
  if (guide) s.guide = guide;
  const selection = validSelection(r.selection);
  if (selection) s.selection = selection;
  const level = int(r.level, 1, 100);
  if (level !== undefined) s.level = level;
  const legacy = validGuide(r.character);
  if (legacy) s.character = legacy;
  if (Array.isArray(r.characters)) {
    const list = r.characters.slice(0, 50).map(validCharacter).filter((c): c is StoredCharacter => !!c);
    if (list.length) s.characters = list;
  }
  const activeId = str(r.activeCharacterId, 100);
  if (activeId) s.activeCharacterId = activeId;
  if (r.characterRemoved === true) s.characterRemoved = true;
  const pobDir = localFolder(r.pobDir);
  if (pobDir) s.pobDir = pobDir;
  if (r.pobEngine === "managed" || r.pobEngine === "install") s.pobEngine = r.pobEngine;
  if (isObj(r.pobDps) && (r.pobDps.mode === "full" || r.pobDps.mode === "skill")) {
    const skill = str(r.pobDps.skill, 100);
    s.pobDps = { mode: r.pobDps.mode, ...(skill ? { skill } : {}) };
  }
  if (r.pobCompare === "auto" || r.pobCompare === "character" || r.pobCompare === "guide") s.pobCompare = r.pobCompare;
  if (isObj(r.lootFilter)) {
    const l = r.lootFilter;
    const lf: NonNullable<Settings["lootFilter"]> = {};
    const folder = localFolder(l.folder);
    if (folder) lf.folder = folder;
    const base = str(l.base, 200);
    if (base && !/[\\/:*?"<>|]/.test(base)) lf.base = base;
    const style = str(l.style, 20);
    if (style && /^[a-z]+$/.test(style)) lf.style = style;
    if (typeof l.fromGuide === "boolean") lf.fromGuide = l.fromGuide;
    if (typeof l.fromCharacter === "boolean") lf.fromCharacter = l.fromCharacter;
    if (l.tiers === 0 || l.tiers === 1 || l.tiers === 2 || l.tiers === 3) lf.tiers = l.tiers;
    for (const key of ["tiersBelow", "tiersAbove"] as const) if (l[key] === 0 || l[key] === 1 || l[key] === 2 || l[key] === 3) lf[key] = l[key];
    const looks = cleanLooks(l.looks);
    if (Object.keys(looks).length) lf.looks = looks;
    const adjust = cleanAdjust(l.adjust);
    if (isAdjusted(adjust)) lf.adjust = adjust;
    const picks: Record<string, FilterPicks> = {};
    for (const [key, v] of isObj(l.picks) ? Object.entries(l.picks).slice(-MAX_PICK_SETS) : []) {
      const p = key.length <= 400 ? validPicks(v) : undefined;
      if (p) picks[key] = p;
    }
    // Earlier versions kept one set of picks for every guide: it goes to the guide and character in use.
    const shared = isObj(l.picks) ? undefined : validPicks(l);
    if (shared) picks[picksKey(s)] = shared;
    if (Object.keys(picks).length) lf.picks = picks;
    const fileName = filterFileName(l.fileName);
    if (fileName) lf.fileName = fileName;
    if (Array.isArray(l.rarities)) lf.rarities = highlightRarities(l.rarities);
    if (plainMode(l.plain) !== "levelling") lf.plain = plainMode(l.plain);
    if (isObj(l.levellingHide)) lf.levellingHide = levellingHide(l.levellingHide);
    if (typeof l.colour === "string" && /^#[0-9a-f]{6}$/i.test(l.colour)) lf.colour = l.colour.toLowerCase();
    const lastFile = str(l.lastFile, 1000);
    if (lastFile) lf.lastFile = lastFile;
    const lastAt = str(l.lastAt, 40);
    if (lastAt) lf.lastAt = lastAt;
    if (typeof l.lastPrint === "string" && /^[0-9a-f]{64}$/.test(l.lastPrint)) lf.lastPrint = l.lastPrint;
    s.lootFilter = lf;
  }
  if (typeof r.installerChoicesAt === "number" && Number.isFinite(r.installerChoicesAt)) s.installerChoicesAt = r.installerChoicesAt;
  if (isObj(r.previousGuide)) {
    const pg = validGuide(r.previousGuide.guide);
    const ps = validSelection(r.previousGuide.selection);
    if (pg) s.previousGuide = { guide: pg, ...(ps ? { selection: ps } : {}) };
  }
  const shows = int(r.overlayShows, 0, Number.MAX_SAFE_INTEGER);
  if (shows !== undefined) s.overlayShows = shows;
  const priceShows = int(r.priceShows, 0, Number.MAX_SAFE_INTEGER);
  if (priceShows !== undefined) s.priceShows = priceShows;
  if (r.targetMode === "guide" || r.targetMode === "custom") s.targetMode = r.targetMode;
  const custom = validTargets(r.customTargets, "custom");
  if (Object.keys(custom).length) s.customTargets = custom;
  if (isObj(r.targetEdits)) {
    const edits: Record<string, Record<string, SlotTarget | null>> = {};
    for (const [key, e] of Object.entries(r.targetEdits).slice(0, 200)) {
      if (key.length > 400 || !isObj(e)) continue;
      const set: Record<string, SlotTarget | null> = {};
      for (const [slot, t] of Object.entries(e).slice(0, 60)) {
        if (slot.length > 60) continue;
        if (t === null) set[slot] = null;
        else if (isObj(t)) set[slot] = validTargets({ [slot]: t }, "guide")[slot]!;
      }
      edits[key] = set;
    }
    if (Object.keys(edits).length) s.targetEdits = edits;
  }
  if (r.setupDone === true) s.setupDone = true;
  if (r.tierSlack === 0 || r.tierSlack === 1 || r.tierSlack === 2) s.tierSlack = r.tierSlack;
  if (r.itemArt === false) s.itemArt = false;
  if (r.guideAutoUpdate === false) s.guideAutoUpdate = false;
  const league = validLeague(r.tradeLeague);
  if (league) s.tradeLeague = league;
  const status = validTradeStatus(r.tradeStatus);
  if (status) s.tradeStatus = status;
  const priceKey = str(r.priceHotkey, 60)?.trim();
  if (priceKey !== undefined) s.priceHotkey = priceKey;
  const hideoutKey = str(r.hideoutHotkey, 60)?.trim();
  if (hideoutKey !== undefined) s.hideoutHotkey = hideoutKey;
  if (r.priceSearch === false) s.priceSearch = false;
  const currency = validPriceCurrency(r.priceCurrency);
  if (currency) s.priceCurrency = currency;
  const margin = validPriceMargin(r.priceMargin);
  if (margin !== undefined) s.priceMargin = margin;
  return s;
}

/** A league name as the trade site shows it ("Standard", "Hardcore Mercenaries"…): short, one line, no slashes. */
export function validLeague(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim().replace(/\s+/g, " ");
  return s && s.length <= 60 && !/[\/\\?#%<>"\u0000-\u001f]/.test(s) ? s : undefined;
}

export class SettingsStore {
  private readonly file: string;
  private current: Settings;
  /** Set when settings.json couldn't be read and was set aside (shown in Settings). */
  readonly problem?: string;

  constructor(dir: string) {
    this.file = join(dir, "settings.json");
    const { settings, problem } = this.read();
    this.current = settings;
    if (problem) this.problem = problem;
  }

  get(): Settings {
    return this.current;
  }

  update(patch: Partial<Settings>): Settings {
    this.current = { ...this.current, ...patch };
    this.write();
    return this.current;
  }

  private read(): { settings: Settings; problem?: string } {
    let text: string;
    try {
      text = readFileSync(this.file, "utf8");
    } catch {
      return { settings: { ...DEFAULT_SETTINGS } }; // first run
    }
    try {
      return { settings: validateSettings(JSON.parse(text)) };
    } catch {
      // Unreadable: keep a copy instead of overwriting it on the next save.
      const backup = `${this.file}.unreadable-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      try {
        copyFileSync(this.file, backup);
      } catch {
        /* best effort */
      }
      return { settings: { ...DEFAULT_SETTINGS }, problem: `Your settings file couldn't be read, so PoEssential started fresh. The old file was kept as ${basename(backup)}.` };
    }
  }

  private write(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.current, null, 2));
    renameSync(tmp, this.file);
  }
}
