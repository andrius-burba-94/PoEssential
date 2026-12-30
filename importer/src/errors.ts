export type BuildImportErrorCode =
  | "EMPTY_INPUT"
  | "UNSUPPORTED_URL"
  | "DOWNLOAD_FAILED"
  | "INVALID_CODE"
  | "INVALID_XML"
  | "NOT_A_BUILD";

export class BuildImportError extends Error {
  readonly code: BuildImportErrorCode;

  constructor(code: BuildImportErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "BuildImportError";
    this.code = code;
  }
}

/** A non-fatal problem found while importing (one bad item, an unknown slot...). */
export interface ImportWarning {
  code:
    | "ITEM_PARSE_FAILED"
    | "ITEM_MISSING"
    | "SET_EMPTY"
    | "SPEC_MISSING_CLASS"
    | "LOADOUT_FALLBACK"
    | "DUPLICATE_LINK_ID"
    | "BUILD_TRIMMED"
    | "MORE_WARNINGS";
  /** For the player, in plain words: what's affected and what it means for them. */
  message: string;
  /** The technical reason, for logs and the CLI (not shown to players). */
  detail?: string;
}
