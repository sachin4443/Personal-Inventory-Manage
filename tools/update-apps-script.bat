@echo off
rem Double-click to push apps-script\ into your Apps Script project and redeploy the same URL.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update-apps-script.ps1"
pause
