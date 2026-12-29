import type { Character, PobTarget } from "./character.js";
import type { GemAsk, GemCard, PobEngine, PobStats, TreeHover, TreeNode, TreeSpec } from "./pob/engine.js";

/**
 * The Passive tree view: shows the guide's and the character's trees, lets the player try
 * changes and shows what PoB says they do. It runs its own PoB process (started when the view
 * asks, stopped after a few idle minutes), so edits never touch the build the hotkey uses.
 *
 * One build is loaded for editing at a time (the last one asked for); the other side of a
 * comparison is a snapshot of its tree and stats.
 *
 * Starting PoB and reading a tree takes seconds the first time, so while the app window is
 * open the tree the view will open on is loaded ahead of time, quietly (warmUp).
 */
export type TreeSource = "guide" | "character";
export const isTreeSource = (v: unknown): v is TreeSource => v === "guide" || v === "character";

export interface TreeView {
  ok: boolean;
  error?: string;
  source?: TreeSource;
  label?: string;
  /** The build's hash: a reply for another build than the one shown is ignored. */
  hash?: string;
  nodes?: TreeNode[];
  /** As the build was loaded (what Reset returns to). */
  base?: { allocated: number[]; stats: PobStats; points?: TreeSpec["points"] };
  current?: TreeSpec;
  /** The guide's levelling order (Maxroll's Leveling Path): its passives in the order it takes them. */
  order?: number[];
}

const IDLE_STOP_MS = 5 * 60 * 1000;

/** The levelling order of the loadout's tree, when the guide has one (see the importer's poessentialOrder). */
export function levelingOrder(target: Pick<PobTarget, "build" | "loadout">): number[] | undefined {
  const index = target.loadout?.treeSpecIndex;
  const order = target.build?.treeSpecs.find((s) => s.index === index)?.levelingOrder;
  return order && order.length > 1 ? order : undefined;
}

/** Art paths of the trees loaded so far: the only passive icons the app will download (see itemArt.ts). */
export const treeArtPaths = new Set<string>();

export class PassiveTreeService {
  private engine?: PobEngine;
  private engineDir?: string;
  /** The build loaded for editing, and its tree as loaded. */
  private editing?: { source: TreeSource; hash: string; label: string; nodes: TreeNode[]; base: NonNullable<TreeView["base"]>; order?: number[] };
  private idle?: NodeJS.Timeout;
  /** Loads run one after another, so a warm-up and the view never load builds at the same time. */
  private queue: Promise<unknown> = Promise.resolve();
  /** The tree the view showed last (it opens on that one again). */
  private lastSource?: TreeSource;

  constructor(
    private readonly character: Character,
    private readonly log: (event: string, detail?: unknown) => void,
  ) {}

  /** Which trees can be shown, for the view's source switch. */
  sources(): { guide?: { label: string; hash: string; hasPath: boolean }; character?: { label: string; hash: string }; pob: boolean; warm: boolean } {
    const t = this.character.treeTargets();
    return {
      // hasPath: the guide's loadout has a leveling path, so the view can offer it before loading the guide.
      ...(t.guide ? { guide: { label: t.guide.label, hash: t.guide.hash, hasPath: !!levelingOrder(t.guide) } } : {}),
      ...(t.character ? { character: { label: t.character.label, hash: t.character.hash } } : {}),
      pob: !!this.character.pobDir(),
      // PoB is already running (or starting) for the tree: no cold start to warn about.
      warm: !!this.engine,
    };
  }

  /** The tree the view will open on: the one it showed last, else the guide's, else the character's. */
  private firstSource(): TreeSource | undefined {
    const t = this.character.treeTargets();
    if (this.lastSource && t[this.lastSource]) return this.lastSource;
    return t.guide ? "guide" : t.character ? "character" : undefined;
  }

  /** Nothing to warm up: that build is loaded already, or another build is being edited (its edits stay). */
  private warmEnough(source: TreeSource): boolean {
    if (!this.editing) return false;
    return this.editing.source !== source || this.editing.hash === this.character.treeTargets()[source]?.hash;
  }

  /** Loads the tree the view will open on, in the background, so opening the view is quick. */
  warmUp(): Promise<void> {
    const source = this.firstSource();
    if (!source || !this.character.pobDir() || this.warmEnough(source)) return Promise.resolve();
    const t0 = Date.now();
    return this.run(async () => {
      if (this.warmEnough(source)) return; // the view loaded it meanwhile
      const r = await this.loadNow(source);
      this.log("tree-warmed", { source, ok: r.ok, ms: Date.now() - t0, ...(r.ok ? {} : { error: r.error }) });
    });
  }

  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private getEngine(): PobEngine | undefined {
    this.touch();
    const dir = this.character.pobDir();
    if (this.engine && this.engineDir !== dir) this.stop();
    if (!this.engine && dir) {
      this.engine = this.character.newEngine(() => undefined);
      this.engineDir = dir;
    }
    return this.engine;
  }

  private touch(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = setTimeout(() => {
      this.log("tree-engine-idle-stop");
      this.stop();
    }, IDLE_STOP_MS);
    this.idle.unref?.();
  }

