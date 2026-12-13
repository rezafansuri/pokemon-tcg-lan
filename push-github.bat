@echo off
title Push Pokemon TCG LAN ke GitHub (rezafansuri)
color 0B
cd /d "%~dp0"

echo ========================================================
echo   AUTO PUSH KE GITHUB: rezafansuri/pokemon-tcg-lan
echo ========================================================
echo.

:: 1. Pastikan identitas Git sudah terisi agar commit tidak gagal
git config --global user.name "rezafansuri"
git config --global user.email "rezafansuri@users.noreply.github.com"

:: 2. Pastikan .gitignore ada agar node_modules tidak ikut ter-push
if not exist .gitignore (
    echo Membuat file .gitignore...
    (
        echo node_modules/
        echo android/
        echo .DS_Store
    ) > .gitignore
)

:: 3. Inisialisasi Git jika belum ada
if not exist .git (
    echo Inisialisasi Git lokal...
    git init
    git branch -M main
    git remote add origin https://github.com/rezafansuri/pokemon-tcg-lan.git
) else (
    git remote set-url origin https://github.com/rezafansuri/pokemon-tcg-lan.git
)

:: 4. Sinkronkan README.md yang sudah ada di repo GitHub
echo Menyinkronkan branch main dengan GitHub...
git fetch origin main
git reset --soft origin/main 2>nul

:: 5. Tambahkan semua file & push
echo Mengemas file proyek (www, cards.json, workflow, dll)...
git add .
git commit -m "Update Pokemon TCG LAN, Playmat UI & Local Card Assets"
echo.
echo Mengunggah ke https://github.com/rezafansuri/pokemon-tcg-lan.git ...
git push -u origin main

echo.
echo ========================================================
echo   SELESAI! Cek tab Actions di GitHub untuk unduh APK.
echo ========================================================
pause