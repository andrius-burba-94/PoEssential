import { createHash, createPublicKey, sign, verify, type KeyObject } from "node:crypto";
import { createReadStream, readFileSync } from "node:fs";

/**
 * App updates are signed on the owner's PC (`scripts/sign-release.mjs`), with a key that never
 * goes to GitHub. The signature sits in the release's `latest.yml` (Windows) or `latest-linux.yml`
 * and covers the system it's for, the version and the installer's SHA-512, so neither a changed
 * installer, an older signed one passed off as a newer version, nor the other system's file installs.
 * An update without a valid signature is refused: someone who takes over the GitHub account or its
 * release workflow can't ship one.
 */

/**
 * Public halves of the update signing keys (Ed25519). More than one only while moving to a new
 * key: ship an update that trusts both, then sign with the new one.
 */
export const UPDATE_PUBLIC_KEYS = [
  `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEANlVkWuAqixqJLdDNprbbHfc2rgrxgMaerc7IAVugBVs=
-----END PUBLIC KEY-----
`,
];

/** The field of `latest.yml` that holds the signature (base64). */
export const SIGNATURE_FIELD = "poessentialSignature2";
/**
 * The one versions 0.9.16 to 0.9.49 look for, which doesn't say which system the file is for.
 * Releases keep carrying it, so those can update; nothing newer reads it.
 */
export const OLD_SIGNATURE_FIELD = "poessentialSignature";

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/;
const SHA512 = /^[A-Za-z0-9+/]{86}==$/;
const SIGNATURE = /^[A-Za-z0-9+/]{86}==$/;

/** Which system an update is for, as process.platform has it. "old": the message of OLD_SIGNATURE_FIELD, without one. */
export type UpdatePlatform = NodeJS.Platform | "old";

/** The exact bytes that are signed. */
export function updateMessage(version: string, sha512: string, platform: UpdatePlatform): Buffer {
  const head = platform === "old" ? "PoEssential update v1" : `PoEssential update v2\nplatform ${platform}`;
  return Buffer.from(`${head}\nversion ${version}\nsha512 ${sha512}\n`, "utf8");
}

/** SHA-512 of a file, base64 (as electron-builder writes it in latest.yml). */
export function fileSha512(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha512");
    createReadStream(path)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("base64")));
  });
}

/** Signs an update (the release script's half). */
export function signUpdate(version: string, sha512: string, platform: UpdatePlatform, privateKey: KeyObject): string {
  if (!VERSION.test(version) || !SHA512.test(sha512)) throw new Error("Not a version and SHA-512.");
  return sign(null, updateMessage(version, sha512, platform), privateKey).toString("base64");
}

/**
 * Why this installer may not be installed as `version` on `platform`, or undefined when its
 * signature checks out against one of `keys`.
 */
export function signatureProblem(version: unknown, sha512: string, signature: unknown, platform: UpdatePlatform, keys: readonly string[] = UPDATE_PUBLIC_KEYS): string | undefined {
  if (typeof version !== "string" || !VERSION.test(version)) return "the update has no valid version";
  if (typeof signature !== "string" || !signature) return "the update isn't signed";
  if (!SIGNATURE.test(signature)) return "the update's signature is malformed";
  if (!SHA512.test(sha512)) return "the installer couldn't be read";
  const message = updateMessage(version, sha512, platform);
  const sig = Buffer.from(signature, "base64");
  for (const pem of keys) {
    try {
      if (verify(null, message, createPublicKey(pem), sig)) return undefined;
    } catch {
      /* a key that doesn't load counts as no match */
    }
  }
  return "the update's signature doesn't match";
}

/** Checks a downloaded installer against the release's `latest.yml` (electron-updater's update info). */
export async function checkUpdateFile(path: string, info: unknown, platform: UpdatePlatform = process.platform, keys: readonly string[] = UPDATE_PUBLIC_KEYS): Promise<string | undefined> {
  return infoProblem(await fileSha512(path).catch(() => ""), info, platform, keys);
}

/** The same without waiting, for right before it installs: electron-updater does that in one go while the app quits. */
export function checkUpdateFileNow(path: string, info: unknown, platform: UpdatePlatform = process.platform, keys: readonly string[] = UPDATE_PUBLIC_KEYS): string | undefined {
  let sha512 = "";
  try {
    sha512 = createHash("sha512").update(readFileSync(path)).digest("base64");
  } catch {
    /* reported as unreadable */
  }
  return infoProblem(sha512, info, platform, keys);
}

function infoProblem(sha512: string, info: unknown, platform: UpdatePlatform, keys: readonly string[]): string | undefined {
  const fields = (info ?? {}) as Record<string, unknown>;
  if (!sha512) return "the installer couldn't be read";
  return signatureProblem(fields.version, sha512, fields[platform === "old" ? OLD_SIGNATURE_FIELD : SIGNATURE_FIELD], platform, keys);
}
