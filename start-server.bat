@echo off
title Pokemon TCG LAN Server
color 0A
echo ===================================================
echo   POKEMON TCG INDONESIA - by REZA FANSURI
echo ===================================================
echo.
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /R /C:"IPv4 Address"') do (
    echo   IP Server LAN Anda :%%a
)
echo   Port WebSocket      : 8080
echo   URL Browser Windows : http://localhost:8080
echo ===================================================
echo.
node server.js
pause