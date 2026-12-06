export { decodeBuildCode, encodeBuildCode } from "./codec.js";
export { BuildImportError, type BuildImportErrorCode, type ImportWarning } from "./errors.js";
export {
  DEFAULT_USER_AGENT,
  detectInputKind,
  importBuild,
  importBuildFromText,
  type BuildSource,
  type ImportOptions,
  type ImportResult,
} from "./importBuild.js";
export { activeMods, displayName, parseItemText } from "./item.js";
export {
  loadoutForLevel,
  makeLoadout,
  parseLevelRange,
  resolveLoadouts,
  setsForLevel,
  splitLinkTitle,
  type SetChoice,
} from "./loadouts.js";
export {
  checkAgainstLoadout,
  checkAgainstTargets,
  checkItem,
  slotsForItemClass,
  type CheckResult,
  type CheckRow,
  type SlotCheck,
  type VerdictLevel,
} from "./check/checkItem.js";
export { classesForSlot, EDITOR_SLOTS, slotCatalog, type CatalogStat, type SlotCatalog } from "./check/catalog.js";
export { baseRolls, type BaseRoll } from "./stats/baseRoll.js";
export { FRIENDLY, statName, type StatName } from "./stats/names.js";
export {
  effectiveTargets,
  named,
  refreshGuideTargets,
  targetFromGuideItem,
  targetSetFromLoadout,
  type SlotTarget,
  type StatRequirement,
  type TargetOptions,
  type TargetSet,
} from "./check/targets.js";
export { craftableAs, identifyAffix, summarizeAffixes, type AffixInfo, type AffixSummary } from "./stats/affixes.js";
export { gameData, setGameDataDir } from "./stats/data.js";
export { itemContext, normalizeItem, normalizeMod, resolveRanges, type NormalizedItem, type NormalizedMod } from "./stats/normalize.js";
export { PSEUDO_STATS, pseudoValue, statValue } from "./stats/pseudo.js";
export type * from "./model.js";
export { parseBuildXml } from "./parseBuild.js";
export { BUILD_SITES, resolveBuildSite, type BuildSite } from "./sites.js";
export {
  BASE_SLOTS,
  equippedItems,
  getLoadout,
  isAbyssalSlot,
  isSwapSlot,
  isTreeJewelSlot,
  parentSlot,
  skillsInSlot,
  type EquippedEntry,
} from "./slots.js";
