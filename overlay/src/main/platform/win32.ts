/**
 * The few Windows calls the overlay needs, through koffi (no compiled addon):
 *  - which window is in front (so the hotkey is only active while PoE is),
 *  - sending one Ctrl+C, or one chat command, to the game when the user presses a hotkey,
 *  - the clipboard change counter, and putting the user's text back marked as private.
 *
 * GGG's overlay/macro rules: one action per manual key press, no timers or screen reading as
 * triggers, no memory reading. This module only looks at the foreground window's title and
 * process name and sends a single item copy or chat command when asked.
 */
import { createRequire } from "node:module";
import type { ForegroundInfo } from "./types.js";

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
  MapVirtualKeyW: Fn;
  GetClipboardSequenceNumber: Fn;
  OpenClipboard: Fn;
  EmptyClipboard: Fn;
  SetClipboardData: Fn;
  CloseClipboard: Fn;
  RegisterClipboardFormatW: Fn;
  GlobalAlloc: Fn;
  GlobalLock: Fn;
  GlobalUnlock: Fn;
  GlobalFree: Fn;
  RtlMoveMemory: Fn;
  GetDriveTypeW: Fn;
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
      MapVirtualKeyW: user32.func("uint32_t __stdcall MapVirtualKeyW(uint32_t code, uint32_t mapType)"),
      GetClipboardSequenceNumber: user32.func("uint32_t __stdcall GetClipboardSequenceNumber()"),
      OpenClipboard: user32.func("bool __stdcall OpenClipboard(intptr_t hWnd)"),
      EmptyClipboard: user32.func("bool __stdcall EmptyClipboard()"),
      SetClipboardData: user32.func("void* __stdcall SetClipboardData(uint32_t format, void* hMem)"),
      CloseClipboard: user32.func("bool __stdcall CloseClipboard()"),
      RegisterClipboardFormatW: user32.func("uint32_t __stdcall RegisterClipboardFormatW(const char16_t* name)"),
      GlobalAlloc: kernel32.func("void* __stdcall GlobalAlloc(uint32_t flags, uintptr_t bytes)"),
      GlobalLock: kernel32.func("void* __stdcall GlobalLock(void* h)"),
      GlobalUnlock: kernel32.func("bool __stdcall GlobalUnlock(void* h)"),
      GlobalFree: kernel32.func("void* __stdcall GlobalFree(void* h)"),
      RtlMoveMemory: kernel32.func("void __stdcall RtlMoveMemory(void* dst, const void* src, uintptr_t len)"),
      GetDriveTypeW: kernel32.func("uint32_t __stdcall GetDriveTypeW(const char16_t* root)"),
    };
  } catch (err) {
    loadError = err instanceof Error ? err.message : String(err);
    console.error("[win32] koffi unavailable:", err);
    api = null;
  }
  return api;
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

const DRIVE_REMOTE = 4;

/**
 * Whether a path ("Z:\...") is on a network drive, including a network share mapped to a
 * drive letter. Without the Windows helper it can't tell and says no (UNC paths are refused
 * separately, see localFolder in store.ts).
 */
export function isNetworkDrive(path: string): boolean {
  const a = load();
  const root = /^[A-Za-z]:[\\/]/.exec(path)?.[0];
  if (!a || !root) return false;
  return (a.GetDriveTypeW(`${root.slice(0, 2)}\\`) as number) === DRIVE_REMOTE;
}

/** Windows' clipboard change counter (undefined without the helper). Reading it changes nothing. */
export function clipboardSequence(): number | undefined {
  const a = load();
  return a ? (a.GetClipboardSequenceNumber() as number) : undefined;
}

const CF_UNICODETEXT = 13;
const GMEM_MOVEABLE = 0x0002;

/**
 * Puts text back on the clipboard marked as private: Windows clipboard history, cloud
 * clipboard sync and clipboard monitors skip it (the formats password managers use).
 * `owner` is a window handle of this app. Returns false if the clipboard couldn't be written.
 */
