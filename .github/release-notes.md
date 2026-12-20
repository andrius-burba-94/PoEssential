## Which file do I download?

You need **one** file, for your computer:

| Your computer | Download | Then |
|---|---|---|
| 🪟 **Windows 10 or 11** | [**PoEssential-Setup.exe**](https://github.com/@REPO@/releases/download/@TAG@/PoEssential-Setup.exe) | Run it. Windows may say "Windows protected your PC" because the installer isn't code-signed yet: click **More info**, then **Run anyway**. |
| 🐧 **Linux** (64-bit) | [**PoEssential-x86_64.AppImage**](https://github.com/@REPO@/releases/download/@TAG@/PoEssential-x86_64.AppImage) | First install [Path of Building from Flathub](https://flathub.org/apps/community.pathofbuilding.PathOfBuilding). Then allow the AppImage to run (right-click › **Properties** › *Is executable* or *Executable as Program*) and open it. Ubuntu and Debian also need `libfuse2` (Ubuntu 24.04+: `libfuse2t64`). |

**Already have PoEssential?** It offers this update itself, and installing over an older version keeps your settings.

<details>
<summary>What are the other files?</summary>

They're for installed copies updating themselves, not for downloading by hand:

- `latest.yml`, `latest-linux.yml`: what installed copies read to find the new version, signed by the owner.
- `PoEssential-Setup-@VERSION@.exe`, `PoEssential-@VERSION@-x86_64.AppImage`: the same files as above, with the version in their name, which the updates download.
- `PoEssential-Setup-@VERSION@.exe.blockmap`: lets Windows download only the parts of the installer that changed.

</details>

More about installing and what PoEssential needs: [README](https://github.com/@REPO@#readme).
