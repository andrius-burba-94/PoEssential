// Signs the approved PoB engine list for publishing online.
//   node scripts/sign-engine-list.mjs [pob/engines.json] [pob-engines.json]
// (prints to stdout when no output file is given)
// The Ed25519 private key (PEM) comes from $ENGINE_SIGNING_KEY, or the file named by
// $ENGINE_SIGNING_KEY_FILE (default: ../keys/engine-signing-key.pem). The app checks the
// signature with the public key in src/main/pob/engineList.ts.
import { createPrivateKey, createPublicKey, sign, verify } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const listPath = process.argv[2] ?? join(here, "..", "pob", "engines.json");
const pem = process.env.ENGINE_SIGNING_KEY || readFileSync(process.env.ENGINE_SIGNING_KEY_FILE ?? join(here, "..", "..", "keys", "engine-signing-key.pem"), "utf8");
const key = createPrivateKey(pem);

// Re-serialise so the payload is canonical JSON of a valid list.
const list = JSON.parse(readFileSync(listPath, "utf8"));
if (list.schema !== 1 || !Array.isArray(list.engines)) throw new Error("Not an engine list.");
// The app only takes the list of the game it runs for, and never one older than it has.
if (list.game !== "poe1" && list.game !== "poe2") throw new Error("The list doesn't say which game it's for.");
if (!Date.parse(list.updatedAt)) throw new Error("The list doesn't say when it changed.");
const payload = Buffer.from(JSON.stringify(list), "utf8");
const sig = sign(null, payload, key);
if (!verify(null, payload, createPublicKey(key), sig)) throw new Error("Signature self-check failed.");
const out = `${JSON.stringify({ payload: payload.toString("base64"), sig: sig.toString("base64") })}\n`;
if (process.argv[3]) writeFileSync(process.argv[3], out);
else process.stdout.write(out);
