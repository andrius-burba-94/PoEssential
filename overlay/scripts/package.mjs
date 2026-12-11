// Builds the Windows installer: npm run package  (in overlay/)
//
//   1. compiles the importer and the overlay (TypeScript),
//   2. bundles the main process and the PoB host process with esbuild (koffi and
//      electron-updater stay real node_modules; koffi has a native part),
//   3. writes build/app-config.json from environment variables,
//   4. runs electron-builder: NSIS installer in release/ (emptied first).
//
// Environment (all optional):
//   POESSENTIAL_RELEASES_REPO    public "owner/repo" for installers: enables app updates and the
//                                signed online list of approved PoB versions
//   POESSENTIAL_ENGINE_LIST_URL  overrides where that list is downloaded from
//   (Uploading to the releases repo is the release workflow's job: electron-builder's own
//   upload creates the GitHub release from two files at once and races itself.)
//   --dir                        unpacked app only (release/win-unpacked), no installer
import { execSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build as esbuild } from "esbuild";
import { build as electronBuild, Platform } from "electron-builder";

const overlay = join(dirname(fileURLToPath(import.meta.url)), "..");
const importer = join(overlay, "..", "importer");
const run = (cmd, cwd) => execSync(cmd, { cwd, stdio: "inherit", shell: true });
const dirOnly = process.argv.includes("--dir");

// Each build starts from an empty release/ (older installers would otherwise pile up there).
rmSync(join(overlay, "release"), { recursive: true, force: true });

console.log("» Compiling");
run("npm run build --silent", importer);
run("npx tsc -p tsconfig.json", overlay);

console.log("» Bundling");
rmSync(join(overlay, "bundle"), { recursive: true, force: true });
await esbuild({
  entryPoints: { main: join(overlay, "dist/main/main.js"), hostProcess: join(overlay, "dist/main/pob/hostProcess.js") },
  outdir: join(overlay, "bundle"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // Loaded at runtime with createRequire (koffi has a native part; electron-updater is optional).
  external: ["electron", "koffi", "electron-updater"],
  legalComments: "linked",
  logLevel: "warning",
});

console.log("» App config");
mkdirSync(join(overlay, "build"), { recursive: true });
const releasesRepo = process.env.POESSENTIAL_RELEASES_REPO?.trim();
const engineListUrl = process.env.POESSENTIAL_ENGINE_LIST_URL?.trim();
if (releasesRepo && !/^[\w.-]+\/[\w.-]+$/.test(releasesRepo)) throw new Error("POESSENTIAL_RELEASES_REPO must look like owner/repo");
writeFileSync(join(overlay, "build/app-config.json"), JSON.stringify({ ...(releasesRepo ? { releasesRepo } : {}), ...(engineListUrl ? { engineListUrl } : {}) }, null, 2));
if (!existsSync(join(overlay, "build/icon.png"))) run("node scripts/make-icon.mjs", overlay);
if (!existsSync(join(overlay, "build/installerSidebar.bmp"))) run("node scripts/make-installer-art.mjs", overlay);

console.log(`» electron-builder${releasesRepo ? ` (updates from ${releasesRepo})` : " (no update feed)"}`);
const [owner, repo] = releasesRepo ? releasesRepo.split("/") : [];
await electronBuild({
  targets: Platform.WINDOWS.createTarget(dirOnly ? "dir" : "nsis", 1 /* x64 */),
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
      { from: "pob", to: "pob", filter: ["bridge.lua", "_SimpleGraphic.def.lua"] },
      { from: "pob/engines.json", to: "engines.json" },
      { from: "pob/engines-poe2.json", to: "engines-poe2.json" },
      { from: "resources/filters", to: "filters" },
      { from: "resources/filters-poe2", to: "filters-poe2" },
      { from: "../importer/data/generated", to: "data", filter: ["*.json"] },
      { from: "../importer/data/generated-poe2", to: "data-poe2", filter: ["*.json"] },
      { from: "build/app-config.json", to: "app-config.json" },
      { from: "../importer/NOTICE.md", to: "NOTICE-data.md" },
    ],
    asar: true,
    asarUnpack: ["**/*.node"],
    win: {
      icon: "build/icon.png",
      requestedExecutionLevel: "asInvoker",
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
