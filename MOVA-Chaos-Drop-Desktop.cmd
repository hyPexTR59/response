@echo off
setlocal
title MOVA Chaos Drop Desktop
cd /d "%~dp0"

echo ==========================================
echo           MOVA CHAOS DROP DESKTOP
echo ==========================================
echo.
echo [1/2] Uygulama derleniyor...
call npm run build
if errorlevel 1 (
  echo.
  echo [HATA] Derleme basarisiz oldu.
  pause
  exit /b 1
)

echo.
echo [2/2] Masaustu uygulama aciliyor...
call npx electron .

endlocal
