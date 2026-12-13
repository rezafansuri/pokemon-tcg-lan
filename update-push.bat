@echo off
title Update & Push Pokemon TCG LAN ke GitHub
color 0E
cd /d "%~dp0"

git config --global user.name "rezafansuri"
git config --global user.email "rezafansuri@users.noreply.github.com"

echo ========================================================
echo   UPDATE PROJECT & DATA KARTU - POKEMON TCG LAN
echo ========================================================
echo.
echo   Pilih jenis pembaruan:
echo   [1] Update Kode Saja (HTML / Server / Rule) -> Push GitHub
echo   [2] Update Data Kartu (download-cards.js) + Kode -> Push GitHub
echo.
set /p pilihan="Masukkan pilihan (1 atau 2): "

if "%pilihan%"=="2" (
    echo.
    echo [Step 1] Mengunduh pembaruan data & gambar kartu...
    call node download-cards.js
)

echo.
echo [Step 2] Memeriksa perubahan file...
git status -s

echo.
set /p pesan="Ketik catatan update (Enter untuk default): "
if "%pesan%"=="" set pesan=Update kode dan data kartu Pokemon TCG LAN

echo.
echo [Step 3] Mengunggah pembaruan ke GitHub (rezafansuri/pokemon-tcg-lan)...
git add .
git commit -m "%pesan%"
git pull origin main --rebase 2>nul
git push origin main

echo.
echo ========================================================
echo   BERHASIL! Perubahan sudah masuk ke GitHub.
echo   GitHub Actions otomatis mem-build APK versi terbaru.
echo ========================================================
pause