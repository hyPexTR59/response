@echo off
setlocal EnableExtensions
title MOVA Chaos Drop V4 - Setup Builder
cd /d "%~dp0"

echo ============================================================
echo   MOVA Chaos Drop V4 - Setup Builder
echo ============================================================
echo.

set "ELECTRON_RUN_AS_NODE="
set "ELECTRON_ENABLE_LOGGING="
set "ELECTRON_ENABLE_STACK_DUMPING="

where node >nul 2>nul
if errorlevel 1 (
  echo [HATA] Node.js bulunamadi.
  echo Node.js kurulu degilse setup uretilemez.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [HATA] npm bulunamadi.
  echo Node.js/npm PATH icinde gorunmuyor.
  pause
  exit /b 1
)

if not exist "Logo.png" (
  echo [HATA] Logo.png bulunamadi.
  pause
  exit /b 1
)

echo [1/7] Eski MOVA/Electron surecleri kapatiliyor...
powershell -NoProfile -ExecutionPolicy Bypass -Command "Get-Process | Where-Object { ($_.ProcessName -like '*MOVA*' -or $_.ProcessName -like '*Chaos*' -or $_.ProcessName -eq 'electron') -and ($_.Path -like '*MOVA Chaos Drop V4*' -or $_.Path -like '*GPT Codex\\v4*') } | Stop-Process -Force -ErrorAction SilentlyContinue"

echo.
echo [2/7] Bagimliliklar kontrol ediliyor...
if exist "node_modules" (
  call npm install
) else (
  call npm install
)
if errorlevel 1 goto fail

echo.
echo [3/7] Logo icon dosyasi kontrol ediliyor...
if not exist "icon.ico" (
  if exist "build\icon.ico" (
    copy /Y "build\icon.ico" "icon.ico" >nul
  ) else (
    echo [BILGI] icon.ico yok, Logo.png kullanilarak yeniden uretilecek.
    if not exist "build" mkdir "build"
    powershell -NoProfile -ExecutionPolicy Bypass -Command "$script = 'import fs from \"node:fs\";' + [Environment]::NewLine + 'import pngToIco from \"png-to-ico\";' + [Environment]::NewLine + 'const buffer = await pngToIco(\"Logo.png\");' + [Environment]::NewLine + 'fs.writeFileSync(\"icon.ico\", buffer);'; Set-Content -LiteralPath 'build\\make-icon.mjs' -Value $script -Encoding UTF8; node 'build\\make-icon.mjs'; Remove-Item -LiteralPath 'build\\make-icon.mjs' -Force -ErrorAction SilentlyContinue"
  )
)
if not exist "icon.ico" (
  echo [HATA] icon.ico uretilemedi.
  pause
  exit /b 1
)

echo.
echo [4/7] Package lock senkronize ediliyor ve TypeScript kontrolu...
call npm install --package-lock-only
if errorlevel 1 goto fail

call npm run check
if errorlevel 1 goto fail

echo.
echo [5/7] Uygulama derleniyor...
call npm run build
if errorlevel 1 goto fail

echo.
echo [6/7] Setup paketi uretiliyor...
call npx electron-builder --win nsis
if errorlevel 1 goto fail

echo.
echo [7/7] Setup dosyasi bulundu:
powershell -NoProfile -ExecutionPolicy Bypass -Command "$pkg = Get-Content -Raw -LiteralPath 'package.json' | ConvertFrom-Json; $path = Join-Path (Get-Location) ('release-v4-setup\\MOVA-Chaos-Drop-V4-Setup-' + $pkg.version + '.exe'); if (Test-Path -LiteralPath $path) { Write-Host $path; & explorer.exe ('/select,\"' + $path + '\"') } else { Write-Host '[UYARI] Setup dosyasi beklenen yolda bulunamadi. release-v4-setup klasorunu kontrol et.'; & explorer.exe 'release-v4-setup' }"

echo.
echo ============================================================
echo   Tamamlandi.
echo ============================================================
pause
exit /b 0

:fail
echo.
echo ============================================================
echo   [HATA] Setup uretimi durdu. Ustteki hata satirini bana at.
echo ============================================================
pause
exit /b 1
