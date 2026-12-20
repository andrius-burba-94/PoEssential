// Builds the app for the system it runs on: npm run package  (in overlay/)
//   Windows: the NSIS installer.  Linux: an AppImage (x64).
//
//   1. compiles the importer and the overlay (TypeScript),
//   2. bundles the main process and the PoB host process with esbuild (koffi and
//      electron-updater stay real node_modules; koffi has a native part),
//   3. writes build/app-config.json from environment variables,
//   4. Linux: builds the Lua runtime if it isn't there yet (scripts/build-lua-runtime.sh),
//   5. runs electron-builder: the installer or AppImage in release/ (emptied first).
//
// Environment (all optional):
//   POESSENTIAL_RELEASES_REPO    public "owner/repo" for installers: enables app updates and the
//                                signed online list of approved PoB versions
//   POESSENTIAL_ENGINE_LIST_URL  overrides where that list is downloaded from
//   (Uploading to the releases repo is the release workflow's job: electron-builder's own
//   upload creates the GitHub release from two files at once and races itself.)
//   --dir                        unpacked app only (release/win-unpacked, release/linux-unpacked), no installer
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import { Arch, build as electronBuild, Platform } from "electron-builder";

const overlay = join(dirname(fileURLToPath(import.meta.url)), "..");
const importer = join(overlay, "..", "importer");
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: "inherit", shell: true });
const dirOnly = process.argv.includes("--dir");
const linux = process.platform === "linux";

// Each build starts from an empty release/ (older installers would otherwise pile up there).
rmSync(join(overlay, "release"), { recursive: true, force: true });

console.log("» Compiling");
run("npm run build --silent", importer);
run("npx tsc -p tsconfig.json", overlay);

