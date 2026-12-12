import { useMemo, useState } from 'react';
import { Download, Copy, Check, X, Smartphone, Terminal, Info } from 'lucide-react';
import {
  DEFAULT_LAUNCHER_CONFIG,
  getDefaultWebUrl,
  LOCAL_APP_URL,
  SHARED_APP_URL,
  generateAistarBat,
  isPureAscii,
  LauncherConfig,
  LauncherMode,
} from '../../utils/launcherGenerator';

const MODE_DESCRIPTIONS: Record<LauncherMode, string> = {
  phone_web:
    '立即看到新版界面：双击后以 420×900 安卓手机比例独立无框窗口打开新版 AI 星球前端，无需重编 APK、无需等待模拟器开机。',
  emu_web:
    '默认就是这一档（真安卓启动器）：双击后自动拉起 test34 模拟器 + adb reverse 端口转发 + 在模拟器里打开新版前端 URL。找不到 adb/emulator 时会自动退回「新版手机窗」，不会卡在黑框报错。',
  apk:
    '原版 APK 模式：拉起 test34 模拟器并安装你电脑 07-分发 目录里的 .apk。注意：该模式显示的是你本地已编译的 APK 界面，只有用新版前端重新打包 APK 后才会变化。',
};

export function DesktopLauncherModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [config, setConfig] = useState<LauncherConfig>(() => ({
    ...DEFAULT_LAUNCHER_CONFIG,
    webUrl: getDefaultWebUrl(),
  }));
  const [copied, setCopied] = useState(false);

  const scriptText = useMemo(() => generateAistarBat(config), [config]);
  const asciiOk = useMemo(() => isPureAscii(scriptText), [scriptText]);

  if (!open) return null;

  const handleDownload = () => {
    const blob = new Blob([scriptText], { type: 'application/x-bat;charset=ascii' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aistar.bat';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(scriptText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="更新 Windows 启动器 aistar.bat"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[88vh] flex flex-col rounded-2xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="h-14 px-6 flex items-center justify-between border-b border-[var(--border-hairline)] shrink-0">
          <div className="flex items-center gap-2.5">
            <Smartphone className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              Windows 启动器生成（aistar.bat v2.2）
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭窗口"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-list)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: Explanation & Config */}
          <div className="lg:col-span-5 space-y-5">
            <div className="p-3.5 rounded-xl bg-[var(--surface-chat)] border border-[var(--border-hairline)] flex gap-2.5">
              <Info className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
              <div className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                <strong className="text-[var(--text-primary)]">为什么刚才模拟器里还是旧界面？</strong>
                <br />
                <code className="font-mono-num">aistar.bat</code> 只是启动脚本，里面不包含界面代码。你电脑模拟器中已安装的{' '}
                <code className="font-mono-num">com.lan.chat</code> 是旧版 APK（木野 / 肥鱼）。如果想立即打开新版 AI 星球，请用下方前两种模式；如果想更新本地 APK，需导出本项目前端并重新打包{' '}
                <code className="font-mono-num">04-安卓</code>。
              </div>
            </div>

            <div className="space-y-3">
              <div className="text-xs font-semibold text-[var(--text-secondary)]">选择启动模式</div>

              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[var(--surface-chat)] border border-[var(--border-hairline)]">
                {(
                  [
                    { id: 'emu_web', label: '模拟器开新版' },
                    { id: 'phone_web', label: '新版手机窗' },
                    { id: 'apk', label: '本地旧 APK' },
                  ] as Array<{ id: LauncherMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setConfig((prev) => ({
                        ...prev,
                        mode: m.id,
                        webUrl:
                          m.id === 'emu_web' && prev.webUrl.includes('ais-dev-')
                            ? LOCAL_APP_URL
                            : m.id === 'phone_web'
                              ? getDefaultWebUrl()
                              : prev.webUrl,
                      }));
                    }}
                    className={`h-8 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      config.mode === m.id
                        ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                {MODE_DESCRIPTIONS[config.mode]}
              </p>

              {config.mode !== 'apk' && (
                <div className="space-y-1.5">
                  <label className="text-[11px] text-[var(--text-muted)]">新版前端入口 URL</label>
                  <input
                    type="text"
                    value={config.webUrl}
                    onChange={(e) => setConfig((prev) => ({ ...prev, webUrl: e.target.value }))}
                    className="w-full h-8 px-2.5 rounded-lg text-xs font-mono-num bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setConfig((prev) => ({ ...prev, webUrl: getDefaultWebUrl() }))}
                      className="px-2 py-0.5 rounded bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      当前预览地址
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfig((prev) => ({ ...prev, webUrl: LOCAL_APP_URL }))}
                      className="px-2 py-0.5 rounded bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      本地 127.0.0.1:3000
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfig((prev) => ({ ...prev, webUrl: SHARED_APP_URL }))}
                      className="px-2 py-0.5 rounded bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      已分享地址（需先发布）
                    </button>
                  </div>
                </div>
              )}

              {config.mode !== 'phone_web' && (
                <>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-muted)]">Android SDK 路径</label>
                      <input
                        type="text"
                        value={config.sdkPath}
                        onChange={(e) => setConfig((prev) => ({ ...prev, sdkPath: e.target.value }))}
                        className="w-full h-8 px-2.5 rounded-lg text-xs font-mono-num bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] text-[var(--text-muted)]">模拟器 AVD 名称</label>
                      <input
                        type="text"
                        value={config.avdName}
                        onChange={(e) => setConfig((prev) => ({ ...prev, avdName: e.target.value }))}
                        className="w-full h-8 px-2.5 rounded-lg text-xs font-mono-num bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
                      />
                    </div>
                  </div>

                  {config.mode === 'apk' && (
                    <div className="grid grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <label className="text-[11px] text-[var(--text-muted)]">邀请码</label>
                        <input
                          type="text"
                          value={config.inviteCode}
                          onChange={(e) =>
                            setConfig((prev) => ({ ...prev, inviteCode: e.target.value }))
                          }
                          className="w-full h-8 px-2 rounded-lg text-xs font-mono-num bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] text-[var(--text-muted)]">测试手机号</label>
                        <input
                          type="text"
                          value={config.phone}
                          onChange={(e) =>
                            setConfig((prev) => ({ ...prev, phone: e.target.value }))
                          }
                          className="w-full h-8 px-2 rounded-lg text-xs font-mono-num bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] text-[var(--text-muted)]">验证码</label>
                        <input
                          type="text"
                          value={config.verifyCode}
                          onChange={(e) =>
                            setConfig((prev) => ({ ...prev, verifyCode: e.target.value }))
                          }
                          className="w-full h-8 px-2 rounded-lg text-xs font-mono-num bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5 pt-0.5">
                    <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={config.unlockScreen}
                        onChange={(e) =>
                          setConfig((prev) => ({ ...prev, unlockScreen: e.target.checked }))
                        }
                        className="accent-[var(--accent)]"
                      />
                      打开前自动点亮并解锁模拟器锁屏
                    </label>
                    {config.mode === 'apk' && (
                      <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.grantNotifications}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              grantNotifications: e.target.checked,
                            }))
                          }
                          className="accent-[var(--accent)]"
                        />
                        自动授予 Android 13+ 通知权限（PushService）
                      </label>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Right: Live Script Preview */}
          <div className="lg:col-span-7 flex flex-col min-h-[340px]">
            <div className="flex items-center justify-between mb-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)] font-medium">
                <Terminal className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                实时预览：05-工具\aistar.bat
              </span>
              <span className={asciiOk ? 'text-[var(--ai-accent)]' : 'text-red-400'}>
                {asciiOk ? '纯 ASCII + CRLF 校验通过' : '检测到非 ASCII 字符'}
              </span>
            </div>

            <pre className="flex-1 p-4 rounded-xl bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[11px] font-mono-num text-[var(--text-secondary)] overflow-auto leading-relaxed whitespace-pre">
              {scriptText}
            </pre>

            <div className="mt-3 text-[11px] text-[var(--text-muted)] leading-relaxed">
              命令行也支持随时切换模式：<code className="font-mono-num">aistar.bat phone</code>（新版手机窗）·{' '}
              <code className="font-mono-num">aistar.bat emu</code>（模拟器开新版）·{' '}
              <code className="font-mono-num">aistar.bat apk</code>（本地 APK）。
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-3.5 border-t border-[var(--border-hairline)] bg-[var(--surface-list)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <span className="text-xs text-[var(--text-muted)]">
            日志自动写入 <code className="font-mono-num">%TEMP%\aistar.log</code>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="h-9 px-3.5 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--surface-elevated)] border border-[var(--border-hairline)] inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[var(--ai-accent)]" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? '已复制脚本' : '复制脚本'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="h-9 px-4 rounded-xl text-xs font-medium bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              下载 aistar.bat
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
