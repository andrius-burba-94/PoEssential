@echo off
rem Builds what's needed and starts the overlay. It then runs in the system tray (bottom right,
rem near the clock; check the ^ arrow if you don't see it). Double-click or run: start-overlay.cmd
setlocal
cd /d "%~dp0"

if not exist "..\importer\node_modules" (
  echo Installing importer dependencies...
  pushd ..\importer && call npm.cmd install --no-fund --no-audit && popd
)
echo Building the importer...
pushd ..\importer && call npm.cmd run build --silent && popd || goto :fail

if not exist "node_modules\electron\dist\electron.exe" (
  echo Installing overlay dependencies...
  call npm.cmd install --no-fund --no-audit || goto :fail
  call node node_modules\electron\install.js || goto :fail
)
echo Building the overlay...
call npx.cmd tsc -p tsconfig.json || goto :fail

echo Starting PoE Build Checker. Look for the gold diamond icon in the system tray.
start "" "node_modules\electron\dist\electron.exe" .
exit /b 0

:fail
echo.
echo Something failed (exit code %errorlevel%). See the output above.
exit /b 1
