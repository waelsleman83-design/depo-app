@echo off
chcp 65001 >nul
title HADISE Depo sunucusu (port 8770)
cd /d "%~dp0"
if not exist "C:\depo-veri" mkdir "C:\depo-veri"
echo HADISE Depo sunucusu calisiyor: http://localhost:8770  (bu pencereyi kapatmayin)
"%~dp0pocketbase.exe" serve --http=127.0.0.1:8770 --dir="C:\depo-veri" --hooksDir="%~dp0pb_hooks" --migrationsDir="%~dp0pb_migrations" --publicDir="%~dp0pb_public"
pause
