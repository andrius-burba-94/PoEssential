import { check } from "./check.mjs";
import { filter } from "./filter.mjs";
import { gap } from "./gap.mjs";
import { guide } from "./guide.mjs";
import { more } from "./more.mjs";
import { patch } from "./patch.mjs";
import { pob } from "./pob.mjs";
import { targets } from "./targets.mjs";
import { tree } from "./tree.mjs";

/** The tour's videos, in the tour's order. Each one films its pictures and tells its story. */
export const TOUR = [check, guide, pob, targets, more];
/** The README's extra videos (Path of Exile 2 only): they land in docs/videos/, not in the app. */
export const README = [tree, gap, patch, filter];
/** Everything capture, build and render go through (--only picks some). */
export const VIDEOS = [...TOUR, ...README];
/** Whether a video is made for this game: the README's are made for Path of Exile 2 only. */
export const forGame = (video, game) => !video.readme || game === "poe2";
