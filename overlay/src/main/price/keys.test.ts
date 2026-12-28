import assert from "node:assert/strict";
import { test } from "node:test";
import { CaughtKeys, typeKey, type TypedKey } from "./keys.js";

/** A keyboard: what's registered now, and which key fails (taken, or not one it knows). */
function keyboard(fail?: { key: string; how: "taken" | "throws" }) {
  const held = new Map<string, () => void>();
  return {
    held,
    register(a: string, fn: () => void) {
      if (a === fail?.key) {
        if (fail.how === "throws") throw new Error("unknown key");
        return false;
      }
      assert.ok(!held.has(a), `${a} registered twice`);
      held.set(a, fn);
      return true;
    },
    unregister(a: string) {
      assert.ok(held.delete(a), `${a} wasn't registered`);
    },
  };
}

test("without a digit, Backspace or Enter nothing is caught; any other key that can't be is left out", () => {
  const all = keyboard();
  const keys = new CaughtKeys(all);
  assert.equal(keys.catch(() => {}), true);
  const names = [...all.held.keys()];
  for (const n of ["0", "9", "Shift+0", "Shift+9", "num0", "num9", "Backspace", "Return"]) assert.ok(names.includes(n), n);
  for (const n of names) assert.ok(!/ctrl|alt|escape/i.test(n), n); // the hotkeys and Esc aren't its business
  keys.release();
  assert.equal(all.held.size, 0);
  for (const key of names)
    for (const how of ["taken", "throws"] as const) {
      const some = keyboard({ key, how });
      const required = /^(\d|Backspace|Return)$/.test(key);
      const caught = new CaughtKeys(some);
      assert.equal(caught.catch(() => {}), !required, `${key} ${how}`);
      assert.equal(some.held.size, required ? 0 : names.length - 1, `${key} ${how}`);
      caught.release(); // the keyboard fails on a key it wasn't holding
      assert.equal(some.held.size, 0, `${key} ${how}`);
    }
});

test("catching again keeps nothing twice, and one failing release doesn't stop the rest", () => {
  const k = keyboard();
  const typed: string[] = [];
  const keys = new CaughtKeys(k);
  keys.catch((x) => typed.push(`old ${x}`));
  keys.catch((x) => typed.push(x));
  k.held.get("num7")!();
  k.held.get("Shift+8")!();
  assert.deepEqual(typed, ["7", "8"]);
  const left: string[] = [];
  const stuck = new CaughtKeys({ register: () => true, unregister: (a) => (left.push(a), assert.fail()) });
  stuck.catch(() => {});
  stuck.release();
  assert.equal(left.length, k.held.size);
  stuck.release();
  assert.equal(left.length, k.held.size); // each is given back once
});

test("what a field shows while typing", () => {
  const type = (start: string, ...keys: TypedKey[]) => keys.reduce((s, k, i) => typeKey(s, k, i === 0), start);
  assert.equal(type("61", "7"), "7"); // the first key replaces the number
  assert.equal(type("61", "7", "0"), "70");
  assert.equal(type("61", "back"), "");
  assert.equal(type("61", "back", "4", "2", "back"), "4");
  assert.equal(type("61", ".", "5"), "0.5");
  assert.equal(type("61", "1", ".", ".", "5", "."), "1.5");
  assert.equal(type("61", "enter"), "61");
  assert.equal(type("61", ...(Array(12).fill("9") as TypedKey[])), "999999");
  assert.equal(type("", "back", "back"), "");
});
