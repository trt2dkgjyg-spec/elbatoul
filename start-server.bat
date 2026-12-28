@echo off
title El-Batoul Website & Admin Server
cd /d "%~dp0"
echo Starting El-Batoul Local Server & Admin Dashboard...
start "" "http://localhost:3000"
node server.js
pause