  /** Loads a build's tree (and makes it the one edits apply to). Edits so far are kept when it's the same build. */
  load(source: TreeSource): Promise<TreeView> {
    this.lastSource = source;
    return this.run(() => this.loadNow(source));
  }

  private async loadNow(source: TreeSource): Promise<TreeView> {
    const target: PobTarget | undefined = this.character.treeTargets()[source];
    if (!target) return { ok: false, error: source === "guide" ? "Import a guide first." : "Add your character first." };
    const engine = this.getEngine();
    if (!engine) return { ok: false, error: "Path of Building isn't set up yet." };
    try {
      const same = this.editing?.hash === target.hash;
      const loaded = await engine.loadCharacter(target.xml, target.hash, target.label, target.sets);
      // loadCharacter answers just { ok: true } when this build was already loaded: keep its edits.
      if (same && this.editing && loaded.stats === undefined) {
        const current = await engine.treeSpec();
        return this.view(current);
      }
      const data = await engine.treeData();
      if (!data.ok || !data.nodes) return { ok: false, error: data.error ?? "Path of Building couldn't read this tree." };
      const { nodes, ...spec } = data;
      for (const n of nodes) for (const { ic } of [n, ...(n.opts ?? [])]) if (ic) treeArtPaths.add(ic);
      const order = levelingOrder(target);
      this.editing = { source, hash: target.hash, label: target.label, nodes, base: { allocated: spec.allocated ?? [], stats: spec.stats ?? {}, points: spec.points }, ...(order ? { order } : {}) };
      this.log("tree-loaded", { source, nodes: nodes.length, allocated: spec.allocated?.length, treeVersion: spec.treeVersion });
      return this.view(spec);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  private view(current: TreeSpec): TreeView {
    const e = this.editing!;
    return { ok: true, source: e.source, label: e.label, hash: e.hash, nodes: e.nodes, base: e.base, current, ...(e.order ? { order: e.order } : {}) };
  }

  /** The edited build's id, so the view can tell whether an answer is about what it shows. */
  private withHash<T extends object>(r: T): T & { hash?: string } {
    return { ...r, ...(this.editing ? { hash: this.editing.hash } : {}) };
  }

  /** set (PoE2): 0 normal points, 1-3 into weapon set I-III. */
  async toggle(nodeId: number, set = 0): Promise<TreeSpec & { hash?: string }> {
    const engine = this.getEngine();
    if (!engine || !this.editing) return { ok: false, error: "No tree is loaded." };
    try {
      return this.withHash(await engine.treeToggle(nodeId, set));
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async reset(): Promise<TreeSpec & { hash?: string }> {
    const engine = this.getEngine();
    if (!engine || !this.editing) return { ok: false, error: "No tree is loaded." };
    try {
      return this.withHash(await engine.treeReset());
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async hover(nodeId: number, set = 0): Promise<TreeHover & { hash?: string }> {
    const engine = this.engine;
    if (!engine || !this.editing) return { ok: false };
    this.touch();
    try {
      return this.withHash(await engine.treeHover(nodeId, set));
    } catch {
      return { ok: false };
    }
  }

  /** Stats for the edited build with exactly these passives (the other tree's, in a comparison). */
  async whatIf(ids: number[], sets?: Record<string, number>, options?: Record<string, number>): Promise<{ ok: boolean; error?: string; base?: PobStats; stats?: PobStats; hash?: string }> {
    const engine = this.getEngine();
    if (!engine || !this.editing) return { ok: false, error: "No tree is loaded." };
    try {
      return this.withHash(await engine.treeWhatIf(ids, sets, options));
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Which weapon set the numbers are for (PoE2): 1-3, or 0 for the build's own. */
  async weaponSet(set: number): Promise<TreeSpec & { hash?: string }> {
    const engine = this.getEngine();
    if (!engine || !this.editing) return { ok: false, error: "No tree is loaded." };
    try {
      return this.withHash(await engine.treeWeaponSet(set));
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /**
   * What Path of Building's gem tooltips say (Home's gem cards, see gemCards.ts). It only reads game
   * data, so whichever build is loaded stays as it is; with none loaded, the view's own is loaded.
   */
  gemCards(gems: GemAsk[]): Promise<(GemCard | undefined)[]> {
    return this.run(async () => {
      for (let attempt = 0; ; attempt++) {
        if (!this.editing) {
          const source = this.firstSource();
          if (!source) throw new Error("Import a guide first.");
          const r = await this.loadNow(source);
          if (!r.ok) throw new Error(r.error ?? "Path of Building couldn't load the build.");
        }
        const engine = this.getEngine();
        if (!engine) throw new Error("Path of Building isn't set up yet.");
        const res = await engine.gemCards(gems);
        if (res.failed) this.log("gem-cards-failed", res.failed);
        if (res.ok && res.cards) return res.cards.map((c) => c || undefined);
        // PoB restarted since the build was loaded: load it again, once.
        if (!res.noBuild || attempt) throw new Error(res.error ?? "Path of Building couldn't read the gems.");
        this.editing = undefined;
      }
    });
  }

  stop(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = undefined;
    this.engine?.stop();
    this.engine = undefined;
    this.editing = undefined;
  }
}
