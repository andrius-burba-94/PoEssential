import { check } from "./check.mjs";
import { guide } from "./guide.mjs";
import { more } from "./more.mjs";
import { pob } from "./pob.mjs";
import { targets } from "./targets.mjs";

/** The tour's videos, in the tour's order. Each one films its pictures and tells its story. */
export const VIDEOS = [check, guide, pob, targets, more];
