import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkUpdateFile, fileSha512, signatureProblem, signUpdate, SIGNATURE_FIELD, UPDATE_PUBLIC_KEYS } from "./updateSignature.js";

const owner = generateKeyPairSync("ed25519");
const stranger = generateKeyPairSync("ed25519");
const KEYS = [owner.publicKey.export({ type: "spki", format: "pem" }).toString()];

function installer(content: string): string {
  const file = join(mkdtempSync(join(tmpdir(), "poessential-update-")), "PoEssential-Setup.exe");
  writeFileSync(file, content);
  return file;
}

test("the built-in update key is an Ed25519 public key", () => {
  assert.ok(UPDATE_PUBLIC_KEYS.length >= 1);
  for (const pem of UPDATE_PUBLIC_KEYS) assert.equal(createPublicKey(pem).asymmetricKeyType, "ed25519");
});

test("a signed installer is accepted", async () => {
  const file = installer("the real installer");
  const signature = signUpdate("1.2.3", await fileSha512(file), owner.privateKey);
  assert.equal(await checkUpdateFile(file, { version: "1.2.3", [SIGNATURE_FIELD]: signature }, KEYS), undefined);
});

test("an unsigned update is refused", async () => {
  const file = installer("the real installer");
  assert.match((await checkUpdateFile(file, { version: "1.2.3" }, KEYS)) ?? "", /isn't signed/);
  assert.match((await checkUpdateFile(file, undefined, KEYS)) ?? "", /no valid version/);
});

test("a changed installer is refused", async () => {
  const signed = installer("the real installer");
  const signature = signUpdate("1.2.3", await fileSha512(signed), owner.privateKey);
  const swapped = installer("something else");
  assert.match((await checkUpdateFile(swapped, { version: "1.2.3", [SIGNATURE_FIELD]: signature }, KEYS)) ?? "", /doesn't match/);
});

test("an older signed installer can't pass for a newer version", async () => {
  const file = installer("version 1.2.3");
  const signature = signUpdate("1.2.3", await fileSha512(file), owner.privateKey);
  assert.match((await checkUpdateFile(file, { version: "1.2.4", [SIGNATURE_FIELD]: signature }, KEYS)) ?? "", /doesn't match/);
});

test("a signature made with another key is refused", async () => {
  const file = installer("the real installer");
  const signature = signUpdate("1.2.3", await fileSha512(file), stranger.privateKey);
  assert.match((await checkUpdateFile(file, { version: "1.2.3", [SIGNATURE_FIELD]: signature }, KEYS)) ?? "", /doesn't match/);
});

test("malformed fields are refused without throwing", async () => {
  const file = installer("the real installer");
  const sha = await fileSha512(file);
  assert.match(signatureProblem("1.2.3", sha, "not base64!", KEYS) ?? "", /malformed/);
  assert.match(signatureProblem("1.2.3", sha, 42, KEYS) ?? "", /isn't signed/);
  assert.match(signatureProblem("../1.2.3", sha, "A".repeat(86) + "==", KEYS) ?? "", /no valid version/);
  assert.match(signatureProblem("1.2.3", sha, "A".repeat(86) + "==", KEYS) ?? "", /doesn't match/);
  assert.match(signatureProblem("1.2.3", sha, "A".repeat(86) + "==", ["not a key"]) ?? "", /doesn't match/);
  assert.match((await checkUpdateFile(join(tmpdir(), "no-such-installer.exe"), { version: "1.2.3" }, KEYS)) ?? "", /couldn't be read/);
});

test("a second trusted key works while moving to a new key", async () => {
  const file = installer("the real installer");
  const signature = signUpdate("1.2.3", await fileSha512(file), stranger.privateKey);
  const both = [...KEYS, stranger.publicKey.export({ type: "spki", format: "pem" }).toString()];
  assert.equal(await checkUpdateFile(file, { version: "1.2.3", [SIGNATURE_FIELD]: signature }, both), undefined);
});
