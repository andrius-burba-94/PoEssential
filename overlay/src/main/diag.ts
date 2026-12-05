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
  lastPress?: { at: string; outcome: string };
  logFile: string;
}

export class Diagnostics {
  readonly state: DiagState;

  constructor(private readonly file: string, hotkey: string) {
    this.state = { helperLoaded: false, poeActive: false, hotkey, hotkeyRegistered: false, logFile: file };
    try {
      mkdirSync(dirname(file), { recursive: true });
      if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 512 * 1024) renameSync(file, `${file}.old`);
    } catch {
      /* ignore */
    }
  }

  log(event: string, detail?: unknown): void {
    const line = `${new Date().toISOString()} ${event}${detail === undefined ? "" : ` ${typeof detail === "string" ? detail : JSON.stringify(detail)}`}\n`;
    try {
      appendFileSync(this.file, line);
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
