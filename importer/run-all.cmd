@echo off
rem Runs every check for the importer and item checker. Works even when PowerShell blocks
rem .ps1 scripts, because it calls npm.cmd / npx.cmd directly. Run from anywhere: run-all.cmd
setlocal
cd /d "%~dp0"

echo.
echo === 1/9 Install dependencies ===
call npm.cmd install --no-fund --no-audit || goto :fail

echo.
echo === 2/9 Typecheck ===
call npx.cmd tsc -p tsconfig.json --noEmit || goto :fail
echo Typecheck OK

echo.
echo === 3/9 Tests ===
call npx.cmd vitest run || goto :fail

echo.
echo === 4/9 Build to dist ===
call npm.cmd run build || goto :fail

echo.
echo === 5/9 Import: demo build with four loadouts ===
call node dist\cli.js examples\demo-loadouts.code.txt || goto :fail

echo.
echo === 6/9 Import: live download from pobb.in ===
call node dist\cli.js https://pobb.in/eQVFNoqVZrza

echo.
echo === 7/9 Check: a ring (Ctrl+Alt+C copy) against the demo guide ===
call node dist\check-cli.js examples\demo-loadouts.code.txt --item examples\items\ring-ctrl-alt-c.txt || goto :fail

echo.
echo === 8/9 Check: Goldrim against the demo guide's leveling loadout ===
call node dist\check-cli.js examples\demo-loadouts.code.txt --item examples\items\goldrim-ctrl-c.txt --loadout tag:1 || goto :fail

echo.
echo === 9/9 Check: a ring against a live pobb.in leveling guide, sets picked for level 60 ===
call node dist\check-cli.js https://pobb.in/rZyQXZvFVUJm --item examples\items\ring-ctrl-alt-c.txt --level 60

echo.
echo All steps finished.
exit /b 0

:fail
echo.
echo A step failed (exit code %errorlevel%). See the output above.
exit /b 1
