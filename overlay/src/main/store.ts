import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SetChoice, SlotTarget } from "@poe-build-checker/importer";

export interface StoredGuide {
  /** What the user pasted (link or code); XML is kept so no download is needed on start. */
  input: string;
  sourceLabel: string;
  xml: string;
  hash: string;
  importedAt: string;
}

export interface StoredCharacter extends StoredGuide {
  id: string;
  /** Absolute path of the PoB build file it came from; it's re-read when the file changes. */
  file?: string;
  fileMtime?: number;
  /** Picked automatically (latest PoB save) rather than by the user. */
  auto?: boolean;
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
  /** Path of Building install folder, if not in the default place. */
  pobDir?: string;
  /** The guide before the last import, so an import can be undone. */
  previousGuide?: { guide: StoredGuide; selection?: Selection };
  /** How many times the overlay has been shown (key hints show for the first few). */
  overlayShows?: number;
  /** Which targets items are checked against: the guide's gear (with edits) or the player's own list. */
  targetMode?: "guide" | "custom";
  /** The player's own per-slot targets ("My own list"). */
  customTargets?: Record<string, SlotTarget>;
  /** Edits over a guide's gear, per guide + loadout ("<hash>:<loadoutKey>"); null hides a slot. */
  targetEdits?: Record<string, Record<string, SlotTarget | null>>;
  /** The start screen was answered (or skipped). */
  setupDone?: boolean;
}

export const DEFAULT_SETTINGS: Settings = { hotkey: "Ctrl+D" };

export class SettingsStore {
  private readonly file: string;
  private current: Settings;

  constructor(dir: string) {
    this.file = join(dir, "settings.json");
    this.current = this.read();
  }

  get(): Settings {
    return this.current;
  }

  update(patch: Partial<Settings>): Settings {
    this.current = { ...this.current, ...patch };
    this.write();
    return this.current;
  }

  private read(): Settings {
    try {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(readFileSync(this.file, "utf8")) as Partial<Settings>) };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  private write(): void {
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.current, null, 2));
    renameSync(tmp, this.file);
  }
}