export function writePrivateText(text: string, owner: bigint): boolean {
  const a = load();
  if (!a) return false;
  if (!a.OpenClipboard(owner)) return false;
  try {
    if (!a.EmptyClipboard()) return false;
    const put = (format: number, data: Buffer): boolean => {
      const h = a.GlobalAlloc(GMEM_MOVEABLE, Math.max(1, data.length));
      if (!h) return false;
      const p = a.GlobalLock(h);
      if (!p) {
        a.GlobalFree(h);
        return false;
      }
      if (data.length) a.RtlMoveMemory(p, data, data.length);
      a.GlobalUnlock(h);
      // On success the clipboard owns the memory; on failure it's still ours to free.
      if (!a.SetClipboardData(format, h)) {
        a.GlobalFree(h);
        return false;
      }
      return true;
    };
    const fmt = (name: string) => a.RegisterClipboardFormatW(name) as number;
    const zero = Buffer.alloc(4); // DWORD 0 = "no"
    put(fmt("ExcludeClipboardContentFromMonitorProcessing"), zero);
    put(fmt("CanIncludeInClipboardHistory"), zero);
    put(fmt("CanUploadToCloudClipboard"), zero);
    return put(CF_UNICODETEXT, Buffer.from(`${text}\0`, "utf16le"));
  } finally {
    a.CloseClipboard();
  }
}

const VK = { RETURN: 0x0d, SHIFT: 0x10, CONTROL: 0x11, MENU: 0x12, LCONTROL: 0xa2, C: 0x43, V: 0x56 } as const;
const KEYUP = 0x0002;
/** MapVirtualKeyW: virtual key to the keyboard's scan code (for the current layout). */
const MAPVK_VK_TO_VSC = 0;
/** How long Ctrl stays down after C: the game can drop a release that comes at once. */
const RELEASE_DELAY_MS = 10;
/** How long to wait for the hotkey's Ctrl, Alt or Shift to come up before typing in chat. */
const MODIFIER_RELEASE_TIMEOUT_MS = 1500;

const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Each key goes with its real scan code, as a key on the keyboard would: with scan code 0 the game can miss which key went up. */
function keyboard(a: Api) {
  const scan = (vk: number) => ((a.MapVirtualKeyW(vk, MAPVK_VK_TO_VSC) as number) ?? 0) & 0xff;
  return {
    held: (vk: number) => ((a.GetAsyncKeyState(vk) as number) & 0x8000) !== 0,
    key: (vk: number, flags: number) => a.keybd_event(vk, scan(vk), flags, 0),
  };
}

/**
 * Sends Ctrl+C (item copy) once. PoE2's plain Ctrl+C now copies the full advanced text (affix
 * headers and tiers), so no Alt is sent: Alt over an item pins its tooltip to the screen.
 * Ctrl, if the user still holds it from the hotkey, is reused; otherwise it's pressed here and
 * let go shortly after C.
 */
export async function sendItemCopy(): Promise<boolean> {
  const a = load();
  if (!a) return false;
  const { held, key } = keyboard(a);
  const pressCtrl = !held(VK.CONTROL);
  if (pressCtrl) key(VK.LCONTROL, 0);
  key(VK.C, 0);
  key(VK.C, KEYUP);
  if (pressCtrl) {
    await delay(RELEASE_DELAY_MS);
    key(VK.LCONTROL, KEYUP);
  }
  return true;
}

/**
 * Sends what's on the clipboard as one chat message: Enter opens the chat, Ctrl+V pastes over
 * what's in it, Enter sends. A Ctrl, Alt or Shift still held from the hotkey would change those
 * keys (Ctrl+Enter answers the last whisper), so it waits for them to come up first, and types
 * nothing if the player has left the game meanwhile (Alt+Tab).
 */
export async function sendChatPaste(inFront: () => boolean): Promise<boolean> {
  const a = load();
  if (!a) return false;
  const { held, key } = keyboard(a);
  const started = Date.now();
  while (held(VK.CONTROL) || held(VK.MENU) || held(VK.SHIFT)) {
    if (Date.now() - started > MODIFIER_RELEASE_TIMEOUT_MS) return false;
    await delay(10);
  }
  if (!inFront()) return false;
  const tap = (vk: number) => {
    key(vk, 0);
    key(vk, KEYUP);
  };
  tap(VK.RETURN);
  key(VK.LCONTROL, 0);
  tap(VK.V);
  await delay(RELEASE_DELAY_MS);
  key(VK.LCONTROL, KEYUP);
  tap(VK.RETURN);
  return true;
}
