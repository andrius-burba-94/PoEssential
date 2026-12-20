/**
 * What kind of content the user had on the clipboard before the game's copy (types from
 * Electron's clipboard.read()), to decide how restoreClipboard in main.ts puts it back.
 */

/** Flags a password manager adds to text it copies (Windows formats, KDE's hint on Linux). */
const PRIVACY_FLAG =
  /^(electron application\/osclipboard;format="(CanUploadToCloudClipboard|CanIncludeInClipboardHistory|ExcludeClipboardContentFromMonitorProcessing|x-kde-passwordManagerHint)"|x-kde-passwordManagerHint)$/;

/** Linux (X11): the same plain text under its other names, plus the selection's own bookkeeping targets. */
const PLAIN_TEXT_ALIAS =
  /^(electron application\/osclipboard;format="(STRING|TEXT|UTF8_STRING|COMPOUND_TEXT|text\/plain;charset=utf-8|TARGETS|TIMESTAMP|MULTIPLE|SAVE_TARGETS)"|text\/plain;charset=utf-8)$/;

/** Whether the clipboard held only plain text (possibly marked private), as password managers copy it. */
export function isPlainTextOnly(types: string[]): boolean {
  return types.includes("text/plain") && types.every((t) => t === "text/plain" || PRIVACY_FLAG.test(t) || PLAIN_TEXT_ALIAS.test(t));
}
