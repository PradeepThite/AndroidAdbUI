@echo off
title ADB Control Studio
cd /d "%~dp0"
echo Starting ADB Control Studio at http://127.0.0.1:4173 ...
start "" "http://127.0.0.1:4173"
node server.js
pause
