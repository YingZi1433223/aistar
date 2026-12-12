export type LauncherMode = 'phone_web' | 'emu_web' | 'apk';

export interface LauncherConfig {
  mode: LauncherMode;
  webUrl: string;
  localPort: string;
  sdkPath: string;
  avdName: string;
  packageName: string;
  inviteCode: string;
  phone: string;
  verifyCode: string;
  grantNotifications: boolean;
  unlockScreen: boolean;
  allowDowngrade: boolean;
}

export const DEV_APP_URL =
  'https://ais-dev-3qgrf4ftiqtyjysymxe4ix-617545070142.asia-northeast1.run.app';
export const SHARED_APP_URL =
  'https://ais-pre-3qgrf4ftiqtyjysymxe4ix-617545070142.asia-northeast1.run.app';
export const LOCAL_APP_URL = 'http://127.0.0.1:3000';

export function getDefaultWebUrl(): string {
  if (typeof window !== 'undefined' && /^https?:\/\//i.test(window.location.origin)) {
    return window.location.origin;
  }
  return DEV_APP_URL;
}

export const DEFAULT_LAUNCHER_CONFIG: LauncherConfig = {
  mode: 'emu_web',
  webUrl: getDefaultWebUrl(),
  localPort: '3000',
  sdkPath: 'C:\\Users\\LBH\\tools\\android\\sdk',
  avdName: 'test34',
  packageName: 'com.lan.chat',
  inviteCode: 'lan-2026',
  phone: '13800000001',
  verifyCode: '123456',
  grantNotifications: true,
  unlockScreen: true,
  allowDowngrade: true,
};

/**
 * Generates a strictly Pure-ASCII Windows batch script (CRLF) honoring all 3
 * CP936/GBK hard rules from AIStar's build guide:
 *  1) 100% Pure ASCII (wildcards for Chinese folders, zero UTF-8 Chinese literals)
 *  2) No caret escaping inside quoted set "URL=..."
 *  3) All URL log lines use >>"%LOG%" echo ... "%URL%"
 */
