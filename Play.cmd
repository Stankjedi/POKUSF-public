@echo off
setlocal DisableDelayedExpansion
set "node=%~dp0runtime\node.exe"
if exist "%node%" goto run
for %%I in (node.exe) do set "node=%%~$PATH:I"
if defined node goto run
echo POKUSF requires runtime\node.exe in the extracted package, or Node.js 24 on PATH.
pause
exit /b 1

:run
"%node%" "%~dp0tools\serve.mjs" --open
if not errorlevel 1 exit /b 0
pause
exit /b 1
