import assert from "node:assert/strict";
import { test } from "node:test";
import { isPlainTextOnly } from "./clipboardKinds.js";

const os = (format: string) => `electron application/osclipboard;format="${format}"`;

test("plain text on Windows, with or without a password manager's flags", () => {
  assert.equal(isPlainTextOnly(["text/plain"]), true);
  assert.equal(isPlainTextOnly(["text/plain", os("CanIncludeInClipboardHistory"), os("ExcludeClipboardContentFromMonitorProcessing")]), true);
});

test("plain text on Linux comes under its X11 names too", () => {
  // What Electron 45 reported for plain text under KDE Plasma (Xwayland).
  const linux = ["text/plain", os("STRING"), os("TEXT"), os("UTF8_STRING"), os("text/plain;charset=utf-8")];
  assert.equal(isPlainTextOnly(linux), true);
  assert.equal(isPlainTextOnly([...linux, os("x-kde-passwordManagerHint")]), true);
  assert.equal(isPlainTextOnly([...linux, os("TARGETS"), os("TIMESTAMP")]), true);
});

test("anything richer is restored as it was", () => {
  assert.equal(isPlainTextOnly(["text/plain", "text/html"]), false);
  assert.equal(isPlainTextOnly(["image/png"]), false);
  assert.equal(isPlainTextOnly(["text/plain", os("text/uri-list")]), false);
  assert.equal(isPlainTextOnly([os("STRING")]), false); // no text/plain to restore
  assert.equal(isPlainTextOnly([]), false);
});
