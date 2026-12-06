; PoEssential installer wizard additions (electron-builder NSIS hooks).
;
; Install:   Welcome -> install for me / everyone -> folder -> Options (this file) -> install
;            -> Finish ("Run PoEssential").
; Uninstall: Welcome -> "also remove my settings" (this file) -> uninstall -> Finish.
;
; The options page writes the player's choices to $INSTDIR\installer-choices.json; the app
; applies "start with Windows" on its first start (appShell.ts, applyInstallerChoices), so the
; startup entry is written by the app itself in its own format. Updates (--updated) skip all of
; this and keep what the player has.

!include nsDialogs.nsh
!include LogicLib.nsh

!ifndef BUILD_UNINSTALLER

  Var PoeChkStartup
  Var PoeChkDesktop
  Var PoeOptStartup
  Var PoeOptDesktop

  !macro customWelcomePage
    !define MUI_WELCOMEPAGE_TITLE "Welcome to PoEssential"
    !define MUI_WELCOMEPAGE_TEXT "PoEssential checks Path of Exile items against your build guide and your own character while you play.$\r$\n$\r$\nThis wizard installs PoEssential on your PC. It downloads its own copy of Path of Building the first time it starts.$\r$\n$\r$\nPoEssential isn't affiliated with or endorsed by Grinding Gear Games.$\r$\n$\r$\nClick Next to continue."
    !insertmacro MUI_PAGE_WELCOME
  !macroend

  ; Page functions live inside the hook macros: they're compiled where electron-builder inserts
  ; the hook, after its plugins (StdUtils, used by ${isUpdated}) are available.
  !macro customPageAfterChangeDir
    Page custom PoeOptionsShow PoeOptionsLeave

  Function PoeOptionsShow
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "Options" "Choose how PoEssential starts. You can change these later in PoEssential's Settings."
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}

    ${NSD_CreateCheckbox} 0 0 100% 12u "&Start PoEssential when Windows starts"
    Pop $PoeChkStartup
    ${NSD_Check} $PoeChkStartup
    ${NSD_CreateLabel} 12u 14u -12u 24u "It starts quietly in the tray, so the hotkey is ready whenever you open Path of Exile. (Settings > App)"

    ${NSD_CreateCheckbox} 0 46u 100% 12u "Create a &desktop shortcut"
    Pop $PoeChkDesktop
    ${NSD_Check} $PoeChkDesktop
    ${NSD_CreateLabel} 12u 60u -12u 12u "A Start menu shortcut is always added."

    nsDialogs::Show
  FunctionEnd

  Function PoeOptionsLeave
    ${NSD_GetState} $PoeChkStartup $PoeOptStartup
    ${NSD_GetState} $PoeChkDesktop $PoeOptDesktop
  FunctionEnd
  !macroend

  !macro customInstall
    ${ifNot} ${isUpdated}
      ; Desktop shortcut: electron-builder has just created it; remove it if not wanted.
      ${if} $PoeOptDesktop == ${BST_UNCHECKED}
        Delete "$newDesktopLink"
      ${endIf}
      ; Start with Windows: the app applies this on first start. Not chosen (silent install):
      ; no file, and the app leaves it off.
      ${if} $PoeOptStartup == ${BST_CHECKED}
        FileOpen $0 "$INSTDIR\installer-choices.json" w
        FileWrite $0 '{"startWithWindows":true}'
        FileClose $0
      ${elseif} $PoeOptStartup == ${BST_UNCHECKED}
        FileOpen $0 "$INSTDIR\installer-choices.json" w
        FileWrite $0 '{"startWithWindows":false}'
        FileClose $0
      ${endIf}
    ${endIf}
  !macroend

!else

  Var PoeChkRemoveData
  Var PoeOptRemoveData

  !macro customUnWelcomePage
    !insertmacro MUI_UNPAGE_WELCOME
    UninstPage custom un.PoeRemoveShow un.PoeRemoveLeave

  Function un.PoeRemoveShow
    ${If} ${isUpdated}
      Abort
    ${EndIf}
    !insertmacro MUI_HEADER_TEXT "Your settings" "Choose whether to keep your PoEssential settings."
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}
    ${NSD_CreateCheckbox} 0 0 100% 12u "&Also remove my settings and PoEssential's copy of Path of Building"
    Pop $PoeChkRemoveData
    ${NSD_CreateLabel} 12u 14u -12u 36u "Your guide, characters, item targets and hotkey are kept unless you tick this, so reinstalling picks up where you left off. Your own Path of Building and its builds are never touched."
    nsDialogs::Show
  FunctionEnd

  Function un.PoeRemoveLeave
    ${NSD_GetState} $PoeChkRemoveData $PoeOptRemoveData
  FunctionEnd
  !macroend

  !macro customUnInstall
    ${ifNot} ${isUpdated}
      ; The "start with Windows" entry (registry value name = LOGIN_ITEM_NAME in appShell.ts).
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "PoEssential"
      DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "PoEssential"
      ${if} $PoeOptRemoveData == ${BST_CHECKED}
        ; The current user's settings folder (%APPDATA%\PoEssential), whatever the install mode.
        ExpandEnvStrings $0 "%APPDATA%"
        ${if} $0 != ""
        ${andIf} $0 != "%APPDATA%"
          RMDir /r "$0\PoEssential"
        ${endIf}
      ${endIf}
    ${endIf}
  !macroend

!endif