export function generateAistarBat(cfg: LauncherConfig): string {
  const safeAscii = (s: string, fallback: string) => {
    const cleaned = s.replace(/[^\x20-\x7E]/g, '').trim();
    return cleaned || fallback;
  };

  const webUrl = safeAscii(cfg.webUrl, DEFAULT_LAUNCHER_CONFIG.webUrl);
  const localPort = safeAscii(cfg.localPort, '3000').replace(/[^0-9]/g, '') || '3000';
  const sdkPath = safeAscii(cfg.sdkPath, DEFAULT_LAUNCHER_CONFIG.sdkPath);
  const avdName = safeAscii(cfg.avdName, 'test34');
  const pkg = safeAscii(cfg.packageName, 'com.lan.chat');
  const invite = safeAscii(cfg.inviteCode, 'lan-2026');
  const phone = safeAscii(cfg.phone, '13800000001');
  const code = safeAscii(cfg.verifyCode, '123456');
  const installFlags = cfg.allowDowngrade ? '-r -d' : '-r';

  const lines: string[] = [
    '@echo off',
    'setlocal EnableExtensions',
    'rem ---------------------------------------------------------------------------',
    'rem  AIStar Launcher v2.2 (Pure ASCII + CRLF for Windows CP936/GBK)',
    'rem  Modes:',
    'rem    phone_web : Open NEW UI in an Android-phone-sized standalone window',
    'rem    emu_web   : Start Android Emulator + adb reverse + open NEW UI inside it',
    'rem    apk       : Start Android Emulator + install local 07-* APK + open app',
    'rem  CLI override: aistar.bat phone | aistar.bat emu | aistar.bat apk',
    'rem  Audit log: %TEMP%\\aistar.log',
    'rem ---------------------------------------------------------------------------',
    'set "LOG=%TEMP%\\aistar.log"',
    'echo ==== %DATE% %TIME% ====>"%LOG%"',
    '>>"%LOG%" echo dp0=%~dp0',
    '',
    'rem  --- Configuration (ASCII only; never use ^ inside quoted URL set) ---',
    `set "DEFAULT_MODE=${cfg.mode}"`,
    `set "WEB_URL=${webUrl}"`,
    `set "LOCAL_PORT=${localPort}"`,
    `set "SDK=${sdkPath}"`,
    `set "AVD=${avdName}"`,
    `set "PKG=${pkg}"`,
    `set "URL=aistar://open?invite=${invite}&phone=${phone}&code=${code}"`,
    '',
    'rem  CLI override: aistar.bat phone | aistar.bat emu | aistar.bat apk',
    'if /I "%~1"=="phone" goto launch_phone_web',
    'if /I "%~1"=="web" goto launch_phone_web',
    'if /I "%~1"=="emu" goto launch_emu_web',
    'if /I "%~1"=="apk" goto launch_apk',
    'if /I "%DEFAULT_MODE%"=="phone_web" goto launch_phone_web',
    'if /I "%DEFAULT_MODE%"=="emu_web" goto launch_emu_web',
    'goto launch_apk',
    '',
    ':launch_phone_web',
    'echo [AIStar] Opening NEW AIStar UI in Android-phone window (420x900) ...',
    '>>"%LOG%" echo [phone_web] open "%WEB_URL%"',
    'set "BROWSER="',
    'if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined BROWSER if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" set "BROWSER=%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe"',
    'if not defined BROWSER if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"',
    'if not defined BROWSER if exist "%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe" set "BROWSER=%LOCALAPPDATA%\\Google\\Chrome\\Application\\chrome.exe"',
    'if defined BROWSER (',
    '  >>"%LOG%" echo [phone_web] browser="%BROWSER%"',
    '  start "" "%BROWSER%" --app="%WEB_URL%" --window-size=420,900',
    ') else (',
    '  >>"%LOG%" echo [phone_web] fallback to system browser',
    '  start "" "%WEB_URL%"',
    ')',
    '>>"%LOG%" echo [phone_web] done',
    'exit /b 0',
    '',
    ':resolve_sdk',
    'if not exist "%SDK%\\platform-tools\\adb.exe" if defined ANDROID_HOME set "SDK=%ANDROID_HOME%"',
    'if not exist "%SDK%\\platform-tools\\adb.exe" if defined ANDROID_SDK_ROOT set "SDK=%ANDROID_SDK_ROOT%"',
    'if not exist "%SDK%\\platform-tools\\adb.exe" if exist "%LOCALAPPDATA%\\Android\\Sdk\\platform-tools\\adb.exe" set "SDK=%LOCALAPPDATA%\\Android\\Sdk"',
    'set "ADB=%SDK%\\platform-tools\\adb.exe"',
    'set "EMU=%SDK%\\emulator\\emulator.exe"',
    'exit /b 0',
    '',
    ':ensure_emulator',
    'set "ONLINE="',
    'for /f "skip=1 tokens=1,2" %%a in (\'"%ADB%" devices\') do (',
    '  if "%%b"=="device" if not defined ONLINE set "ONLINE=%%a"',
    ')',
    'if defined ONLINE (',
    '  echo [1/3] Device already online: %ONLINE%',
    '  >>"%LOG%" echo [emu] online=%ONLINE%',
    '  exit /b 0',
    ')',
    'if not exist "%EMU%" exit /b 2',
    'echo [1/3] Starting Android emulator %AVD% ...',
    '>>"%LOG%" echo [emu] starting %AVD%',
    'start "" "%EMU%" -avd "%AVD%" -gpu swiftshader_indirect -no-snapshot -no-boot-anim',
    '"%ADB%" wait-for-device',
    'echo [2/3] Waiting for Android boot completion ...',
    'set /a TRIES=0',
    ':wait_boot_loop',
    'set "BOOT="',
    'for /f "delims=" %%b in (\'"%ADB%" shell getprop sys.boot_completed 2^>nul\') do set "BOOT=%%b"',
    'if "%BOOT%"=="1" goto wait_boot_done',
    'set /a TRIES+=1',
    'if %TRIES% GEQ 45 goto wait_boot_done',
    'ping -n 3 127.0.0.1 >nul',
    'goto wait_boot_loop',
    ':wait_boot_done',
    '>>"%LOG%" echo [emu] boot_completed=%BOOT% after %TRIES% polls',
    'ping -n 3 127.0.0.1 >nul',
    'exit /b 0',
    '',
    ':launch_emu_web',
    'echo ====================================================',
    'echo   AIStar Android Emulator - Open NEW Web UI',
    'echo ====================================================',
    'rem  Emulator Chrome does not trust the self-signed cert: force http for the in-emulator URL',
    'set "EMU_URL=%WEB_URL%"',
    'if /I "%EMU_URL:~0,8%"=="https://" set "EMU_URL=http://%EMU_URL:~8%"',
    'if /I "%EMU_URL:~-4%"==":80/" set "EMU_URL=%EMU_URL:~0,-4%"',
    'call :resolve_sdk',
    'if not exist "%ADB%" goto noadb',
    '>>"%LOG%" echo [emu_web] SDK=%SDK%',
    'call :ensure_emulator',
    'if errorlevel 2 goto noemu',
    'rem  Map PC localhost port into emulator so 127.0.0.1:%LOCAL_PORT% works inside Android',
    '"%ADB%" reverse tcp:%LOCAL_PORT% tcp:%LOCAL_PORT% >>"%LOG%" 2>&1',
    ...(cfg.unlockScreen
      ? [
          '"%ADB%" shell wm dismiss-keyguard >>"%LOG%" 2>&1',
          '"%ADB%" shell input keyevent 82 >>"%LOG%" 2>&1',
        ]
      : []),
    'echo [3/3] Opening NEW AIStar UI inside Android Emulator ...',
    '>>"%LOG%" echo [emu_web] open "%EMU_URL%"',
    'rem  Skip Chrome first-run so the URL really opens',
    '"%ADB%" shell "echo \'_ --disable-fre --no-default-browser-check --no-first-run\' > /data/local/tmp/chrome-command-line" >>"%LOG%" 2>&1',
    '"%ADB%" shell am set-debug-app --persistent com.android.chrome >>"%LOG%" 2>&1',
    '"%ADB%" shell am force-stop com.android.chrome >>"%LOG%" 2>&1',
    '"%ADB%" shell am start -a android.intent.action.VIEW -d "%EMU_URL%" >>"%LOG%" 2>&1',
    'echo Done.',
    '>>"%LOG%" echo ---- end ----',
    'ping -n 3 127.0.0.1 >nul',
    'exit /b 0',
    '',
    ':launch_apk',
    'echo ====================================================',
    'echo   AIStar Android APK Launcher (Local 07-* APK)',
    'echo ====================================================',
    'call :resolve_sdk',
    'if not exist "%ADB%" goto noadb',
    '>>"%LOG%" echo [apk] SDK=%SDK%',
    '',
    'rem  Resolve newest APK: ..\\07-* -> ..\\04-*\\out -> same folder',
    'set "APKDIR="',
    'set "APKNAME="',
    'set "APK="',
    'for /d %%d in ("%~dp0..\\07-*") do if not defined APKDIR set "APKDIR=%%~fd"',
    'if defined APKDIR for /f "delims=" %%n in (\'dir /b /o-d "%APKDIR%\\*.apk" 2^>nul\') do if not defined APKNAME set "APKNAME=%%n"',
    'if not defined APKNAME (',
    '  set "APKDIR="',
    '  for /d %%d in ("%~dp0..\\04-*") do if exist "%%~fd\\out" if not defined APKDIR set "APKDIR=%%~fd\\out"',
    '  if defined APKDIR for /f "delims=" %%n in (\'dir /b /o-d "%APKDIR%\\*.apk" 2^>nul\') do if not defined APKNAME set "APKNAME=%%n"',
    ')',
    'if not defined APKNAME (',
    '  for /f "delims=" %%n in (\'dir /b /o-d "%~dp0*.apk" 2^>nul\') do if not defined APKNAME (',
    '    set "APKDIR=%~dp0"',
    '    set "APKNAME=%%n"',
    '  )',
    ')',
    'if defined APKNAME set "APK=%APKDIR%\\%APKNAME%"',
    '>>"%LOG%" echo APKDIR=%APKDIR%',
    '>>"%LOG%" echo APK=%APK%',
    '',
    'call :ensure_emulator',
    'if errorlevel 2 goto noemu',
    '',
    'if not defined APK goto skip_install',
    'echo [3/4] Installing latest local APK: %APKNAME%',
    '>>"%LOG%" echo [apk] install "%APK%"',
    `"%ADB%" install ${installFlags} "%APK%" >>"%LOG%" 2>&1`,
    'if errorlevel 1 goto install_fail',
    'goto after_install',
    '',
    ':skip_install',
    'echo [3/4] No APK in ..\\07-* -- launching already-installed app.',
    '>>"%LOG%" echo [apk] skipped install: no apk found',
    '',
    ':after_install',
    ...(cfg.grantNotifications
      ? [
          '"%ADB%" shell pm grant %PKG% android.permission.POST_NOTIFICATIONS >>"%LOG%" 2>&1',
        ]
      : []),
    ...(cfg.unlockScreen
      ? [
          '"%ADB%" shell wm dismiss-keyguard >>"%LOG%" 2>&1',
          '"%ADB%" shell input keyevent 82 >>"%LOG%" 2>&1',
        ]
      : []),
    'echo [4/4] Opening %PKG%/.MainActivity ...',
    '>>"%LOG%" echo [apk] open "%URL%"',
    '"%ADB%" shell "am start -n %PKG%/.MainActivity -d \'%URL%\'" >>"%LOG%" 2>&1',
    'if errorlevel 1 goto start_fail',
    'echo Done.',
    '>>"%LOG%" echo ---- end ----',
    'ping -n 3 127.0.0.1 >nul',
    'exit /b 0',
    '',
    ':noadb',
    'echo [x] adb.exe not found. Check SDK path: %SDK%',
    '>>"%LOG%" echo [x] adb not found at %SDK% - fallback to phone window',
    'goto launch_phone_web',
    '',
    ':noemu',
    'echo [x] emulator.exe not found at %EMU%',
    '>>"%LOG%" echo [x] emulator not found at %EMU% - fallback to phone window',
    'goto launch_phone_web',
    '',
    ':install_fail',
    'echo [x] adb install failed. Check %LOG%',
    '>>"%LOG%" echo [x] adb install failed',
    'pause',
    'exit /b 1',
    '',
    ':start_fail',
    'echo [x] Failed to launch %PKG%/.MainActivity.',
    '>>"%LOG%" echo [x] am-start failed',
    'pause',
    'exit /b 1',
    '',
  ];

  return lines.join('\r\n');
}

export function isPureAscii(text: string): boolean {
  return /^[\x00-\x7F]*$/.test(text);
}
