// The Passive tree in its own window: the same view as the main window's tab.
import { mountTree } from "./tree.js";

const view = mountTree(document.getElementById("tree-root"), window.poeTree, { standalone: true });
void view.activate();
// Back in this window after changing the guide or character elsewhere: show the new builds.
window.addEventListener("focus", () => void view.activate());
