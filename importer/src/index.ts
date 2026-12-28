export { decodeBuildCode, encodeBuildCode } from "./codec.js";
export { currentGame, dataFolderName, setGame, type GameId } from "./game.js";
export { guideFromBuildFiles, guideKey, MAX_BUILD_FILE_CHARS, parseBuildFile, type BuildFile } from "./guides/buildFile.js";
export { guideToPobXml, repairGuideXml } from "./guides/toPob.js";
export type { GuideBuild, GuideItem, GuideVariant } from "./guides/model.js";
export { findClass, uniqueStatLines } from "./guides/data.js";
export { BuildImportError, type BuildImportErrorCode, type ImportWarning } from "./errors.js";
export {
  DEFAULT_USER_AGENT,
  detectInputKind,
  importBuild,
  importBuildFiles,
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
  type CheckOptions,
  type CheckResult,
  type CheckRow,
  type SlotCheck,
  type VerdictLevel,
} from "./check/checkItem.js";
export { classesForSlot, EDITOR_SLOTS, editorSlots, POE2_EDITOR_SLOTS, slotCatalog, type CatalogStat, type SlotCatalog } from "./check/catalog.js";
export { baseRolls, type BaseRoll } from "./stats/baseRoll.js";
export { baseDefences, itemBaseDefences, type BaseDefences } from "./stats/baseDefences.js";
export { itemFacts, type DamageType, type ItemFacts, type Span } from "./stats/itemFacts.js";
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
export { craftableAs, identifyAffix, statAffix, summarizeAffixes, textAffix, type AffixInfo, type AffixSummary } from "./stats/affixes.js";
export { gameData, setGameDataDir, tradeStatIds, tradeStatTypes } from "./stats/data.js";
export { gemArtPath, itemArtPath, knownArtPaths } from "./art.js";
export { filterBaseList, type FilterBaseList } from "./filterBases.js";
export { exchangeIds, isExchangeId } from "./exchange.js";
export { tierAllowance, tierLadder } from "./stats/tiers.js";
export { classFromLine, isAnyRoll, itemContext, lowestRoll, normalizeItem, normalizeMod, resolveRanges, type NormalizedItem, type NormalizedMod } from "./stats/normalize.js";
export { PSEUDO_STATS, pseudoValue, statValue } from "./stats/pseudo.js";
export type * from "./model.js";
export { noteLength, type NoteBlock, type NoteRun, type NoteSection } from "./guides/notes.js";
export { parseBuildXml } from "./parseBuild.js";
export { BUILD_SITES, buildSites, POE2_BUILD_SITES, resolveBuildSite, type BuildSite } from "./sites.js";
export {
  BASE_SLOTS,
  equippedItems,
  getLoadout,
  isAbyssalSlot,
  isItemSocketSlot,
  isSwapSlot,
  isTreeJewelSlot,
  mainWeaponSlot,
  parentSlot,
  weaponSetOf,
  skillsInSlot,
  type EquippedEntry,
} from "./slots.js";
