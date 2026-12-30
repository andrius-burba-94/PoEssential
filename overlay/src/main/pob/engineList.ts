import { createPublicKey, verify } from "node:crypto";

/**
 * Which Path of Building versions the managed engine may run.
 *
 * A PoB version is "approved" once our CI has run the bridge tests against it
 * (.github/workflows/pob-engine.yml). Each entry pins PoB's own manifest.xml for that release
 * by SHA-256; the manifest in turn lists the SHA-1 of every file. SHA-1 alone isn't enough: whoever
 * writes both files can make two with the same one, and move the tag after the approval. So an entry
 * also names the exact commit, and that's what is downloaded (security scan 2026-12-30).
 *
 * Two sources:
 *  - the built-in list shipped with the app (resources/engines.json), trusted as part of the app;
 *  - an optional online list, which must be signed with the project's Ed25519 key. It lets a new
 *    PoB release reach players without an app update.
 */
export interface EngineEntry {
  /** PoB version, e.g. "2.69.0". */
  pob: string;
  /** Git tag in PathOfBuildingCommunity/PathOfBuilding, e.g. "v2.69.0". */
  tag: string;
  /** The commit the tag was on when it was approved. Missing in lists from before 0.9.50: then the tag is used. */
  commit?: string;
  /** SHA-256 (hex) of that tag's manifest.xml. */
  manifestSha256: string;
  approvedAt?: string;
}

export interface EngineList {
  schema: 1;
  /** Which game's Path of Building it approves ("poe1", "poe2"): both lists are signed with one key. */
  game: string;
  /** When it last changed (ISO date): an older list never replaces a newer one. */
  updatedAt: string;
  /** Approved versions; order doesn't matter (the newest version wins). */
  engines: EngineEntry[];
}

/** The project's engine-list signing key (public half; the private half is a CI secret). */
export const ENGINE_LIST_PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAbR6+OqM1Cz53Ynr4jU24qEJMtCf3+F5MwDFe+rbr5fo=
-----END PUBLIC KEY-----
`;

const VERSION = /^\d{1,4}(\.\d{1,4}){1,3}$/;
const TAG = /^v?\d{1,4}(\.\d{1,4}){1,3}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;

/** A well-formed list for this game, or undefined. Bad entries are dropped. */
export function validList(raw: unknown, game: string): EngineList | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (r.schema !== 1 || r.game !== game || !Array.isArray(r.engines)) return undefined;
  const engines: EngineEntry[] = [];
  for (const e of r.engines.slice(0, 200)) {
    if (!e || typeof e !== "object") continue;
    const o = e as Record<string, unknown>;
    if (typeof o.pob !== "string" || !VERSION.test(o.pob)) continue;
    if (typeof o.tag !== "string" || !TAG.test(o.tag)) continue;
    if (typeof o.manifestSha256 !== "string" || !SHA256.test(o.manifestSha256)) continue;
    engines.push({
      pob: o.pob,
      tag: o.tag,
      ...(typeof o.commit === "string" && COMMIT.test(o.commit) ? { commit: o.commit } : {}),
      manifestSha256: o.manifestSha256,
      ...(typeof o.approvedAt === "string" ? { approvedAt: o.approvedAt.slice(0, 40) } : {}),
    });
  }
  return { schema: 1, game, updatedAt: typeof r.updatedAt === "string" ? r.updatedAt.slice(0, 40) : "", engines };
}

/** The signed form published online: the list's exact JSON bytes (base64) and their signature. */
export interface SignedEngineList {
  payload: string;
  sig: string;
}

/** Checks the signature and returns the list, or undefined if anything is off (another game's list too). */
export function verifySignedList(text: string, game: string, publicKeyPem = ENGINE_LIST_PUBLIC_KEY): EngineList | undefined {
  if (text.length > 256 * 1024) return undefined;
  let signed: SignedEngineList;
  try {
    signed = JSON.parse(text.replace(/^\uFEFF/, "")) as SignedEngineList;
  } catch {
    return undefined;
  }
  if (typeof signed?.payload !== "string" || typeof signed?.sig !== "string") return undefined;
  const payload = Buffer.from(signed.payload, "base64");
  const sig = Buffer.from(signed.sig, "base64");
  try {
    if (!verify(null, payload, createPublicKey(publicKeyPem), sig)) return undefined;
    return validList(JSON.parse(payload.toString("utf8")), game);
  } catch {
    return undefined;
  }
}

/** Numeric version comparison ("2.10.0" > "2.9.3"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, "").split(".").map(Number);
  const pb = b.replace(/^v/, "").split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** When a list last changed (ms), or 0 when it doesn't say. */
const changedAt = (l: EngineList) => Date.parse(l.updatedAt) || 0;

/** Whether a list changed before another one did. */
export const olderList = (a: EngineList, b: EngineList): boolean => changedAt(a) < changedAt(b);

/**
 * The list that counts: the one that changed last (the first of two as old). Each is complete, so a
 * version left out of the newer one is no longer approved, even when the older one has it.
 */
export function newestList(...lists: (EngineList | undefined)[]): EngineList | undefined {
  return lists.reduce((best, l) => (l && (!best || olderList(best, l)) ? l : best), undefined);
}

/** A list's approved versions, newest first (one entry per version). */
export function approvedIn(list: EngineList | undefined): EngineEntry[] {
  const byVersion = new Map<string, EngineEntry>();
  for (const e of list?.engines ?? []) if (!byVersion.has(e.pob)) byVersion.set(e.pob, e);
  return [...byVersion.values()].sort((a, b) => compareVersions(b.pob, a.pob));
}
