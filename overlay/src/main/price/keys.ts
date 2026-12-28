/**
 * Typing a minimum without taking the keyboard focus from the game: while a field is active, the
 * keys that make up a number are caught as global shortcuts, as the panel does with Escape, so
 * they don't reach the game. Tried in PoE2 on Windows; not yet with PoE1 or on Linux.
 */

/** The one switch: false leaves only minus and plus. */
export const TYPING = true;

export type TypedKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "back" | "enter";
const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

/** Each shortcut that is caught, and what it types. Some layouts (French, Belgian, Czech) type digits with Shift. */
const KEYS: readonly (readonly [accelerator: string, key: TypedKey])[] = [
  // The optional ones first: on X11, one that fails can take the keys caught before it with it.
  ["numdec", "."],
  [".", "."],
  [",", "."],
  ...DIGITS.flatMap((d) => [[`Shift+${d}`, d], [`num${d}`, d]] as const),
  ...DIGITS.map((d) => [d, d] as const),
  ["Backspace", "back"],
  ["Return", "enter"],
];
/** Without these there's no typing; the others are left out when they can't be caught. */
const REQUIRED = new Set<string>([...DIGITS, "Backspace", "Return"]);

/** Electron's globalShortcut, or a stand-in. */
export interface Shortcuts {
  register(accelerator: string, fn: () => void): boolean;
  unregister(accelerator: string): void;
}

export class CaughtKeys {
  private held: string[] = [];

  constructor(private readonly shortcuts: Shortcuts) {}

  /** Catches the keys: false when a required one is taken (nothing is caught then). */
  catch(onKey: (key: TypedKey) => void): boolean {
    this.release();
    if (!TYPING) return false;
    for (const [accelerator, key] of KEYS) {
      let ok = false;
      try {
        ok = this.shortcuts.register(accelerator, () => onKey(key));
      } catch {
        /* not a key this system can catch */
      }
      if (ok) this.held.push(accelerator);
      else if (REQUIRED.has(accelerator)) {
        this.release();
        return false;
      }
    }
    return true;
  }

  /** Gives every caught key back to the game. */
  release(): void {
    const held = this.held;
    this.held = [];
    for (const accelerator of held) {
      try {
        this.shortcuts.unregister(accelerator);
      } catch {
        /* go on with the rest */
      }
    }
  }
}

/** The field's text after a key. `fresh`: nothing typed yet, so the first key replaces the old number. */
export function typeKey(text: string, key: TypedKey, fresh: boolean): string {
  if (key === "enter") return text;
  if (key === "back") return fresh ? "" : text.slice(0, -1);
  const now = fresh ? "" : text;
  if (now.length >= 6 || (key === "." && now.includes("."))) return now;
  return key === "." && !now ? "0." : now + key;
}
