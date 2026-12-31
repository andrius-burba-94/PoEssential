import { appendFileSync, mkdirSync, statSync, renameSync } from "node:fs";
import { dirname } from "node:path";

/**
 * Small diagnostics log (userData/overlay.log) and live status for the settings window.
 * Privacy: for programs other than PoE only the executable's file name is recorded, never
 * window titles.
 */
export interface DiagState {
  helperLoaded: boolean;
  helperError?: string;
  foregroundExe?: string;
  poeActive: boolean;
  hotkey: string;
  hotkeyRegistered: boolean;
  hotkeyError?: string;
  priceHotkeyRegistered?: boolean;
  priceHotkeyError?: string;
  hideoutHotkeyRegistered?: boolean;
  hideoutHotkeyError?: string;
  lastPress?: { at: string; outcome: string };
  logFile: string;
}

const MAX_LOG_BYTES = 512 * 1024;
const MAX_LINE = 2000;

export class Diagnostics {
  readonly state: DiagState;
  private written = 0;

  constructor(private readonly file: string, hotkey: string) {
    this.state = { helperLoaded: false, poeActive: false, hotkey, hotkeyRegistered: false, logFile: file };
    try {
      mkdirSync(dirname(file), { recursive: true });
      this.written = statSync(file, { throwIfNoEntry: false })?.size ?? 0;
      this.rotateIfFull();
    } catch {
      /* ignore */
    }
  }

  /** Keeps the log small while the app runs for days: the full log becomes overlay.log.old. */
  private rotateIfFull(): void {
    if (this.written <= MAX_LOG_BYTES) return;
    renameSync(this.file, `${this.file}.old`);
    this.written = 0;
  }

  log(event: string, detail?: unknown): void {
    let text = detail === undefined ? "" : ` ${typeof detail === "string" ? detail : JSON.stringify(detail)}`;
    if (text.length > MAX_LINE) text = `${text.slice(0, MAX_LINE)}…`;
    const line = `${new Date().toISOString()} ${event}${text}\n`;
    try {
      appendFileSync(this.file, line);
      this.written += Buffer.byteLength(line);
      this.rotateIfFull();
    } catch {
      /* ignore */
    }
    console.log(line.trimEnd());
  }

  press(outcome: string): void {
    this.state.lastPress = { at: new Date().toLocaleTimeString(), outcome };
    this.log("hotkey-press", outcome);
  }
}
