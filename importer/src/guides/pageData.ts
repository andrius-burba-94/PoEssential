/**
 * Reads the JSON a web page embeds for its own scripts (window.__PRELOADED_STATE__ = {...},
 * window.__remixContext = {...}). The object is found by scanning for its matching closing
 * brace, string-aware, so braces inside strings don't end it early.
 */
export function embeddedJson(html: string, marker: string): unknown {
  const at = html.indexOf(marker);
  if (at < 0) return undefined;
  let i = at + marker.length;
  while (i < html.length && html[i] !== "{") {
    if (!/\s|=/.test(html[i]!)) return undefined;
    i++;
  }
  const start = i;
  let depth = 0;
  let inString = false;
  for (; i < html.length; i++) {
    const c = html[i]!;
    if (inString) {
      if (c === "\\") i++;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
export const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const text = (v: unknown, max = 500): string | undefined => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);

/** Depth-first search for the first object with one of these keys (bounded, for untrusted page data). */
export function findKey(root: unknown, keys: string[], accept: (v: unknown) => boolean = () => true): unknown {
  const stack: unknown[] = [root];
  let seen = 0;
  while (stack.length && seen++ < 500_000) {
    const v = stack.pop();
    if (Array.isArray(v)) {
      for (let j = v.length - 1; j >= 0; j--) stack.push(v[j]);
    } else if (isObj(v)) {
      for (const k of keys) if (k in v && accept(v[k])) return v[k];
      for (const val of Object.values(v)) if (val && typeof val === "object") stack.push(val);
    }
  }
  return undefined;
}
