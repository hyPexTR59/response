@echo off
setlocal
title MOVA Chaos Drop Control Panel
cd /d "%~dp0"

echo ==========================================
echo      MOVA Chaos Drop Control Panel
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [HATA] Node.js bulunamadi.
  echo Lutfen Node.js kur ve tekrar dene.
  pause
  exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
  echo [HATA] npm bulunamadi.
  echo Lutfen Node.js kurulumunu kontrol et.
  pause
  exit /b 1
)

if not exist ".env" (
  if exist ".env.example" (
    copy /y ".env.example" ".env" >nul
    echo [.env] Olusturuldu. Ilk kullanimdan once dosyayi duzenlemen gerekebilir.
  ) else (
    echo [HATA] .env.example bulunamadi.
    pause
    exit /b 1
  )
)

if not exist "node_modules" (
  echo [Kurulum] Bagimliliklar yukleniyor...
  call npm install
  if errorlevel 1 (
    echo [HATA] npm install basarisiz oldu.
    pause
    exit /b 1
  )
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$portBusy = Get-NetTCPConnection -LocalPort 3010 -State Listen -ErrorAction SilentlyContinue; if ($portBusy) { $portBusy | Select-Object -First 1 -ExpandProperty OwningProcess; exit 0 } else { exit 1 }"
if %errorlevel%==0 (
  echo [UYARI] 3010 portunda calisan bir MOVA Chaos Drop instance bulundu.
  echo [YAPILACAK] Acik CMD penceresini kapat, sonra bu dosyayi tekrar calistir.
  echo [NOT] Yeni instance otomatik acilmayacak; eski pencereyi sen kapatmalisin.
  pause
  exit /b 0
)

echo [Build] Uygulama derleniyor...
call npm run build
if errorlevel 1 (
  echo [HATA] Build basarisiz oldu.
  pause
  exit /b 1
)

echo [Baslat] Sunucu bu pencerede calisacak.
echo [Bilgi] Bu pencereyi kapatirsan MOVA Chaos Drop da durur.
echo [Bilgi] Panel acilmazsa adres: http://localhost:3010
echo.

start "" powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -Command ^
  "$deadline=(Get-Date).AddSeconds(30);" ^
  "while((Get-Date) -lt $deadline){" ^
  "  try {" ^
  "    $r=Invoke-WebRequest -UseBasicParsing http://localhost:3010/api/health -TimeoutSec 2;" ^
  "    if($r.StatusCode -eq 200){ Start-Process 'http://localhost:3010'; exit 0 }" ^
  "  } catch {}" ^
  "  Start-Sleep -Milliseconds 700" ^
  "}" ^
  "exit 1"

call npm run start

echo.
echo [Tamam] MOVA Chaos Drop kapandi.
pause
