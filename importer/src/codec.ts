import { deflate, Inflate } from "pako";
import { BuildImportError } from "./errors.js";

/**
 * Size limits for untrusted builds. Real PoB codes are tens of KB and their XML a few hundred
 * KB to a couple of MB; a small code can otherwise inflate to hundreds of MB.
 */
export const MAX_CODE_CHARS = 2 * 1024 * 1024;
export const MAX_XML_BYTES = 8 * 1024 * 1024;

class TooLarge extends Error {}

/** zlib (or raw deflate) inflate that stops as soon as the output passes MAX_XML_BYTES. */
function inflateCapped(bytes: Uint8Array, raw: boolean): Uint8Array {
  const inf = new Inflate(raw ? { raw: true } : {});
  const keep = inf.onData.bind(inf);
  let total = 0;
  // pako 3 types its chunks as Uint8Array<ArrayBuffer> (not shared memory).
  inf.onData = (chunk: Uint8Array<ArrayBuffer>) => {
    total += chunk.length;
    if (total > MAX_XML_BYTES) throw new TooLarge();
    keep(chunk);
  };
  inf.push(bytes, true);
  if (inf.err) throw new Error(inf.msg || "inflate failed");
  if (!inf.result) throw new Error("the compressed data ends early");
  return inf.result as Uint8Array;
}

/**
 * PoB share-code format (src/Classes/ImportTab.lua):
 *   decode: Inflate(base64.decode(code:gsub("-","+"):gsub("_","/")))
 *   encode: base64.encode(Deflate(xml)):gsub("+","-"):gsub("/","_")
 * Inflate/Deflate are zlib streams.
 */
export function decodeBuildCode(code: string): string {
  if (code.length > MAX_CODE_CHARS) {
    throw new BuildImportError("INVALID_CODE", "That code is far too long to be a Path of Building build.");
  }
  const cleaned = code.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (cleaned.length === 0) {
    throw new BuildImportError("EMPTY_INPUT", "The build code is empty.");
  }
  if (!/^[A-Za-z0-9+/]+=*$/.test(cleaned)) {
    throw new BuildImportError("INVALID_CODE", "Not a valid PoB code: it contains characters that aren't base64.");
  }
  const padded = cleaned.replace(/=+$/, "") + "=".repeat((4 - (cleaned.replace(/=+$/, "").length % 4)) % 4);

  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(padded);
  } catch (cause) {
    throw new BuildImportError("INVALID_CODE", "Not a valid PoB code: base64 decoding failed.", { cause });
  }

  const tooLarge = () => new BuildImportError("INVALID_CODE", "That build is far too large to be a Path of Building build.");
  let inflated: Uint8Array;
  try {
    inflated = inflateCapped(bytes, false);
  } catch (err) {
    if (err instanceof TooLarge) throw tooLarge();
    try {
      // Some tools emit raw deflate without the zlib header.
      inflated = inflateCapped(bytes, true);
    } catch (cause) {
      if (cause instanceof TooLarge) throw tooLarge();
      throw new BuildImportError("INVALID_CODE", "Not a valid PoB code: the data couldn't be decompressed.", { cause });
    }
  }
  return new TextDecoder("utf-8").decode(inflated);
}

export function encodeBuildCode(xml: string): string {
  const compressed = deflate(new TextEncoder().encode(xml));
  return bytesToBase64(compressed).replace(/\+/g, "-").replace(/\//g, "_");
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}
