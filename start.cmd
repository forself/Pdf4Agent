@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Double-click index.html to use Pdf4Agent offline without Node.js.
  echo Install Node.js only if you want to start the local HTTP server.
  pause
  exit /b 1
)
node scripts/serve.mjs --open
pause
