@echo off
title MOTEC - Auto Update Project
echo ==============================================================================
echo                      MOTEC AUTO-UPDATE SCRIPT
echo ==============================================================================
echo.

echo [1/4] Menarik perubahan kodingan terbaru dari GitHub...
git pull origin main
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Gagal menarik perubahan dari Git. Pastikan koneksi internet aktif.
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo [2/4] Memperbarui dependensi Backend (Composer) ^& migrasi database...
pushd Backend
call composer install --no-interaction
if %ERRORLEVEL% NEQ 0 (
    popd
    echo [ERROR] Gagal menjalankan composer install di Backend.
    pause
    exit /b %ERRORLEVEL%
)
php artisan migrate --force
popd

echo.
echo [3/4] Memperbarui dependensi Frontend ^& build asset Vite...
pushd Frontend
call npm install
if %ERRORLEVEL% NEQ 0 (
    popd
    echo [ERROR] Gagal menjalankan npm install di Frontend.
    pause
    exit /b %ERRORLEVEL%
)
call npm run build
popd

echo.
echo [4/4] Memeriksa modul IOT Python...
if exist IOT\requirements.txt (
    echo Jalankan "pip install -r IOT\requirements.txt" jika ada pembaruan modul Python.
)

echo.
echo ==============================================================================
echo [SUKSES] Kodingan MOTEC (Backend, Frontend, IOT) berhasil diperbarui!
echo ==============================================================================
echo.
pause
