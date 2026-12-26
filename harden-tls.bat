@echo off
rem ================================================================
rem  369numis - modern HTTPS settings for this Windows server
rem  Turns off TLS 1.0 / 1.1 and weak ciphers (SSL Labs grade B -> A).
rem  Saves the current settings first. Needs a restart afterwards.
rem  Options:  harden-tls.bat -WhatIf            (only show the plan)
rem            harden-tls.bat -Undo <backup.reg>  (put the old settings back)
rem ================================================================
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Asking for administrator rights...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList '%*' -Verb RunAs"
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\windows\harden-tls.ps1" %*
echo.
pause
