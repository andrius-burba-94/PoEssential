/**
 * The system calls the overlay needs, for the platform it runs on: Windows (win32.ts, user32 and
 * kernel32) or Linux (linux.ts, X11 through Xwayland). Both go through koffi, with no compiled
 * addon, and both follow GGG's rules: they look at which window is in front and send one item
 * copy or one chat command per key press, nothing else.
 */
import * as linux from "./linux.js";
import type { PlatformHelper } from "./types.js";
import * as win32 from "./win32.js";

export { exeName, isPoe } from "./poe.js";
export type { ForegroundInfo } from "./types.js";

const unsupported: PlatformHelper = {
  helperStatus: () => ({ loaded: false, error: "Only Windows and Linux are supported." }),
  foregroundWindow: () => null,
  isNetworkDrive: () => false,
  clipboardSequence: () => undefined,
  writePrivateText: () => false,
  sendItemCopy: async () => false,
  sendChatPaste: async () => false,
};

const impl: PlatformHelper = process.platform === "win32" ? win32 : process.platform === "linux" ? linux : unsupported;

export const helperStatus = () => impl.helperStatus();
export const foregroundWindow = () => impl.foregroundWindow();
export const isNetworkDrive = (path: string) => impl.isNetworkDrive(path);
export const clipboardSequence = () => impl.clipboardSequence();
export const writePrivateText = (text: string, owner: bigint) => impl.writePrivateText(text, owner);
export const sendItemCopy = () => impl.sendItemCopy();
export const sendChatPaste = (inFront: () => boolean) => impl.sendChatPaste(inFront);
