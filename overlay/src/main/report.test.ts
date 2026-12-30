import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { cleanDetails, cleanLog, cleanText, recentLog, reportLink, type Personal } from "./report.js";

const me: Personal = { home: "C:\\Users\\jane.doe", user: "jane.doe", names: ["Xx_Slayer_xX", "Jane's bow build", "Zoë"] };
const params = (url: string) => new URL(url).searchParams;

test("folders go, wherever the path is", () => {
  const cases = [
    "ENOENT: no such file or directory, open 'C:\\Users\\jane.doe\\Documents\\My Builds\\Secret Name.xml'",
    "open C:/Users/jane.doe/Documents/Secret Name.xml",
    "open D:\\Games\\Secret Name\\x.build",
    "C:\\Builds (Secret Name)\\Secret (Name)",
    "open 'C:\\Users\\O'Secret\\x.xml'",
    "rename 'C:\\a\\Secret' -> 'C:\\b\\Secret'",
    "open /дом/Secret/x.xml",
    "open \\\\nas\\Secret Name\\x.build",
    "open /home/jane.doe/Secret Name/x.xml",
    "open:/home/jane.doe/Secret Name",
    "open //home/jane.doe/Secret Name",
    "open /games/Secret Name/x.xml",
    "at file:///C:/Users/jane.doe/Secret Name/x.xml",
    "at file:///home/jane.doe/Secret Name/x.xml",
  ];
  for (const c of cases) {
    const out = cleanText(c, me);
    assert.doesNotMatch(out, /jane|Secret|nas/i, `${c} -> ${out}`);
    assert.match(out, /<path>/, `${c} -> ${out}`);
  }
});

test("an error still says which of the app's files it came from, and ordinary text stays", () => {
  assert.equal(cleanText("at run (C:\\Program Files\\PoEssential\\main.js:10:5)", me), "at run (<path>/main.js:10:5)");
  const press = "item copied (Item Class: Belts / Rarity: Unique / Keelhaul) -> price: unique";
  assert.equal(cleanText(press, me), press);
  assert.equal(cleanText("DPS −12%, Life −12, N/A, 1/2", me), "DPS −12%, Life −12, N/A, 1/2");
});

test("links keep only the site", () => {
  assert.equal(cleanText("HTTP 404 for https://me:pw@pobb.in/u/jane/abc?key=1", me), "HTTP 404 for https://pobb.in/…");
});

test("names the app knows go, in any case, also with letters outside English", () => {
  assert.equal(cleanText("Loaded xx_slayer_xx (Jane's bow build) for JANE.DOE and Zoë", me), "Loaded <name> (<name>) for <user> and <name>");
  assert.equal(cleanText("Zoëlle", me), "Zoëlle");
  assert.equal(cleanText("an ordinary line", { home: "/", user: "", names: ["", "an"] }), "an ordinary line");
});

test("the log: names in older lines go too, and useful parts stay", () => {
  const log = cleanLog(
    [
      '2026-12-29T12:39:23.047Z pob-character-loaded {"label":"OldChar · Deadeye","level":90}',
      '2026-12-29T12:39:22.110Z pob-ready {"version":"0.28.0","dir":"C:\\\\Users\\\\jane.doe\\\\AppData\\\\pob-engine"}',
      '2026-12-29T12:39:22.111Z guide-updated {"source":"Private guide"}',
      "2026-12-29T12:39:22.112Z foreground bank.exe",
      '2026-12-29T12:39:22.113Z pob-load-failed {"label":"OldChar","error":"cut sh…',
      "2026-12-29T12:39:22.114Z poe-focused",
      "",
    ].join("\r\n"),
    me,
  );
  assert.doesNotMatch(log, /OldChar|jane|Private|bank/);
  assert.deepEqual(log.split("\n"), [
    '2026-12-29T12:39:23.047Z pob-character-loaded {"label":"<name>","level":90}',
    '2026-12-29T12:39:22.110Z pob-ready {"version":"0.28.0","dir":"<path>"}',
    "2026-12-29T12:39:22.111Z guide-updated",
    "2026-12-29T12:39:22.112Z foreground",
    "2026-12-29T12:39:22.113Z pob-load-failed <too long>",
    "2026-12-29T12:39:22.114Z poe-focused",
  ]);
});

test("the log fits in an issue and keeps its newest lines", () => {
  const log = cleanLog(Array.from({ length: 5000 }, (_, i) => `2026-12-29T12:39:22.114Z e ${i} ${"x".repeat(1500)}`).join("\n"), me);
  assert.ok(log.length <= 40_000);
  assert.match(log.split("\n").pop()!, / 4999 /);
});

test("recentLog reads on into the full log before it, and a missing log is empty", () => {
  const file = join(mkdtempSync(join(tmpdir(), "poe-report-")), "overlay.log");
  assert.equal(recentLog(file, me), "");
  writeFileSync(`${file}.old`, "2026-12-29T12:00:00.000Z before\n");
  writeFileSync(file, "2026-12-29T12:00:01.000Z after\n");
  assert.equal(recentLog(file, me), "2026-12-29T12:00:00.000Z before\n2026-12-29T12:00:01.000Z after");
});

test("cleaning a hostile line is fast", () => {
  const t = performance.now();
  for (const s of ["/a".repeat(100_000), "C:".repeat(100_000), "\\\\a".repeat(100_000), "https://".repeat(50_000), " ".repeat(200_000)]) cleanText(s, me);
  assert.ok(performance.now() - t < 1000, `${performance.now() - t} ms`);
});

test("a bug's link fills in the form's fields; an idea's leaves the system out", () => {
  const details = cleanDetails([["PoEssential", "0.9.50"], ["Last press", "open C:\\Users\\jane.doe\\x\nfailed"]], me);
  const bug = params(reportLink("bug", " It & broke\n#2 ", details).url);
  assert.equal(bug.get("template"), "bug.yml");
  assert.equal(bug.get("what"), "It & broke\n#2");
  assert.equal(bug.get("system"), "PoEssential: 0.9.50\nLast press: open <path> failed");
  const idea = params(reportLink("idea", "Sort it", details).url);
  assert.equal(idea.get("template"), "idea.yml");
  assert.equal(idea.has("system"), false);
});

test("links stay short enough for Windows; what doesn't fit is given back to paste", () => {
  const details = cleanDetails([["Last press", "x".repeat(900)]], me);
  assert.ok(details[0]![1].length <= 161);
  const text = "Не работает ".repeat(100).trim();
  const long = reportLink("bug", text, details);
  assert.ok(long.url.length <= 2000);
  assert.equal(long.paste, text);
  assert.ok(params(long.url).get("system"));
  const both = reportLink("bug", text, Array.from({ length: 9 }, (_, i) => [`Row ${i}`, "검".repeat(160)]));
  assert.ok(both.url.length <= 2000);
  assert.ok(both.paste!.startsWith(text) && both.paste!.includes("Row 8"));
});

test("the forms on GitHub have the fields the link fills in", async () => {
  const { readFileSync } = await import("node:fs");
  const form = (name: string) => readFileSync(join(import.meta.dirname, "..", "..", "..", ".github", "ISSUE_TEMPLATE", name), "utf8");
  for (const id of ["what", "system", "log"]) assert.match(form("bug.yml"), new RegExp(`^ {4}id: ${id}$`, "m"));
  assert.match(form("idea.yml"), /^ {4}id: what$/m);
});
