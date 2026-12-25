@echo off
setlocal
cd /d "%~dp0"
title VDL Local
if not exist "bin\node.exe" goto incomplete
if not exist "server.mjs" goto incomplete
"bin\node.exe" --use-system-ca --use-env-proxy "server.mjs"
if errorlevel 1 pause
exit /b
:incomplete
echo Please extract the entire VDL folder before starting.
pause
