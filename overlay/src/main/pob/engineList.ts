import { createPublicKey, verify } from "node:crypto";

/**
 * Which Path of Building versions the managed engine may run.
 *
 * A PoB version is "approved" once our CI has run the bridge tests against it
 * (.github/workflows/pob-engine.yml). Each entry pins PoB's own manifest.xml for that release
 * by SHA-256; the manifest in turn lists the SHA-1 of every file, so the whole engine is pinned.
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
  /** SHA-256 (hex) of that tag's manifest.xml. */
  manifestSha256: string;
  approvedAt?: string;
}

/**
 * A preview: PoB's development branch at one commit, for players who opt in while a game update
 * waits for PoB's next release (e.g. new skills already in PoB's code but not released yet).
 * PoB's own manifest.xml on that branch still lists the last release's checksums, so we build
 * one for the commit (scripts/engine-preview.mjs) and pin it here by SHA-256, the same way a
 * release's manifest is pinned. It is used only while no release newer than `base` is approved.
 */
export interface PreviewEntry {
  /** The PoB release the commit builds on (what PoB reports as its version), e.g. "0.25.0". */
  base: string;
  /** Full commit SHA in PoB's repository. */
  commit: string;
  /** SHA-256 (hex) of the manifest made for that commit. */
  manifestSha256: string;
  approvedAt?: string;
}

export interface EngineList {
  schema: 1;
  updatedAt: string;
  /** Approved versions; order doesn't matter (the newest version wins). */
  engines: EngineEntry[];
  /** Optional preview (apps before 0.6.13 ignore it). */
  preview?: PreviewEntry;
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

function validPreview(raw: unknown): PreviewEntry | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  if (typeof o.base !== "string" || !VERSION.test(o.base)) return undefined;
  if (typeof o.commit !== "string" || !COMMIT.test(o.commit)) return undefined;
  if (typeof o.manifestSha256 !== "string" || !SHA256.test(o.manifestSha256)) return undefined;
  return {
    base: o.base,
    commit: o.commit,
    manifestSha256: o.manifestSha256,
    ...(typeof o.approvedAt === "string" ? { approvedAt: o.approvedAt.slice(0, 40) } : {}),
  };
}

/** A well-formed list, or undefined. Bad entries are dropped. */
export function validList(raw: unknown): EngineList | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  if (r.schema !== 1 || !Array.isArray(r.engines)) return undefined;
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
      manifestSha256: o.manifestSha256,
      ...(typeof o.approvedAt === "string" ? { approvedAt: o.approvedAt.slice(0, 40) } : {}),
    });
  }
  const preview = validPreview(r.preview);
  return { schema: 1, updatedAt: typeof r.updatedAt === "string" ? r.updatedAt.slice(0, 40) : "", engines, ...(preview ? { preview } : {}) };
}

/** The signed form published online: the list's exact JSON bytes (base64) and their signature. */
export interface SignedEngineList {
  payload: string;
  sig: string;
}

/** Checks the signature and returns the list, or undefined if anything is off. */
export function verifySignedList(text: string, publicKeyPem = ENGINE_LIST_PUBLIC_KEY): EngineList | undefined {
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
    return validList(JSON.parse(payload.toString("utf8")));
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

/** All approved entries from several lists, newest first (one per version). */
export function mergeLists(...lists: (EngineList | undefined)[]): EngineEntry[] {
  const byVersion = new Map<string, EngineEntry>();
  for (const l of lists) for (const e of l?.engines ?? []) if (!byVersion.has(e.pob)) byVersion.set(e.pob, e);
  return [...byVersion.values()].sort((a, b) => compareVersions(b.pob, a.pob));
}

/** The newest preview among several lists (by approval time; the first list wins a tie). */
export function pickPreview(...lists: (EngineList | undefined)[]): PreviewEntry | undefined {
  let best: PreviewEntry | undefined;
  for (const l of lists) {
    const p = l?.preview;
    if (p && (!best || (p.approvedAt ?? "") > (best.approvedAt ?? ""))) best = p;
  }
  return best;
}
