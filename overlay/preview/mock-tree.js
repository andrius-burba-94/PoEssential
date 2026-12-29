// Mock tree bridge for the design preview: a made-up tree (rings of groups around a class start)
// with fake PoB numbers, so tree.js can be looked at in a browser. Sets window.poeTree and
// window.makeFakeTreeApi (mock-settings.js uses it for poeSettings.tree).
(function () {
  // ?game=poe1: PoE1's tree (+10 Strength / Dexterity / Intelligence passives, no weapon sets).
  const poe1 = new URLSearchParams(location.search).get("game") === "poe1";
  const ATTRS = ["Strength", "Dexterity", "Intelligence"];
  const nodes = [];
  const add = (n) => (nodes.push(n), n);
  let id = 100;
  add({ id: 1, x: 0, y: 0, t: "C", n: "Seven Ranger", s: [], l: [], start: 1 });
  const groups = [];
  for (let ring = 1; ring <= 5; ring++) {
    const count = ring * 6;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + ring * 0.3;
      groups.push({ id: groups.length + 1, x: Math.cos(a) * ring * 1500, y: Math.sin(a) * ring * 1500, ring });
    }
  }
  const words = ["Life", "Projectile Damage", "Evasion", "Cold Damage", "Attack Speed", "Energy Shield", "Critical Strike Chance", "Fire Resistance"];
  // Real PoE2 icon paths for each word (normal passive, notable), served by the preview's /passive-art/ proxy.
  const P = "Art/2DArt/SkillIcons/passives/";
  const icons = {
    Life: ["life1", "LifeRecoupNotable"],
    "Projectile Damage": ["IncreasedProjectileSpeedNode", "DexterityAttackDamageNotable"],
    Evasion: ["EvasionNode", "DexterityStealthNotable"],
    "Cold Damage": ["avoidchilling", "DexterityImpaleNotable"],
    "Attack Speed": ["DexterityAttackDamageNode", "DexteritySpeedrecoveryNotable"],
    "Energy Shield": ["EnergyShieldNode", "LifeRegenerationLowlifeBonusNotable"],
    "Critical Strike Chance": ["criticalstrikechance", "CriticalStrikesNotable"],
    "Fire Resistance": ["flaskstr", "InstillationsNotable1"],
  };
  for (const g of groups) {
    const r = 260;
    const ids = [];
    const k = 6;
    for (let i = 0; i < k; i++) {
      const a = (i / k) * Math.PI * 2;
      const w = words[(g.id + i) % words.length];
      const notable = i === 0 && g.id % 3 === 0;
      const keystone = i === 0 && g.id % 17 === 0;
      const t = keystone ? "K" : notable ? "N" : g.id % 11 === 0 && i === 3 ? "J" : "n";
      // Small attribute passives: PoE2's "+5 to any Attribute" (picked once allocated), PoE1's fixed +10.
      if (t === "n" && (i === 2 || i === 4) && g.id % 2 === 0) {
        const at = ATTRS[(g.id + i) % 3];
        const n = add(
          poe1
            ? { id: id++, t, n: at, s: [`+10 to ${at}`], ic: `${P}plus${at.toLowerCase()}` }
            : { id: id++, t, n: "Attribute", s: ["+5 to any Attribute"], attr: 1, ic: `${P}plusattribute` },
        );
        Object.assign(n, { x: Math.round(g.x + Math.sin(a) * r), y: Math.round(g.y - Math.cos(a) * r), l: [], g: g.id, o: 2, gx: Math.round(g.x), gy: Math.round(g.y), r });
        ids.push(n.id);
        continue;
      }
      const n = add({
        id: id++,
        x: Math.round(g.x + Math.sin(a) * r),
        y: Math.round(g.y - Math.cos(a) * r),
        t,
        n: keystone ? "Iron Reflexes" : notable ? `Master of ${w}` : t === "J" ? "Jewel Socket" : w,
        s: t === "J" ? [] : [`${notable ? 20 : 8}% increased ${w}`, ...(notable ? ["+10 to maximum Life"] : [])],
        ic: t === "J" ? undefined : P + icons[w][notable || keystone ? 1 : 0],
        l: [],
        g: g.id,
        o: 2,
        gx: Math.round(g.x),
        gy: Math.round(g.y),
        r,
      });
      // PoE2: some notables offer options, one of which is picked (the build's own, or the first).
      if (!poe1 && notable && !keystone && g.id % 6 === 0) {
        n.n = "Projectile Proximity Specialisation";
        n.opts = [
          { e: 59542, n: "Far Shot", s: ["Projectiles deal 0% more Hit damage to targets in the first 3.5 metres of their movement, scaling up with distance travelled to reach 20% after 7 metres"], ic: `${P}DeadEye/DeadeyeDealMoreProjectileDamageFarAway` },
          { e: 41875, n: "Point Blank", s: ["Projectiles deal 20% more Hit damage to targets in the first 3.5 metres of their movement, scaling down with distance travelled to reach 0% after 7 metres"], ic: `${P}DeadEye/DeadeyeDealMoreProjectileDamageClose` },
        ];
        n.s = n.opts.flatMap((o) => [o.n, ...o.s]);
        n.ic = `${P}DeadEye/DeadeyeProjectileDamageChoose`;
      }
      ids.push(n.id);
    }
    for (let i = 0; i < k; i++) {
      const a = nodes.find((n) => n.id === ids[i]);
      const b = ids[(i + 1) % k];
      a.l.push(b);
    }
    g.entry = ids[0];
    // Some groups have an emblem in the middle (PoE2 1.0): a picture, not a passive.
    if (g.id % 4 === 1) add({ id: id++, x: Math.round(g.x), y: Math.round(g.y), t: "I", n: "Critical Mastery", s: [], l: [], g: g.id, gx: Math.round(g.x), gy: Math.round(g.y), ic: "Art/2DArt/UIImages/InGame/PassiveMastery/MasteryBackgroundGraphic/MasteryCriticalsPattern" });
  }
  // Links between groups: each to its nearest inner neighbour, plus ring neighbours.
  for (const g of groups) {
    const inner = groups.filter((h) => h.ring === g.ring - 1);
    const near = inner.sort((p, q) => Math.hypot(p.x - g.x, p.y - g.y) - Math.hypot(q.x - g.x, q.y - g.y))[0];
    const from = nodes.find((n) => n.id === g.entry);
    if (near) from.l.push(near.entry);
    else nodes[0].l.push(g.entry);
  }
  for (const n of nodes) n.l = n.l.map((x) => x).filter((x, i, all) => all.indexOf(x) === i);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const neighbours = new Map(nodes.map((n) => [n.id, new Set()]));
  for (const n of nodes) for (const o of n.l) {
    neighbours.get(n.id).add(o);
    neighbours.get(o).add(n.id);
  }
  const reach = (alloc, from) => {
    const seen = new Set([from]);
    const q = [from];
    while (q.length) for (const o of neighbours.get(q.shift())) if (alloc.has(o) && !seen.has(o)) (seen.add(o), q.push(o));
    return seen;
  };
  const path = (alloc, to) => {
    const prev = new Map([[to, undefined]]);
    const q = [to];
    while (q.length) {
      const c = q.shift();
      if (alloc.has(c)) {
        const out = [];
        for (let x = prev.get(c); x !== undefined; x = prev.get(x)) out.push(x);
        return out;
      }
      for (const o of neighbours.get(c)) if (!prev.has(o)) (prev.set(o, c), q.push(o));
    }
    return [];
  };
  // A plausible allocation: walk out from the start.
  const grow = (seed, n) => {
    const alloc = new Set([1]);
    let rnd = seed;
    const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
    while (alloc.size < n) {
      const frontier = [...alloc].flatMap((a) => [...neighbours.get(a)]).filter((x) => !alloc.has(x));
      alloc.add(frontier[Math.floor(rand() * frontier.length)]);
    }
    return alloc;
  };
  // The guide's sets: each a bigger tree (grown from the same seed, so later sets keep earlier passives).
  const guideSets = [
    { key: "act12", label: "Campaign Act 1–2", levelRange: { min: 1, max: 30 }, size: 30 },
    { key: "act34", label: "Campaign Act 3–4", levelRange: { min: 30, max: 55 }, size: 60 },
    { key: "early", label: "Early maps", levelRange: { min: 55, max: 80 }, size: 90 },
    { key: "end", label: "Endgame (budget)", levelRange: { min: 80 }, size: 110 },
    { key: "boss", label: "Boss swap", size: 112 },
  ];
  let guideSet = "early";
  const builds = {
    guide: { label: "Deadeye (Ranger) · Early maps", hash: "g1:early", alloc: grow(7, 90), cls: "Ranger", asc: "Deadeye" },
    character: { label: "Monkuozas · Martial Artist · Lv 86", hash: "c1", alloc: grow(3, 102), cls: "Monk", asc: "Martial Artist" },
  };
  /** PoE2: the attribute picked for each allocated attribute passive (PoB's default for new ones is Strength). */
  const choice = new Map();
  const attrOf = (id) => {
    const n = byId.get(id);
    if (n?.attr) return choice.get(id) ?? ATTRS[id % 3];
    const m = /^\+\d+ to (\w+)$/.exec(n?.s?.[0] ?? "");
    return m ? m[1] : undefined;
  };
  const statsFor = (alloc) => {
    let life = 900, dps = 120000, es = 0, ev = 3000;
    const attr = { Strength: 120, Dexterity: 260, Intelligence: 80 };
    for (const id of alloc) {
      const n = byId.get(id);
      const at = attrOf(id);
      if (at) attr[at] += poe1 ? 10 : 5;
      const s = (n?.s ?? []).join(" ");
      if (/Life/.test(s)) life += /maximum Life/.test(s) ? 10 : 18;
      if (/Damage|Speed|Critical/.test(s)) dps *= 1.012;
      if (/Energy/.test(s)) es += 25;
      if (/Evasion/.test(s)) ev += 120;
    }
    return { FullDPS: dps, Life: life, EnergyShield: es, Evasion: ev, TotalEHP: life * 4 + es * 3, ...(poe1 ? {} : { Spirit: 100 }), FireResist: 75, ColdResist: 75, LightningResist: 75, ChaosResist: 12, Str: attr.Strength, Dex: attr.Dexterity, Int: attr.Intelligence };
  };
  window.makeFakeTreeApi = function () {
    let editing;
    let current;
    const base = {};
    // PoE2 weapon set passives: node id -> set (1-3). The guide puts its last few passives into sets.
    let modes = new Map();
    let weaponSet = 1;
    const baseModes = {};
    const startModes = (src, alloc) => {
      const m = new Map();
      if (src !== "guide" || poe1) return m;
      const leaves = [...alloc].filter((id) => byId.get(id)?.t === "n").slice(-10);
      leaves.forEach((id, i) => m.set(id, i < 4 ? 1 : i < 7 ? 2 : 3));
      return m;
    };
    const spec = (src, alloc) => {
      const sets = {};
      for (const [id, m] of modes) if (alloc.has(id)) (sets[m] ??= []).push(id);
      const ws = [sets[1]?.length ?? 0, sets[2]?.length ?? 0, sets[3]?.length ?? 0];
      const attributes = {};
      for (const nid of alloc) if (byId.get(nid)?.attr) (attributes[{ Strength: "str", Dexterity: "dex", Intelligence: "int" }[attrOf(nid)]] ??= []).push(nid);
      if (poe1) return { ok: true, hash: builds[src].hash, className: builds[src].cls, ascendancy: builds[src].asc, allocated: [...alloc], points: { used: alloc.size - 1, ascendancy: 6 }, mainSkill: "Tornado Shot", stats: statsFor(alloc) };
      // The guide picked Point Blank, the character Far Shot.
      const options = Object.fromEntries([...alloc].filter((nid) => byId.get(nid)?.opts).map((nid) => [nid, src === "guide" ? 41875 : 59542]));
      return { ok: true, attributes, options, hash: builds[src].hash, className: builds[src].cls, ascendancy: builds[src].asc, allocated: [...alloc], points: { used: alloc.size - 1, ascendancy: 6, normal: alloc.size - 1 - ws[0] - ws[1] - ws[2], weaponSets: ws, weaponSetMax: 24, weaponSetCount: 3 }, weaponSets: sets, weaponSetsOn: true, activeWeaponSet: weaponSet, mainSkill: "Ice Shot", stats: statsFor(alloc) };
    };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const listeners = [];
    return {
      sources: async () => ({
        guide: { label: builds.guide.label, hash: builds.guide.hash, hasPath: true },
        character: { label: builds.character.label, hash: "c1" },
        guideSets: { loadouts: guideSets.map(({ size, ...l }) => ({ ...l, kind: "loadout" })), selected: guideSet, current: guideSets.find((s) => s.key === guideSet).label },
        pob: true,
        game: poe1 ? "PoE1" : "PoE2",
      }),
      load: async (src) => {
        await wait(300);
        editing = src;
        base[src] = new Set(builds[src].alloc);
        current = new Set(base[src]);
        baseModes[src] = startModes(src, base[src]);
        modes = new Map(baseModes[src]);
        weaponSet = 1;
        const b = spec(src, base[src]);
        // The guide's leveling path (a Maxroll guide's): its passives in the order they were grown.
        const order = src === "guide" ? [...builds.guide.alloc].filter((id) => id !== 1) : undefined;
        return { ok: true, source: src, label: builds[src].label, hash: builds[src].hash, nodes, base: { allocated: b.allocated, stats: b.stats, points: b.points }, current: b, ...(order ? { order } : {}) };
      },
      toggle: async (nid, set = 0) => {
        await wait(120);
        const n = byId.get(nid);
        if (current.has(nid)) {
          current.delete(nid);
          modes.delete(nid);
          choice.delete(nid);
          current = reach(current, 1);
        } else {
          if (set && (n?.t === "K" || n?.t === "J")) return { ok: false, error: `${n.t === "K" ? "Keystones" : "Jewel sockets"} always use normal points. Pick Main tree to allocate it.` };
          const p = path(current, nid);
          if (!p.length) return { ok: false, error: "That passive can't be reached from your tree." };
          for (const x of p) {
            current.add(x);
            if (byId.get(x)?.attr) choice.set(x, "Strength");
            if (set) modes.set(x, set);
          }
        }
        const r = spec(editing, current);
        listeners.forEach((f) => f(r));
        return r;
      },
      reset: async () => {
        choice.clear();
        current = new Set(base[editing]);
        modes = new Map(baseModes[editing]);
        return spec(editing, current);
      },
      weaponSet: async (set) => {
        await wait(150);
        weaponSet = set || 1;
        return spec(editing, current);
      },
      hover: async (nid, set = 0) => {
        await wait(80);
        const alloc = current.has(nid);
        const t = byId.get(nid)?.t;
        if (!alloc && set && (t === "K" || t === "J")) return { ok: true, alloc, blocked: `${t === "K" ? "Keystones" : "Jewel sockets"} always use normal points. Pick Main tree to allocate it.`, reachable: false };
        const p = alloc ? [...current].filter((x) => !reach(new Set([...current].filter((y) => y !== nid)), 1).has(x)) : path(current, nid);
        const with1 = new Set(current);
        const withPath = new Set(current);
        if (alloc) {
          with1.delete(nid);
          for (const x of p) withPath.delete(x);
        } else {
          with1.add(nid);
          for (const x of p) withPath.add(x);
        }
        return { ok: true, alloc, reachable: true, ...(!alloc && byId.get(nid)?.opts ? { option: editing === "guide" ? 41875 : 59542 } : {}), pathLength: p.length, base: statsFor(current), node: statsFor(with1), path: statsFor(withPath) };
      },
      whatIf: async (ids) => {
        await wait(200);
        return { ok: true, base: statsFor(current), stats: statsFor(new Set(ids)) };
      },
      openWindow: async () => window.open("/tree.html"),
      onChanged: (cb) => listeners.push(cb),
    };
  };
  window.poeTree = window.makeFakeTreeApi();
})();
