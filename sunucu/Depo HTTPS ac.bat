@echo off
chcp 65001 >nul
title Depo HTTPS (Tailscale)
rem Bir kez calistirin: depo sunucusunu (port 8770) sadece Tailscale agindaki cihazlara HTTPS ile acar.
rem Ayar kalicidir; bilgisayar yeniden baslasa da devam eder.
tailscale serve --bg 8770
if errorlevel 1 (echo. & echo Olmadi: Tailscale kurulu ve giris yapilmis mi? Yonetim panelinde HTTPS acik mi? & pause & exit /b)
echo.
tailscale serve status
echo.
echo Telefonlarda yukaridaki https://... adresini acin.
pause
