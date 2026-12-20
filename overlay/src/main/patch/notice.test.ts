import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Character } from "../character.js";
import { noticeSummary, PatchNotice, readNoticeState, type NoticeHooks } from "./notice.js";
import type { PatchService, PatchStatus } from "./service.js";

const delta = (dpsPct: number, life: number, ehpPct = 0) => ({ dpsPct, lifePct: 0, life, ehpPct });

test("summary: the numbers worth telling, nothing for a change too small", () => {
  assert.equal(noticeSummary({ total: delta(-3.64, -31), dpsLabel: "Full DPS" }), "−3.6% Full DPS, −31 life");
  assert.equal(noticeSummary({ total: delta(12.4, 0, 2), dpsLabel: "DPS" }), "+12% DPS, +2.0% EHP");
  assert.equal(noticeSummary({ total: delta(0.2, 0.4, 0.1), dpsLabel: "DPS" }), undefined);
});

function setup(o: { inGame?: boolean; summaryPct?: number; life?: number; installedAt?: string } = {}) {
  let inGame = o.inGame ?? false;
  let runs = 0;
  const shown: string[] = [];
  let opened = 0;
  const character = {
    patchEngines: () => ({ old: { dir: "old", version: "0.25.0" }, new: { dir: "new", version: "0.26.0" } }),
    treeTargets: () => ({ character: { kind: "character", label: "Me", xml: "", hash: "h" } }),
  } as unknown as Character;
  const report = { total: delta(o.summaryPct ?? -3.6, o.life ?? -31), dpsLabel: "Full DPS", label: "Me", newVersion: "0.26.0" };
  const patch = {
    run: async () => {
      runs++;
      return { state: "done", report } as unknown as PatchStatus;
    },
  } as unknown as PatchService;
  const hooks: NoticeHooks = {
    gameInFront: () => inGame,
    notify: (title, body, onClick) => {
      shown.push(`${title} | ${body}`);
      onClick();
    },
    openReport: () => opened++,
    changed: () => undefined,
    installedAt: () => o.installedAt ?? new Date().toISOString(),
    log: () => undefined,
  };
  const file = join(mkdtempSync(join(tmpdir(), "notice-")), "patch-notice.json");
  return { notice: new PatchNotice(file, character, patch, hooks), file, shown, runs: () => runs, opened: () => opened, setInGame: (v: boolean) => (inGame = v), character, patch, hooks };
}

test("notice: once per update, outside the game; the notification opens the report", async () => {
  const t = setup({ inGame: true });
  await t.notice.check();
  assert.equal(t.runs(), 0, "nothing runs while the game is in front");
  t.setInGame(false);
  await t.notice.check();
  assert.deepEqual(t.shown, ["Game update: −3.6% Full DPS, −31 life | For Me. See what changed."]);
  assert.equal(t.opened(), 1);
  assert.deepEqual(t.notice.home(), { text: "Game update: −3.6% Full DPS, −31 life", version: "0.26.0" });
  await t.notice.check();
  assert.equal(t.runs(), 1, "the same update isn't reported twice");
  assert.equal(t.shown.length, 1);
  t.notice.opened();
  assert.equal(t.notice.home(), undefined, "Home's summary goes once the report is opened");
  // Kept across restarts.
  const again = new PatchNotice(t.file, t.character, t.patch, t.hooks);
  assert.equal(again.home(), undefined);
  await again.check();
  assert.equal(t.runs(), 1);
});

test("notice: no notification for a change too small, or an update installed long ago", async () => {
  const small = setup({ summaryPct: 0.1, life: 0 });
  await small.notice.check();
  assert.equal(small.shown.length, 0);
  assert.equal(small.notice.home(), undefined);
  const old = setup({ installedAt: "2026-01-01T00:00:00Z" });
  await old.notice.check();
  assert.equal(old.shown.length, 0, "no notification for an old update");
  assert.ok(old.notice.home(), "Home still shows the summary");
});

test("notice file: only fields of the right type and length are kept", () => {
  const good = { pair: "0.25.0>0.26.0", summary: "−3.6% Full DPS", label: "Witch", source: "guide", newVersion: "0.26.0", notified: true, opened: false };
  assert.deepEqual(readNoticeState(good), good);
  assert.deepEqual(readNoticeState(null), {});
  assert.deepEqual(readNoticeState([good]), {});
  assert.deepEqual(
    readNoticeState({ pair: 1, summary: { toString: "x" }, label: "x".repeat(201), source: "shell", newVersion: [], notified: "yes", opened: 1, extra: "dropped" }),
    {},
  );
});
