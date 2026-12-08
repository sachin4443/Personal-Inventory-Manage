@echo off
rem ================================================================
rem  Seetaram Hisab - install / update on this Windows server (IIS)
rem  Double-click this file. It asks for administrator rights,
rem  installs Node.js if needed, creates the database, starts the
rem  app, sets up the IIS site and the SSL certificate.
rem  Options:  install-server.bat -Reconfigure   (enter DB/email again)
rem            install-server.bat -SkipSsl
rem ================================================================
net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Asking for administrator rights...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -ArgumentList '%*' -Verb RunAs"
  exit /b
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0deploy\windows\install.ps1" %*
echo.
pause
