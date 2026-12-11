@echo off
setlocal
rem ---------------------------------------------------------------------------
rem  Pure ASCII on purpose: cmd.exe reads this file with the console codepage
rem  (936 here), so a UTF-8 Chinese path literal becomes mojibake and adb cannot
rem  find the apk. Every Chinese folder is therefore reached through a wildcard.
rem  Steps are logged to %TEMP%\aistar.log so a double-click can be audited.
rem ---------------------------------------------------------------------------
set "LOG=%TEMP%\aistar.log"
echo ==== %DATE% %TIME% ====>"%LOG%"
echo dp0=%~dp0>>"%LOG%"
set "SDK=C:\Users\LBH\tools\android\sdk"
set "ADB=%SDK%\platform-tools\adb.exe"
set "EMU=%SDK%\emulator\emulator.exe"

rem  1) resolve the 07-* folder (name is Chinese, so match it, never spell it)
set "APKDIR="
for /d %%d in ("%~dp0..\07-*") do if not defined APKDIR set "APKDIR=%%~fd"
if not defined APKDIR goto noapk
rem  2) newest apk inside it
set "APKNAME="
for /f "delims=" %%n in ('dir /b /o-d "%APKDIR%\*.apk" 2^>nul') do if not defined APKNAME set "APKNAME=%%n"
if not defined APKNAME goto noapk
set "APK=%APKDIR%\%APKNAME%"
echo APKDIR=%APKDIR%>>"%LOG%"
echo APK=%APK%>>"%LOG%"

rem  Deep link: no caret escaping inside a quoted set, or ^ ends up in the value.
set "URL=aistar://open?invite=lan-2026&phone=13800000001&code=123456"

"%ADB%" devices | findstr /C:"emulator-5554" >nul 2>&1
if not errorlevel 1 goto ready
echo [1/3] Starting emulator, about 40 seconds ...
echo [1/3] starting emulator>>"%LOG%"
start "" "%EMU%" -avd test34 -gpu swiftshader_indirect -no-snapshot
"%ADB%" wait-for-device
ping -n 31 127.0.0.1 >nul

:ready
echo [2/3] Installing AIStar ...
echo [2/3] install %APK%>>"%LOG%"
"%ADB%" install -r "%APK%" >>"%LOG%" 2>&1
echo [3/3] Opening ...
>>"%LOG%" echo [3/3] open "%URL%"
"%ADB%" shell "am start -n com.lan.chat/.MainActivity -d '%URL%'" >>"%LOG%" 2>&1
>>"%LOG%" echo [3/3] am-start exit=%errorlevel%
echo Done.
>>"%LOG%" echo done
>>"%LOG%" echo ---- end ----
ping -n 4 127.0.0.1 >nul
exit /b 0

:noapk
echo [x] No apk found next to this script (..\07-*\*.apk)
echo [x] no apk found>>"%LOG%"
pause
exit /b 1
