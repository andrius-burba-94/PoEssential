/** The window in front, as the platform helpers see it (see win32.ts and linux.ts). */
export interface ForegroundInfo {
  title: string;
  /**
   * The program's path. Windows: the .exe. Linux: the process's first argument, which for a
   * game under Wine/Proton is its Windows path (e.g. "S:\steamapps\...\PathOfExileSteam.exe").
   */
  exe: string;
  pid: number;
  /** Linux (X11): WM_CLASS, e.g. "steam_app_2694490" for PoE2 on Steam. */
  wmClass?: string;
}

/** What the overlay needs from the system: same calls on every platform. */
export interface PlatformHelper {
  helperStatus(): { loaded: boolean; error?: string };
  foregroundWindow(): ForegroundInfo | null;
  isNetworkDrive(path: string): boolean;
  clipboardSequence(): number | undefined;
  writePrivateText(text: string, owner: bigint): boolean;
  sendItemCopy(): Promise<boolean>;
  /** Opens the game's chat, pastes the clipboard and sends it. `inFront` is asked right before typing. False: nothing was typed. */
  sendChatPaste(inFront: () => boolean): Promise<boolean>;
}
