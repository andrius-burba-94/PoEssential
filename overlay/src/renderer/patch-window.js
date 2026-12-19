// The Patch impact report in its own window (patch.html): the same page as the main window's dialog.
import { mountPatch } from "./patch.js";

mountPatch(document.getElementById("patch-root"), window.poePatch);
