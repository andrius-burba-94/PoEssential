/**
 * How much of a shared build is read. Anyone can write one, a few KB of code hold hundreds of
 * thousands of elements, and the app goes through a build at import, at every start and for every
 * item check, so a crafted one could freeze it for good (security scan 2026-12-30). All far above
 * real builds: the largest looked at had 10 trees, 135 items, 20 filled slots and 25 gem groups.
 */
export const LIMITS = {
  /** Passive trees, item sets, skill sets and config sets, each; and loadouts. */
  sets: 200,
  /** Characters of a set's title: loadouts, labels and warnings all repeat it. */
  title: 300,
  /** Filled slots of an item set, and jewels in a tree. */
  slots: 100,
  jewels: 100,
  passives: 2000,
  /** Gem groups of a skill set, and gems of a group. */
  skills: 300,
  gems: 50,
  items: 5000,
  /** Mod lines of all items together. */
  modLines: 100_000,
  /**
   * Mod lines of one item. A unique lists the lines of all its variants (Forbidden Shako has a few
   * hundred), so only the ones that apply are held to what an item can really have.
   */
  itemLines: 2000,
  activeLines: 100,
  warnings: 50,
} as const;
