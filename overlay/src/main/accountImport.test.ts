import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { ACCOUNT_FILE, accountSkillNames, displayClass, missingSkills, parseAccountJson, readAccountDownload } from "./accountImport.js";
import { validateSettings } from "./store.js";

/** The shape of the account API's character answer, as Path of Building saves it. */
const download = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    character: {
      id: "abc",
      name: "Tester",
      realm: "poe2",
      class: "Duelist",
      league: "Standard",
      level: 23,
      equipment: [],
      jewels: [],
      passives: { hashes: [], specialisations: {} },
      skills: [
        { typeLine: "Charged Slash", support: false, socketedItems: [{ typeLine: "Rapid Attacks I", support: true }, { typeLine: "Elemental Armament I", support: true }] },
        { typeLine: "Herald of Ash", socketedItems: [] },
      ],
      ...over,
    },
  });

test("reads a character download, not other answers PoB saves there", () => {
  assert.deepEqual(parseAccountJson(download()), { name: "Tester", className: "Duelist", level: 23, league: "Standard" });
  assert.equal(parseAccountJson(JSON.stringify({ characters: [{ name: "Tester" }] })), undefined);
  assert.equal(parseAccountJson(download({ passives: undefined })), undefined);
  assert.equal(parseAccountJson(download({ name: "" })), undefined);
  assert.equal(parseAccountJson("not json"), undefined);
});

test("an ascended PoE2 character shows its ascendancy's name, not the API's id", () => {
  // The account API names ascendancies by internal id: Monk3 is Acolyte of Chayula.
  assert.equal(parseAccountJson(download({ class: "Monk3" }))?.className, "Acolyte of Chayula");
  assert.equal(displayClass("Ranger1"), "Deadeye");
  assert.equal(displayClass("Witch3b"), "Abyssal Lich");
  assert.equal(displayClass("Monk"), "Monk"); // not ascended yet
  assert.equal(displayClass("Brand New Class"), "Brand New Class"); // unknown: as the API wrote it
  assert.equal(
    displayClass("Monk3", () => {
      throw new Error("no PoE2 game data");
    }),
    "Monk3",
  );
});

test("finds Path of Building's saved download in its folder", () => {
  const dir = mkdtempSync(join(tmpdir(), "poess-account-"));
  try {
    assert.equal(readAccountDownload(dir), undefined);
    writeFileSync(join(dir, ACCOUNT_FILE), download());
    const d = readAccountDownload(dir);
    assert.equal(d?.name, "Tester");
    assert.equal(d?.file, join(dir, ACCOUNT_FILE));
    assert.equal(readAccountDownload(undefined), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("lists the character's skills and supports", () => {
  assert.deepEqual(accountSkillNames(download()), ["Charged Slash", "Rapid Attacks I", "Elemental Armament I", "Herald of Ash"]);
  assert.deepEqual(accountSkillNames(download(), true), ["Charged Slash", "Herald of Ash"]);
});

test("names the skills PoB's build left out (its game data doesn't know them)", () => {
  // A PoB release without Charged Slash keeps the supports and drops the skill.
  const xml = `<PathOfBuilding2><Skills><SkillSet id="1">
    <Skill><Gem nameSpec="Herald of Ash"/></Skill>
    <Skill><Gem nameSpec="Rapid Attacks I"/><Gem nameSpec="Elemental Armament I"/></Skill>
  </SkillSet></Skills></PathOfBuilding2>`;
  assert.deepEqual(missingSkills(download(), xml), ["Charged Slash"]);
  // Supports dropped with their skill aren't named: PoB may well know them.
  assert.deepEqual(missingSkills(download(), "<Skills><Gem nameSpec=\"Herald of Ash\"/></Skills>"), ["Charged Slash"]);
  assert.deepEqual(missingSkills(download(), xml.replace('<Gem nameSpec="Herald of Ash"/>', '<Gem nameSpec="Herald of Ash"/><Gem nameSpec="Charged Slash"/>')), []);
});

test("keeps an account character's source in settings, and drops a malformed one", () => {
  const base = { input: "", sourceLabel: "Tester · Duelist · Lv 23", xml: "<PathOfBuilding2/>", hash: "h", importedAt: "2026-12-13T00:00:00Z", id: "c1" };
  const account = { file: "C:/pob/poe_api_response.json", name: "Tester", mtime: 5, engine: "C:/engine|0.25.0" };
  const s = validateSettings({ hotkey: "Ctrl+D", characters: [{ ...base, account, missingSkills: ["Charged Slash", 7] }] });
  assert.deepEqual(s.characters?.[0]?.account, account);
  assert.deepEqual(s.characters?.[0]?.missingSkills, ["Charged Slash"]);
  const bad = validateSettings({ hotkey: "Ctrl+D", characters: [{ ...base, account: { file: "x", name: "Tester" } }] });
  assert.equal(bad.characters?.[0]?.account, undefined);
});
