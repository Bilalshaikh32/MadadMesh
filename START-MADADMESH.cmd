@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Please install Node.js 22.13 or newer, then run this file again.
 pause
 exit /b 1
)
echo Starting the private local evaluation server...
set "MADADMESH_LOCAL_PORT=6287"
node run-local.mjs --open
pause
