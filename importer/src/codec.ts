import { deflate, inflate, inflateRaw } from "pako";
import { BuildImportError } from "./errors.js";

/**
 * PoB share-code format (src/Classes/ImportTab.lua):
 *   decode: Inflate(base64.decode(code:gsub("-","+"):gsub("_","/")))
 *   encode: base64.encode(Deflate(xml)):gsub("+","-"):gsub("/","_")
 * Inflate/Deflate are zlib streams.
 */
export function decodeBuildCode(code: string): string {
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

  let inflated: Uint8Array;
  try {
    inflated = inflate(bytes);
  } catch {
    try {
      // Some tools emit raw deflate without the zlib header.
      inflated = inflateRaw(bytes);
    } catch (cause) {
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
