; Extra uninstall step: remove the "start with Windows" entry the app may have added
; (registry value name = LOGIN_ITEM_NAME in src/main/appShell.ts). Skipped during updates,
; which run the old uninstaller before installing the new version.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "PoEssential"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "PoEssential"
  ${endIf}
!macroend
