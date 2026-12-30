/** The parts of electron-updater's updater that decide when a downloaded file runs. */
export interface InstallingUpdater {
  /** Installs what was downloaded when the app quits. */
  autoInstallOnAppQuit: boolean;
  /** The downloaded installer (Windows) or AppImage (Linux). */
  readonly installerPath?: string | null;
  /** Starts the installer, or replaces the AppImage. quitAndInstall and installing on quit both go through it. */
  install?: (isSilent?: boolean, isForceRunAfter?: boolean) => boolean;
  /** Installs on quit, if autoInstallOnAppQuit is on by then. */
  addQuitHandler?: () => void;
}

/**
 * Keeps the updater from running a file that doesn't carry the owner's signature
 * (updateSignature.ts), which it doesn't look at itself when it installs:
 *  - from the start of a download until its file has passed the check, nothing installs on quit: the
 *    new file could be put where an earlier, checked one was (security scan 2026-12-30);
 *  - the file is checked once more right before it runs. With "Not now" it can wait for days in a
 *    folder any program of the player's can write to, and an install for everyone runs it as
 *    administrator.
 * Returns undefined when the updater doesn't work the way this needs: then there are no updates.
 */
export function guardInstalls(
  u: InstallingUpdater,
  /** Why a file may not be installed as this update, or undefined when it may. */
  problemWith: (file: string, info: unknown) => string | undefined,
  refused: (problem: string) => void,
): { downloading: () => void; checked: (info: unknown) => void } | undefined {
  const { install, addQuitHandler } = u;
  if (typeof install !== "function" || typeof addQuitHandler !== "function") return undefined;
  let passed: { info: unknown } | undefined;
  u.autoInstallOnAppQuit = false;
  u.install = (isSilent, isForceRunAfter) => {
    const file = u.installerPath;
    const problem = !passed || !file ? "it hasn't been checked" : problemWith(file, passed.info);
    if (problem) {
      u.autoInstallOnAppQuit = false;
      refused(problem);
      return false;
    }
    return install.call(u, isSilent, isForceRunAfter);
  };
  return {
    downloading: () => {
      passed = undefined;
      u.autoInstallOnAppQuit = false;
    },
    checked: (info) => {
      passed = { info };
      u.autoInstallOnAppQuit = true;
      addQuitHandler.call(u);
    },
  };
}
