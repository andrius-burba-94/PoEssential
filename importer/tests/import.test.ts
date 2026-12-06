import { deflateRaw } from "pako";
import { describe, expect, it, vi } from "vitest";
import {
  BuildImportError,
  DEFAULT_USER_AGENT,
  decodeBuildCode,
  encodeBuildCode,
  importBuild,
  resolveBuildSite,
} from "../src/index.js";
import { LEGION_SWORD, makeBuildXml } from "./helpers/makeBuild.js";

const XML = makeBuildXml({ items: { 1: LEGION_SWORD }, itemSets: [{ title: "Endgame", slots: { "Weapon 1": 1 } }] });

describe("share codes", () => {
  it("round-trips, using URL-safe characters only", () => {
    const code = encodeBuildCode(XML);
    expect(code).toMatch(/^[A-Za-z0-9_-]+=*$/);
    expect(decodeBuildCode(code)).toBe(XML);
  });

  it("round-trips non-ASCII text", () => {
    const xml = makeBuildXml({ itemSets: ["Ënd — gäme ✓"] });
    expect(decodeBuildCode(encodeBuildCode(xml))).toBe(xml);
  });

  it("ignores whitespace and line breaks inside a pasted code", () => {
    const code = encodeBuildCode(XML);
    const messy = `  ${code.slice(0, 40)}\n${code.slice(40, 90)}\r\n ${code.slice(90)}  `;
    expect(decodeBuildCode(messy)).toBe(XML);
  });

  it("accepts standard base64 (+ and /) too", () => {
    const code = encodeBuildCode(XML).replace(/-/g, "+").replace(/_/g, "/");
    expect(decodeBuildCode(code)).toBe(XML);
  });

  it("falls back to raw deflate", () => {
    const raw = deflateRaw(new TextEncoder().encode(XML));
    const b64 = btoa(String.fromCharCode(...raw)).replace(/\+/g, "-").replace(/\//g, "_");
    expect(decodeBuildCode(b64)).toBe(XML);
  });

  it("rejects text that isn't a code", () => {
    for (const bad of ["hello world!", "eNrtW#xyz", btoa("not compressed at all")]) {
      try {
        decodeBuildCode(bad);
        expect.unreachable(bad);
      } catch (e) {
        expect((e as BuildImportError).code).toBe("INVALID_CODE");
      }
    }
  });
});

describe("build sites", () => {
  it.each([
    ["https://pobb.in/AbC-12_x", "pobb.in", "https://pobb.in/pob/AbC-12_x"],
    ["pobb.in/AbC123", "pobb.in", "https://pobb.in/pob/AbC123"],
    ["https://pob.codes/b/xyz789", "pob.codes", "https://api.pob.codes/xyz789/raw"],
    ["https://poe.ninja/poe1/pob/1a2b3", "poe.ninja", "https://poe.ninja/poe1/pob/raw/1a2b3"],
    ["https://poe.ninja/pob/1a2b3", "poe.ninja", "https://poe.ninja/poe1/pob/raw/1a2b3"],
    ["https://maxroll.gg/poe/pob/abcd1234", "Maxroll", "https://maxroll.gg/poe/api/pob/abcd1234"],
    ["https://pastebin.com/Gh3jK9", "Pastebin", "https://pastebin.com/raw/Gh3jK9"],
    ["https://pastebin.com/raw/Gh3jK9", "Pastebin", "https://pastebin.com/raw/Gh3jK9"],
    ["https://pastebinp.com/Qw12", "PastebinP", "https://pastebinp.com/raw/Qw12"],
    ["https://rentry.co/mybuild", "Rentry", "https://rentry.co/paste/mybuild/raw"],
    ["https://poedb.tw/pob/abc12", "poedb.tw", "https://poedb.tw/pob/abc12/raw"],
    ["https://pobb.in/AbC123?utm=x#top", "pobb.in", "https://pobb.in/pob/AbC123"],
  ])("%s", (url, site, raw) => {
    expect(resolveBuildSite(url)).toMatchObject({ site: { name: site }, rawUrl: raw });
  });

  it("returns null for other sites", () => {
    expect(resolveBuildSite("https://example.com/build/1")).toBeNull();
    expect(resolveBuildSite("https://www.pathofexile.com/character-window/get-items")).toBeNull();
  });
});

describe("importBuild", () => {
  const okFetch = (body: string, status = 200) =>
    vi.fn(async () => new Response(body, { status, statusText: status === 200 ? "OK" : "Not Found" }));

  it("imports a raw code without any network", async () => {
    const f = okFetch("");
    const res = await importBuild(encodeBuildCode(XML), { fetch: f });
    expect(f).not.toHaveBeenCalled();
    expect(res.source).toEqual({ kind: "code" });
    // Loadouts take the tree's title; a single item set joins it (PoB behaviour).
    expect(res.build.loadouts.map((l) => l.label)).toEqual(["Default"]);
    expect(res.build.itemSets[0]!.title).toBe("Endgame");
    expect(res.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("imports pasted XML", async () => {
    const res = await importBuild(`\uFEFF${XML}`);
    expect(res.source).toEqual({ kind: "xml" });
  });

  it("downloads a pobb.in link with an identifiable User-Agent", async () => {
    const f = okFetch(encodeBuildCode(XML) + "\n");
    const res = await importBuild("https://pobb.in/AbC123", { fetch: f });
    expect(f).toHaveBeenCalledTimes(1);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://pobb.in/pob/AbC123");
    expect((init.headers as Record<string, string>)["User-Agent"]).toBe(DEFAULT_USER_AGENT);
    expect(res.source).toMatchObject({ kind: "url", site: "pobb.in" });
    expect(res.build.items[1]!.parsed!.baseType).toBe("Legion Sword");
  });

  it("produces the same hash for the same build from any source", async () => {
    const a = await importBuild(encodeBuildCode(XML));
    const b = await importBuild("https://pobb.in/x1", { fetch: okFetch(encodeBuildCode(XML)) });
    expect(a.hash).toBe(b.hash);
  });

  it("reports a 404 clearly", async () => {
    await expect(importBuild("https://pobb.in/gone", { fetch: okFetch("nope", 404) })).rejects.toMatchObject({
      code: "DOWNLOAD_FAILED",
      message: expect.stringContaining("404"),
    });
  });

  it("reports a page that isn't a build", async () => {
    await expect(
      importBuild("https://pastebin.com/abc", { fetch: okFetch("<html><body>Not found</body></html>") }),
    ).rejects.toMatchObject({ code: "NOT_A_BUILD" });
    await expect(importBuild("https://pastebin.com/abc", { fetch: okFetch("this is just text") })).rejects.toMatchObject({
      code: "INVALID_CODE",
      message: expect.stringContaining("Pastebin"),
    });
  });

  it("reports network failures and timeouts", async () => {
    const failing = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(importBuild("https://pobb.in/x", { fetch: failing })).rejects.toMatchObject({ code: "DOWNLOAD_FAILED" });

    const hanging = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_r, reject) => {
          init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
        }),
    );
    await expect(
      importBuild("https://pobb.in/x", { fetch: hanging as unknown as typeof fetch, timeoutMs: 20 }),
    ).rejects.toMatchObject({ code: "DOWNLOAD_FAILED", message: expect.stringContaining("in time") });
  });

  it("rejects unsupported links and empty input", async () => {
    await expect(importBuild("https://example.com/b/1")).rejects.toMatchObject({ code: "UNSUPPORTED_URL" });
    await expect(importBuild("   ")).rejects.toMatchObject({ code: "EMPTY_INPUT" });
  });
});
