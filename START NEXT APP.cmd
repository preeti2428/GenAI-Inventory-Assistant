@echo off
setlocal
cd /d "%~dp0"
where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22.13 or newer, then run this launcher again.
  pause
  exit /b 1
)
node -e "const [major,minor]=process.versions.node.split(String.fromCharCode(46)).map(Number); process.exit((major===22 ? minor>=13 : major>=23) ? 0 : 1)"
if errorlevel 1 (
  echo Install Node.js 22.13 or newer for the SQLite team workspace.
  pause
  exit /b 1
)
if not exist "node_modules\next\dist\bin\next" (
  call npm.cmd ci --cache .npm-cache
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo Open the Local address printed by Next.js. Keep this window open.
call npm.cmd run dev
if errorlevel 1 pause
