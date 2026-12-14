@echo off
setlocal
cd /d "%~dp0"
set "TEAM_LOCAL_ENABLED=1"
set "TEAM_DEMO=1"
call "%~dp0START NEXT APP.cmd"