console.log("» Bundling");
mkdirSync(join(overlay, "build"), { recursive: true });
rmSync(join(overlay, "bundle"), { recursive: true, force: true });
const bundled = await esbuild({
  entryPoints: { main: join(overlay, "dist/main/main.js"), hostProcess: join(overlay, "dist/main/pob/hostProcess.js") },
  outdir: join(overlay, "bundle"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // Loaded at runtime with createRequire (koffi has a native part; electron-updater is optional).
  external: ["electron", "koffi", "electron-updater"],
  legalComments: "linked",
  metafile: true,
  logLevel: "warning",
});

console.log("» Third-party notices");
writeFileSync(join(overlay, "build/THIRD-PARTY-NOTICES.md"), thirdPartyNotices(bundled.metafile));

console.log("» App config");
const releasesRepo = process.env.POESSENTIAL_RELEASES_REPO?.trim();
const engineListUrl = process.env.POESSENTIAL_ENGINE_LIST_URL?.trim();
if (releasesRepo && !/^[\w.-]+\/[\w.-]+$/.test(releasesRepo)) throw new Error("POESSENTIAL_RELEASES_REPO must look like owner/repo");
writeFileSync(join(overlay, "build/app-config.json"), JSON.stringify({ ...(releasesRepo ? { releasesRepo } : {}), ...(engineListUrl ? { engineListUrl } : {}) }, null, 2));
if (!existsSync(join(overlay, "build/icon.png"))) run("node scripts/make-icon.mjs", overlay);
if (!existsSync(join(overlay, "build/installerSidebar.bmp"))) run("node scripts/make-installer-art.mjs", overlay);
// Linux: the installed Path of Building's LuaJIT needs lua-utf8.so (see src/main/pob/flatpak.ts).
const luaRuntime = join(overlay, "resources/lua-runtime/linux-x64");
if (linux && !(existsSync(join(luaRuntime, "libluajit-5.1.so.2")) && existsSync(join(luaRuntime, "lua-utf8.so")))) run("bash scripts/build-lua-runtime.sh", overlay);

console.log(`» electron-builder${releasesRepo ? ` (updates from ${releasesRepo})` : " (no update feed)"}`);
const [owner, repo] = releasesRepo ? releasesRepo.split("/") : [];
await electronBuild({
  targets: linux ? Platform.LINUX.createTarget(dirOnly ? "dir" : "AppImage", Arch.x64) : Platform.WINDOWS.createTarget(dirOnly ? "dir" : "nsis", Arch.x64),
  // Build only. With a releases repo set, latest.yml (read by installed apps) is still written
  // to release/; .github/workflows/release.yml uploads it with the installer in one step.
  publish: "never",
  config: {
    appId: "com.poessential.app",
    productName: "PoEssential",
    executableName: "PoEssential",
    copyright: "PoEssential. Not affiliated with or endorsed by Grinding Gear Games.",
    directories: { output: "release", buildResources: "build" },
    files: ["package.json", "bundle/**", "src/renderer/**"],
    // productName also names the settings folder (%APPDATA%\PoEssential) and the install folder;
    // name is what electron-builder uses for internal file names (not the workspace package name).
    extraMetadata: { main: "bundle/main.js", name: "poessential", productName: "PoEssential" },
    extraResources: [
      { from: "pob", to: "pob", filter: ["bridge.lua", "host.lua", "prelude.lua", "_SimpleGraphic.def.lua"] },
      // Linux: PoEssential's LuaJIT and lua-utf8.so (npm run build:lua-runtime).
      ...(linux ? [{ from: "resources/lua-runtime", to: "lua-runtime" }] : []),
      { from: "pob/engines.json", to: "engines.json" },
      { from: "pob/engines-poe2.json", to: "engines-poe2.json" },
      { from: "resources/filters", to: "filters" },
      { from: "resources/filters-poe2", to: "filters-poe2" },
      { from: "../importer/data/generated", to: "data", filter: ["*.json"] },
      { from: "../importer/data/generated-poe2", to: "data-poe2", filter: ["*.json"] },
      { from: "build/app-config.json", to: "app-config.json" },
      { from: "build/THIRD-PARTY-NOTICES.md", to: "THIRD-PARTY-NOTICES.md" },
    ],
    asar: true,
    asarUnpack: ["**/*.node"],
    win: {
      icon: "build/icon.png",
      requestedExecutionLevel: "asInvoker",
    },
    // Linux: one AppImage (no install; Settings can add it to the sign-in apps). Updates are
    // announced but not installed by the app (see NOTICE_ONLY in src/main/appShell.ts).
    linux: {
      icon: "build/icon.png",
      category: "Game",
      synopsis: "Your Path of Exile build guide, in game",
      // X11 (Xwayland), like the game under Proton (see main.ts); saves a restart at launch.
      executableArgs: ["--ozone-platform=x11"],
      artifactName: "PoEssential-${version}-${arch}.${ext}",
    },
    // A wizard: welcome, install for me or for everyone, folder, options (start with Windows,
    // desktop shortcut; see build/installer.nsh), finish with "Run PoEssential". The uninstaller
    // asks whether to remove the settings too.
    nsis: {
      oneClick: false,
      perMachine: false,
      allowElevation: true,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      shortcutName: "PoEssential",
      uninstallDisplayName: "PoEssential",
      runAfterFinish: true,
      deleteAppDataOnUninstall: false,
      installerSidebar: "build/installerSidebar.bmp",
      uninstallerSidebar: "build/uninstallerSidebar.bmp",
      include: "build/installer.nsh",
      artifactName: "PoEssential-Setup-${version}.${ext}",
    },
    // Lock down what the packaged Electron binary allows (see the 2026-12-05 security audit).
    electronFuses: {
      runAsNode: false,
      enableCookieEncryption: true,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
      loadBrowserProcessSpecificV8Snapshot: false,
      // The pages are local files using ES modules, which need file:// privileges.
      grantFileProtocolExtraPrivileges: true,
    },
    publish: owner && repo ? [{ provider: "github", owner, repo, releaseType: "release" }] : null,
  },
});
console.log("» Done: overlay/release/");

/**
 * One file with everything the installer must credit: the importer's and the app's notices, the
 * font licence, and the licence text of every code library that ships (bundled into main.js by
 * esbuild, or installed with the app: koffi and electron-updater with their dependencies).
 */
function thirdPartyNotices(metafile) {
  const roots = new Set();
  // Bundled: every input file under a node_modules folder belongs to that package.
  for (const input of Object.keys(metafile.inputs)) {
    const m = /^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//.exec(input.replace(/\\/g, "/"));
    if (m) roots.add(join(process.cwd(), m[1]));
  }
  // Installed with the app: the production dependency tree (what electron-builder ships).
  const tree = execSync("npm ls --omit=dev --all --parseable", { cwd: overlay, encoding: "utf8" })
    .split(/\r?\n/)
    .filter((l) => l && /node_modules/.test(l));
  for (const dir of tree) roots.add(dir);

  const libs = [...roots]
    .filter((dir) => existsSync(join(dir, "package.json")))
    .map((dir) => {
      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|$)/i.test(f));
      const author = typeof pkg.author === "string" ? pkg.author : pkg.author?.name;
      return { name: pkg.name, version: pkg.version, license: pkg.license ?? "see package", author, text: file ? readFileSync(join(dir, file), "utf8").trim() : undefined };
    })
    .filter((l, i, all) => l.name && all.findIndex((x) => x.name === l.name && x.version === l.version) === i)
    .sort((a, b) => a.name.localeCompare(b.name));

  const parts = [
    "# PoEssential: third-party notices",
    "",
    "PoEssential is open source under the MIT License (https://github.com/andrius-burba-94/PoEssential).",
    "It builds on the work below. This product isn't affiliated with or endorsed by Grinding Gear Games in any way.",
    "",
    readFileSync(join(importer, "NOTICE.md"), "utf8").replace(/^# .*$/m, "# Game data and Path of Building logic").trim(),
    "",
    readFileSync(join(overlay, "NOTICE.md"), "utf8").replace(/^# .*$/m, "# The app").trim(),
    "",
    "# Font licence (Alegreya Sans, Alegreya Sans SC)",
    "",
    "```",
    readFileSync(join(overlay, "src/renderer/fonts/OFL.txt"), "utf8").trim(),
    "```",
    "",
    `# Code libraries (${libs.length})`,
    "",
  ];
  for (const l of libs) {
    parts.push(`## ${l.name} ${l.version} (${l.license})`, "");
    if (l.text) parts.push("```", l.text, "```", "");
    else parts.push(`No licence file in the package; its package.json says ${l.license}${l.author ? `, by ${l.author}` : ""}.`, "");
  }
  return parts.join("\n") + "\n";
}
