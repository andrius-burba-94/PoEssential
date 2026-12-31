/**
 * The few Linux calls the overlay needs, through koffi (no compiled addon), using X11.
 *
 * Path of Exile runs under Wine/Proton as an X11 window (through Xwayland on a Wayland desktop),
 * and PoEssential runs as an X11 app too (see main.ts), so one X server sees the game's window,
 * its keyboard input and the clipboard:
 *  - which window has the keyboard (so the hotkey is only active while PoE has it),
 *  - sending one Ctrl+C, or one chat command, to the game when the user presses a hotkey (XTest),
 *  - a clipboard change counter (XFixes selection events).
 *
 * GGG's overlay/macro rules: one action per manual key press, no timers or screen reading as
 * triggers, no memory reading. This module only reads the focused window's title, class and
 * process name, and sends a single item copy or chat command when asked.
 */
import { readFileSync, readlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { posix } from "node:path";
import type { ForegroundInfo } from "./types.js";

const require = createRequire(import.meta.url);

type Fn = (...args: unknown[]) => unknown;
interface X11 {
  dpy: unknown;
  root: number;
  /** koffi.decode: copies native memory (koffi.view isn't allowed in Electron). */
  decode: (ptr: unknown, type: string, len: number) => ArrayLike<number>;
  XInternAtom: Fn;
  XGetInputFocus: Fn;
  XQueryTree: Fn;
  XGetWindowProperty: Fn;
  XFree: Fn;
  XPending: Fn;
  XNextEvent: Fn;
  XFlush: Fn;
  XSync: Fn;
  XKeysymToKeycode: Fn;
  XQueryKeymap: Fn;
  XTestFakeKeyEvent: Fn;
  atoms: Record<
    "_NET_ACTIVE_WINDOW" | "_NET_WM_NAME" | "UTF8_STRING" | "WM_NAME" | "WM_CLASS" | "_NET_WM_PID" | "CLIPBOARD" | "_NET_WM_STATE" | "_NET_WM_STATE_FOCUSED" | "_NET_SUPPORTED",
    number
  >;
  /** The window manager keeps _NET_WM_STATE_FOCUSED up to date (KWin does). */
  wmMarksFocus?: boolean;
  /** XFixes' first event number (XFixesSelectionNotify = base + 0); undefined without XFixes. */
  fixesEventBase?: number;
}

let x: X11 | null | undefined;
let loadError: string | undefined;
/** Clipboard owner changes seen so far (XFixes). */
let clipboardChanges = 0;

/** Whether the X11 helper loaded, and why not. */
export function helperStatus(): { loaded: boolean; error?: string } {
  return { loaded: !!load(), ...(loadError ? { error: loadError } : {}) };
}

function load(): X11 | null {
  if (x !== undefined) return x;
  if (!process.env.DISPLAY) {
    loadError = "No X11 display (DISPLAY isn't set). PoEssential needs X11 or Xwayland to see the game.";
    return (x = null);
  }
  try {
    const koffi = require("koffi");
    const xlib = koffi.load("libX11.so.6");
    const xtst = koffi.load("libXtst.so.6");
    const XOpenDisplay = xlib.func("void* XOpenDisplay(const char* name)");
    const dpy = XOpenDisplay(null);
    if (!dpy) throw new Error(`Couldn't open the X11 display ${process.env.DISPLAY}.`);
    const XInternAtom = xlib.func("unsigned long XInternAtom(void* dpy, const char* name, int onlyIfExists)");
    const atom = (name: string) => Number(XInternAtom(dpy, name, 0));
    const api: X11 = {
      dpy,
      root: Number(xlib.func("unsigned long XDefaultRootWindow(void* dpy)")(dpy)),
      decode: (ptr, type, len) => koffi.decode(ptr, type, len),
      XInternAtom,
      XGetInputFocus: xlib.func("int XGetInputFocus(void* dpy, _Out_ unsigned long* focus, _Out_ int* revert)"),
      XQueryTree: xlib.func(
        "int XQueryTree(void* dpy, unsigned long w, _Out_ unsigned long* root, _Out_ unsigned long* parent, _Out_ void** children, _Out_ unsigned int* n)",
      ),
      XGetWindowProperty: xlib.func(
        "int XGetWindowProperty(void* dpy, unsigned long w, unsigned long prop, long offset, long length, int del, unsigned long reqType, " +
          "_Out_ unsigned long* actualType, _Out_ int* actualFormat, _Out_ unsigned long* nitems, _Out_ unsigned long* bytesAfter, _Out_ void** data)",
      ),
      // Out-pointers come back as addresses (BigInt), so XFree takes one.
      XFree: xlib.func("int XFree(uintptr_t data)"),
      XPending: xlib.func("int XPending(void* dpy)"),
      XNextEvent: xlib.func("int XNextEvent(void* dpy, void* event)"),
      XFlush: xlib.func("int XFlush(void* dpy)"),
      XSync: xlib.func("int XSync(void* dpy, int discard)"),
      XKeysymToKeycode: xlib.func("uint8_t XKeysymToKeycode(void* dpy, unsigned long keysym)"),
      XQueryKeymap: xlib.func("int XQueryKeymap(void* dpy, void* keys)"),
      XTestFakeKeyEvent: xtst.func("int XTestFakeKeyEvent(void* dpy, unsigned int keycode, int isPress, unsigned long delay)"),
      atoms: {
        _NET_ACTIVE_WINDOW: atom("_NET_ACTIVE_WINDOW"),
        _NET_WM_NAME: atom("_NET_WM_NAME"),
        UTF8_STRING: atom("UTF8_STRING"),
        WM_NAME: 39, // predefined atoms (X.h)
        WM_CLASS: 67,
        _NET_WM_PID: atom("_NET_WM_PID"),
        CLIPBOARD: atom("CLIPBOARD"),
        _NET_WM_STATE: atom("_NET_WM_STATE"),
        _NET_WM_STATE_FOCUSED: atom("_NET_WM_STATE_FOCUSED"),
        _NET_SUPPORTED: atom("_NET_SUPPORTED"),
      },
    };
    api.wmMarksFocus = atomList(api, api.root, api.atoms._NET_SUPPORTED).includes(api.atoms._NET_WM_STATE_FOCUSED);
    // Clipboard changes, like Windows' clipboard sequence number. Without XFixes the hotkey
    // falls back to clearing the clipboard first (see readItemFromGame in main.ts).
    try {
      const xfixes = koffi.load("libXfixes.so.3");
      const query = xfixes.func("int XFixesQueryExtension(void* dpy, _Out_ int* eventBase, _Out_ int* errorBase)");
      const eventBase = [0];
      if (query(dpy, eventBase, [0])) {
        const select = xfixes.func("void XFixesSelectSelectionInput(void* dpy, unsigned long w, unsigned long selection, unsigned long mask)");
        select(dpy, api.root, api.atoms.CLIPBOARD, 1 /* XFixesSetSelectionOwnerNotifyMask */);
        api.XFlush(dpy);
        api.fixesEventBase = eventBase[0];
      }
    } catch (err) {
      console.error("[linux] XFixes unavailable:", err);
    }
    x = api;
  } catch (err) {
    loadError = err instanceof Error ? err.message : String(err);
    console.error("[linux] X11 unavailable:", err);
    x = null;
  }
  return x;
}

/** Reads all queued X events: only clipboard owner changes are asked for. */
function drainEvents(a: X11): void {
  const ev = Buffer.alloc(192); // sizeof(XEvent)
  while ((a.XPending(a.dpy) as number) > 0) {
    a.XNextEvent(a.dpy, ev);
    if (a.fixesEventBase !== undefined && ev.readInt32LE(0) === a.fixesEventBase) clipboardChanges = (clipboardChanges + 1) >>> 0;
  }
}

/** A window property's raw bytes (format 32 items are C longs: 8 bytes each on 64-bit). */
function property(a: X11, win: number, prop: number, type = 0 /* AnyPropertyType */): { type: number; format: number; bytes: Buffer } | undefined {
  const actualType = [0];
  const format = [0];
  const nitems = [0];
  const after = [0];
  const data: unknown[] = [null];
  if ((a.XGetWindowProperty(a.dpy, win, prop, 0, 4096, 0, type, actualType, format, nitems, after, data) as number) !== 0) return undefined;
  const ptr = data[0];
  if (!ptr) return undefined;
  try {
    const n = Number(nitems[0]);
    const f = Number(format[0]);
    const size = f === 32 ? 8 : f === 16 ? 2 : 1;
    const bytes = n > 0 && f ? Buffer.from(a.decode(ptr, "uint8_t", n * size)) : Buffer.alloc(0);
    return { type: Number(actualType[0]), format: f, bytes };
  } finally {
    a.XFree(ptr);
  }
}

/** A property holding atoms (format 32: one C long each). */
function atomList(a: X11, win: number, prop: number): number[] {
  const p = property(a, win, prop, 4 /* ATOM */);
  if (!p || p.format !== 32) return [];
  const out: number[] = [];
  for (let i = 0; i + 8 <= p.bytes.length; i += 8) out.push(Number(p.bytes.readBigUInt64LE(i)));
  return out;
}

function windowTitle(a: X11, win: number): string {
  const utf8 = property(a, win, a.atoms._NET_WM_NAME, a.atoms.UTF8_STRING);
  if (utf8?.bytes.length) return utf8.bytes.toString("utf8");
  const legacy = property(a, win, a.atoms.WM_NAME);
  return legacy?.bytes.toString("latin1") ?? "";
}

function windowPid(a: X11, win: number): number {
  const p = property(a, win, a.atoms._NET_WM_PID, 6 /* CARDINAL */);
  return p && p.format === 32 && p.bytes.length >= 8 ? Number(p.bytes.readBigUInt64LE(0) & 0xffffffffn) : 0;
}

/** The parent of a window (0 at the root). */
function parentOf(a: X11, win: number): number {
  const root = [0];
  const parent = [0];
  const children: unknown[] = [null];
  const n = [0];
  if (!a.XQueryTree(a.dpy, win, root, parent, children, n)) return 0;
  if (children[0]) a.XFree(children[0]);
  return Number(parent[0]) === Number(root[0]) ? 0 : Number(parent[0]);
}

/**
 * The top-level window that has the keyboard, or 0 when no X11 window does. On a Wayland desktop
 * this is 0 while a native Wayland window is in front (_NET_ACTIVE_WINDOW alone can't tell:
 * it keeps naming the last X11 window).
 */
function focusedTopLevel(a: X11): number {
  const focus = [0];
  a.XGetInputFocus(a.dpy, focus, [0]);
  let win = Number(focus[0]);
  if (win <= 1) return 0; // None or PointerRoot
  // The focus can be a child window: walk up to the one with a title (or the one below the root).
  for (let i = 0; i < 20; i++) {
    if (property(a, win, a.atoms.WM_CLASS)?.bytes.length) return win;
    const parent = parentOf(a, win);
    if (!parent) return win;
    win = parent;
  }
  return win;
}

const cmdCache = new Map<number, string>();

/**
 * The program a window belongs to, from /proc/<pid>/cmdline's first part: under Wine that's the
 * Windows path of the .exe ("S:\steamapps\...\PathOfExileSteam.exe"). Programs can rewrite
 * their command line into one string with spaces (Chromium does), so only a path up to ".exe"
 * is taken from it; for anything else, the real executable (/proc/<pid>/exe). Never arguments.
 */
export function programFrom(cmdline: string, exeLink: () => string): string {
  const first = cmdline.split("\0")[0] ?? "";
  const windowsExe = /^(.*?\.exe)(?=\s|$)/i.exec(first)?.[1];
  if (windowsExe) return windowsExe;
  try {
    return exeLink();
  } catch {
    return "";
  }
}

function programOf(pid: number): string {
  if (!pid) return "";
  let cmd = cmdCache.get(pid);
  if (cmd === undefined) {
    try {
      cmd = programFrom(readFileSync(`/proc/${pid}/cmdline`).toString("utf8"), () => readlinkSync(`/proc/${pid}/exe`));
    } catch {
      cmd = "";
    }
    if (cmdCache.size > 200) cmdCache.clear();
    cmdCache.set(pid, cmd);
  }
  return cmd;
}

export function foregroundWindow(): ForegroundInfo | null {
  const a = load();
  if (!a) return null;
  drainEvents(a); // polled every 300 ms (main.ts): keeps the event queue short
  const win = focusedTopLevel(a);
  if (!win) return null;
  // Second opinion from the window manager, which also knows about Wayland windows: if it marks
  // windows as focused, the one X says has the keyboard must carry that mark.
  if (a.wmMarksFocus && !atomList(a, win, a.atoms._NET_WM_STATE).includes(a.atoms._NET_WM_STATE_FOCUSED)) return null;
  const pid = windowPid(a, win);
  const wmClass = property(a, win, a.atoms.WM_CLASS)?.bytes.toString("latin1").replace(/\0+$/, "");
  return { title: windowTitle(a, win), exe: programOf(pid), pid, ...(wmClass ? { wmClass } : {}) };
}

/** Clipboard owner changes seen so far (undefined without XFixes). Reading it changes nothing. */
export function clipboardSequence(): number | undefined {
  const a = load();
  if (!a || a.fixesEventBase === undefined) return undefined;
  a.XSync(a.dpy, 0); // fetch what the server has sent
  drainEvents(a);
  return clipboardChanges;
}

/**
 * Windows marks restored text private with clipboard formats; Linux clipboard managers read a
 * hint instead, which main.ts sets through Electron (see restoreClipboard). Nothing to do here.
 */
export function writePrivateText(_text: string, _owner: bigint): boolean {
  return false;
}

const XK = { Control_L: 0xffe3, Control_R: 0xffe4, Return: 0xff0d, c: 0x63, v: 0x76 } as const;
/** Shift, Ctrl, Meta, Alt, Super (left and right), AltGr, Mode_switch: may stay down for Ctrl+C. */
const MODIFIER_KEYSYMS = [0xffe1, 0xffe2, 0xffe3, 0xffe4, 0xffe7, 0xffe8, 0xffe9, 0xffea, 0xffeb, 0xffec, 0xfe03, 0xff7e];
/** How long Ctrl stays down after C: the game can drop a release that comes at once. */
const RELEASE_DELAY_MS = 10;
/** How long to wait for the hotkey's own key to come up. */
const HOTKEY_RELEASE_TIMEOUT_MS = 1500;
/** Under Proton the chat box takes the keyboard a little after Enter: a paste sent at once misses it. */
const CHAT_FOCUS_DELAY_MS = 150;

/** Key codes that are down in an XQueryKeymap bit field, except the given ones. */
export function keysDown(keymap: Uint8Array, except: ReadonlySet<number>): number[] {
  const down: number[] = [];
  for (let kc = 8; kc < 256; kc++) if ((keymap[kc >> 3]! & (1 << (kc & 7))) !== 0 && !except.has(kc)) down.push(kc);
  return down;
}

/**
 * Waits until no key other than a modifier is down. X gives the whole keyboard to the program
 * whose hotkey fired (Electron's globalShortcut grabs the key) until that key is released, so
 * a Ctrl+C sent earlier would go to PoEssential, not the game. Windows has no such rule.
 */
async function waitForHotkeyRelease(a: X11, modifiers: ReadonlySet<number>): Promise<boolean> {
  const keys = Buffer.alloc(32);
  const started = Date.now();
  for (;;) {
    a.XQueryKeymap(a.dpy, keys);
    if (!keysDown(keys, modifiers).length) return true;
    if (Date.now() - started > HOTKEY_RELEASE_TIMEOUT_MS) return false;
    await new Promise((r) => setTimeout(r, 10));
  }
}

/**
 * Sends Ctrl+C (item copy) once, through XTest, to the window that has the keyboard, once the
 * hotkey's own key is up (see waitForHotkeyRelease). Ctrl, if the user still holds it from the
 * hotkey, is reused; otherwise it's pressed here and let go shortly after C. Wine turns the key
 * codes into the scan codes the game reads.
 */
export async function sendItemCopy(): Promise<boolean> {
  const a = load();
  if (!a) return false;
  const code = (keysym: number) => a.XKeysymToKeycode(a.dpy, keysym) as number;
  const ctrl = code(XK.Control_L);
  const c = code(XK.c);
  if (!ctrl || !c) return false;
  const modifiers = new Set(MODIFIER_KEYSYMS.map(code).filter((kc) => kc > 0));
  if (!(await waitForHotkeyRelease(a, modifiers))) console.error("[linux] the hotkey's key is still down: sending Ctrl+C anyway");
  const keys = Buffer.alloc(32);
  a.XQueryKeymap(a.dpy, keys);
  const held = (kc: number) => kc > 0 && (keys[kc >> 3]! & (1 << (kc & 7))) !== 0;
  const pressCtrl = !held(ctrl) && !held(code(XK.Control_R));
  const key = (kc: number, down: boolean) => a.XTestFakeKeyEvent(a.dpy, kc, down ? 1 : 0, 0);
  if (pressCtrl) key(ctrl, true);
  key(c, true);
  key(c, false);
  a.XFlush(a.dpy);
  if (pressCtrl) {
    await new Promise((r) => setTimeout(r, RELEASE_DELAY_MS));
    key(ctrl, false);
    a.XFlush(a.dpy);
  }
  return true;
}

/**
 * Sends what's on the clipboard as one chat message: Enter opens the chat, Ctrl+V pastes over
 * what's in it, Enter sends. Every key of the hotkey must be up first, its Ctrl, Alt or Shift too:
 * they would change those keys (Ctrl+Enter answers the last whisper). Types nothing if the player
 * has left the game meanwhile.
 */
export async function sendChatPaste(inFront: () => boolean): Promise<boolean> {
  const a = load();
  if (!a) return false;
  const code = (keysym: number) => a.XKeysymToKeycode(a.dpy, keysym) as number;
  const [enter, ctrl, v] = [code(XK.Return), code(XK.Control_L), code(XK.v)];
  if (!enter || !ctrl || !v) return false;
  if (!(await waitForHotkeyRelease(a, new Set())) || !inFront()) return false;
  const key = (kc: number, down: boolean) => a.XTestFakeKeyEvent(a.dpy, kc, down ? 1 : 0, 0);
  const tap = (kc: number) => {
    key(kc, true);
    key(kc, false);
  };
  tap(enter);
  a.XFlush(a.dpy);
  await new Promise((r) => setTimeout(r, CHAT_FOCUS_DELAY_MS));
  key(ctrl, true);
  tap(v);
  a.XFlush(a.dpy);
  await new Promise((r) => setTimeout(r, RELEASE_DELAY_MS));
  key(ctrl, false);
  tap(enter);
  a.XFlush(a.dpy);
  return true;
}

/** Filesystems that are on another machine. */
const NETWORK_FS = /^(nfs4?|cifs|smb3?|smbfs|ncpfs|afs|9p|ceph|glusterfs|autofs|lustre|beegfs|orangefs|gpfs|coda|davfs2?)$/;
/**
 * What runs over FUSE is anything a program makes up: the file managers' network shares
 * (fuse.gvfsd-fuse, fuse.kio-fuse), sshfs, rclone… So it counts as remote, except the ones known to
 * show local files.
 */
const LOCAL_FUSE = /^fuse\.(portal|ntfs-3g|ntfs|exfat|lowntfs-3g|mergerfs|bindfs|encfs|gocryptfs|cryfs|unionfs|unionfs-fuse|fuse-overlayfs|btrfs|ext4|lxcfs)$/;

/** Whether a filesystem type may be on another machine. */
export const isRemoteFs = (type: string): boolean => NETWORK_FS.test(type) || ((type === "fuse" || type.startsWith("fuse.")) && !LOCAL_FUSE.test(type));

/** "\040" etc. in /proc/self/mountinfo paths. */
const unescapeMount = (s: string) => s.replace(/\\([0-7]{3})/g, (_m, o: string) => String.fromCharCode(parseInt(o, 8)));

/** The filesystem type a path is on, from mountinfo text (the longest mount point that contains it). */
export function filesystemOf(path: string, mountinfo: string): string | undefined {
  const target = posix.resolve(path);
  let best: { point: string; type: string } | undefined;
  for (const line of mountinfo.split("\n")) {
    const [left, right] = line.split(" - ");
    const point = left?.split(" ")[4];
    const type = right?.split(" ")[0];
    if (!point || !type) continue;
    const mount = unescapeMount(point);
    const inside = target === mount || target.startsWith(mount === "/" ? "/" : `${mount}/`);
    if (inside && (!best || mount.length >= best.point.length)) best = { point: mount, type };
  }
  return best?.type;
}

/** Whether a folder is on a network filesystem (NFS, SMB, SSHFS, ...), or that can't be told. */
export function isNetworkDrive(path: string): boolean {
  try {
    const type = filesystemOf(path, readFileSync("/proc/self/mountinfo", "utf8"));
    return !type || isRemoteFs(type);
  } catch {
    return true;
  }
}
