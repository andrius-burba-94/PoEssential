import { game } from "../game.js";
import type { ForegroundInfo } from "./types.js";

/** Client names of both games: standalone, Steam, Epic, Kakao (32/64-bit). */
const POE_EXE = /^PathOfExile(_x64)?(Steam|EGS|_KG)?(_x64)?\.exe$/i;
/** Steam (Proton) windows of both games on Linux: WM_CLASS "steam_app_<app id>". */
const POE_STEAM_CLASS = /^steam_app_(238960|2694490)$/;

/** The file name of a path, Windows ("C:\...\x.exe") or Linux ("/usr/bin/x"). */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? "";
}

/**
 * Whether the window in front is the game PoEssential runs for. Both games use the same exe
 * names on some clients, so the window title decides: "Path of Exile" or "Path of Exile 2".
 * On Linux the game runs under Wine/Proton: its exe name still comes through, and Steam's
 * window class is a second way to know it.
 */
export function isPoe(info: ForegroundInfo | null, title: RegExp = game().windowTitle): boolean {
  if (!info || !title.test(info.title.trim())) return false;
  return POE_EXE.test(fileName(info.exe)) || (info.wmClass ?? "").split("\0").some((c) => POE_STEAM_CLASS.test(c));
}

/** File name of the foreground program, for diagnostics (no window titles). */
export function exeName(info: ForegroundInfo | null): string {
  return info?.exe ? fileName(info.exe) : info ? "(unknown program)" : "(none)";
}
