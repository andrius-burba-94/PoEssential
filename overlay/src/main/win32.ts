/**
 * The few Windows calls the overlay needs, through koffi (no compiled addon):
 *  - which window is in front (so the hotkey is only active while PoE is),
 *  - sending one Ctrl+Alt+C to the game when the user presses the hotkey.
 *
 * GGG's overlay/macro rules: one action per manual key press, no timers or screen reading as
 * triggers, no memory reading. This module only looks at the foreground window's title and
 * process name and sends a single copy keystroke when asked.
 */
import { createRequire } from "node:module";
import { basename } from "node:path";

const require = createRequire(import.meta.url);

type Fn = (...args: unknown[]) => unknown;
interface Api {
  GetForegroundWindow: Fn;
  GetWindowTextW: Fn;
  GetWindowThreadProcessId: Fn;
  OpenProcess: Fn;
  QueryFullProcessImageNameW: Fn;
  CloseHandle: Fn;
  GetAsyncKeyState: Fn;
  keybd_event: Fn;
}

let api: Api | null | undefined;
let loadError: string | undefined;

/** Whether the Windows helper (koffi) loaded, and why not. */
export function helperStatus(): { loaded: boolean; error?: string } {
  return { loaded: !!load(), ...(loadError ? { error: loadError } : {}) };
}

function load(): Api | null {
  if (api !== undefined) return api;
  if (process.platform !== "win32") {
    loadError = "Only Windows is supported.";
    return (api = null);
  }
  try {
    const koffi = require("koffi");
    const user32 = koffi.load("user32.dll");
    const kernel32 = koffi.load("kernel32.dll");
    api = {
      GetForegroundWindow: user32.func("void* __stdcall GetForegroundWindow()"),
      GetWindowTextW: user32.func("int __stdcall GetWindowTextW(void* hWnd, void* buf, int max)"),
      GetWindowThreadProcessId: user32.func("uint32_t __stdcall GetWindowThreadProcessId(void* hWnd, void* pid)"),
      OpenProcess: kernel32.func("void* __stdcall OpenProcess(uint32_t access, bool inherit, uint32_t pid)"),
      QueryFullProcessImageNameW: kernel32.func("bool __stdcall QueryFullProcessImageNameW(void* h, uint32_t flags, void* buf, void* size)"),
      CloseHandle: kernel32.func("bool __stdcall CloseHandle(void* h)"),
      GetAsyncKeyState: user32.func("int16_t __stdcall GetAsyncKeyState(int vKey)"),
      keybd_event: user32.func("void __stdcall keybd_event(uint8_t vk, uint8_t scan, uint32_t flags, uintptr_t extra)"),
    };
  } catch (err) {
    loadError = err instanceof Error ? err.message : String(err);
    console.error("[win32] koffi unavailable:", err);
    api = null;
  }
  return api;
}

export interface ForegroundInfo {
  title: string;
  exe: string;
  pid: number;
}

const exeCache = new Map<number, string>();

export function foregroundWindow(): ForegroundInfo | null {
  const a = load();
  if (!a) return null;
  const hwnd = a.GetForegroundWindow();
  if (!hwnd) return null;
  const titleBuf = Buffer.alloc(1024);
  const len = a.GetWindowTextW(hwnd, titleBuf, 512) as number;
  const pidBuf = Buffer.alloc(4);
  a.GetWindowThreadProcessId(hwnd, pidBuf);
  const pid = pidBuf.readUInt32LE(0);
  let exe = exeCache.get(pid);
  if (exe === undefined) {
    exe = "";
    const h = a.OpenProcess(0x1000 /* PROCESS_QUERY_LIMITED_INFORMATION */, false, pid);
    if (h) {
      const nameBuf = Buffer.alloc(2048);
      const size = Buffer.alloc(4);
      size.writeUInt32LE(1024, 0);
      if (a.QueryFullProcessImageNameW(h, 0, nameBuf, size)) exe = nameBuf.toString("utf16le", 0, size.readUInt32LE(0) * 2);
      a.CloseHandle(h);
    }
    if (exeCache.size > 200) exeCache.clear();
    exeCache.set(pid, exe);
  }
  return { title: titleBuf.toString("utf16le", 0, len * 2), exe, pid };
}

/** PoE1 client names: standalone, Steam, Epic, Kakao (32/64-bit). PoE2 is excluded by its title. */
const POE_EXE = /^PathOfExile(_x64)?(Steam|EGS|_KG)?(_x64)?\.exe$/i;

export function isPoe(info: ForegroundInfo | null): boolean {
  if (!info) return false;
  // PoE2 shares exe names on some clients; its window title says "Path of Exile 2".
  return POE_EXE.test(basename(info.exe)) && /^Path of Exile$/i.test(info.title.trim());
}

/** File name of the foreground program, for diagnostics (no window titles). */
export function exeName(info: ForegroundInfo | null): string {
  return info?.exe ? basename(info.exe) : info ? "(unknown program)" : "(none)";
}

const VK = { CONTROL: 0x11, MENU: 0x12, C: 0x43 } as const;
const KEYUP = 0x0002;

/**
 * Sends Ctrl+Alt+C (advanced item copy) once. Modifiers the user is still holding from the
 * hotkey are reused; the rest are pressed and released here.
 */
export function sendAdvancedCopy(): boolean {
  const a = load();
  if (!a) return false;
  const held = (vk: number) => ((a.GetAsyncKeyState(vk) as number) & 0x8000) !== 0;
  const pressed: number[] = [];
  for (const vk of [VK.CONTROL, VK.MENU]) {
    if (!held(vk)) {
      a.keybd_event(vk, 0, 0, 0);
      pressed.push(vk);
    }
  }
  a.keybd_event(VK.C, 0, 0, 0);
  a.keybd_event(VK.C, 0, KEYUP, 0);
  for (const vk of pressed.reverse()) a.keybd_event(vk, 0, KEYUP, 0);
  return true;
}
