import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { staysLocal } from "./pobFolder.js";

test("a Path of Building folder is judged by where its links lead", () => {
  const dir = mkdtempSync(join(tmpdir(), "poess-links-"));
  try {
    mkdirSync(join(dir, "real"));
    symlinkSync(join(dir, "real"), join(dir, "link"), "junction");
    assert.equal(staysLocal(join(dir, "real")), true);
    assert.equal(staysLocal(join(dir, "link")), true);
    assert.equal(staysLocal(join(dir, "gone")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
