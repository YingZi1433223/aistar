import { useState, useRef, useEffect } from 'react';
import {
  MessageSquare,
  Users,
  Brain,
  ShieldCheck,
  Layers,
  Palette,
  RotateCcw,
  Search,
  Keyboard,
  PanelLeftClose,
  PanelLeftOpen,
  Monitor,
} from 'lucide-react';
import { THEME_PRESETS } from '../../data/seed';
import { useAistarStore } from '../../store/useAistarStore';
import { WalletModal } from '../account/WalletModal';
import { NavSection } from '../../types/aistar';
import { Avatar } from '../common/Avatar';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  shortLabel: string;
  shortcut: string;
  icon: typeof MessageSquare;
}> = [
  { id: 'chat', label: '消息工作区', shortLabel: '消息', shortcut: 'Alt+1', icon: MessageSquare },
  { id: 'contacts', label: '名片与动态', shortLabel: '名片', shortcut: 'Alt+2', icon: Users },
  { id: 'memory', label: '记忆与迁移', shortLabel: '记忆', shortcut: 'Alt+3', icon: Brain },
  { id: 'compliance', label: '配额与合规', shortLabel: '合规', shortcut: 'Alt+4', icon: ShieldCheck },
  { id: 'architecture', label: '架构与评估', shortLabel: '架构', shortcut: 'Alt+5', icon: Layers },
];

export function NavRail({
  onSelectNav,
  onOpenCommand,
  onOpenShortcuts,
  onOpenLauncher,
}: {
  onSelectNav?: (nav: NavSection) => void;
  onOpenCommand?: () => void;
  onOpenShortcuts?: () => void;
  onOpenLauncher?: () => void;
}) {
  const { state, dispatch, logout } = useAistarStore();
  const [themeOpen, setThemeOpen] = useState(false);
  const [walletOpen, setWalletOpen] = useState(false);
  const [expanded, setExpanded] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1360 : false
  );
  const popoverRef = useRef<HTMLDivElement>(null);

  const currentUser = state.humans.find((h) => h.isCurrentUser);
  const myCompanion = state.companions.find((c) => c.isMine);
  const pendingCount = state.pendingInvites.filter((i) => i.status === 'pending').length;

  useEffect(() => {
    if (!themeOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setThemeOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [themeOpen]);

  const handleNav = (id: NavSection) => {
    dispatch({ type: 'SET_NAV', nav: id });
    onSelectNav?.(id);
  };

  return (
    <>
      {/* Desktop Navigation Rail (Expandable 68px <-> 204px) */}
      <aside
        aria-label="主导航"
        className={`hidden md:flex flex-col justify-between shrink-0 py-3.5 border-r border-[var(--border-hairline)] bg-[var(--surface-rail)] theme-transition z-20 transition-[width] duration-200 ${
          expanded ? 'w-[204px] px-3' : 'w-[68px] items-center px-2'
        }`}
      >
        <div className={`flex flex-col gap-4 w-full ${expanded ? '' : 'items-center'}`}>
          {/* Brand Row + Collapse Toggle */}
          <div className={`flex items-center ${expanded ? 'justify-between px-1' : 'justify-center'}`}>
            <button
              type="button"
              onClick={() => handleNav('chat')}
              title="AI 星球"
              className="flex items-center gap-2.5 min-w-0 focus-visible:outline-2 focus-visible:outline-[var(--accent)] rounded-xl"
            >
              <div className="w-9 h-9 rounded-xl shrink-0 flex items-center justify-center bg-[var(--surface-elevated)] border border-[var(--border-hairline)]">
                <svg viewBox="0 0 40 40" className="w-5 h-5" aria-hidden="true">
                  <circle cx="20" cy="20" r="8.5" fill="var(--accent)" />
                  <ellipse
                    cx="20"
                    cy="20.5"
                    rx="16"
                    ry="5.2"
                    fill="none"
                    stroke="var(--text-primary)"
                    strokeOpacity="0.72"
                    strokeWidth="1.5"
                    transform="rotate(-18 20 20.5)"
                  />
                </svg>
              </div>
              {expanded && (
                <span className="font-display text-sm font-bold tracking-tight text-[var(--text-primary)] whitespace-nowrap">
                  AI 星球
                </span>
              )}
            </button>
            {expanded && (
              <button
                type="button"
                onClick={() => setExpanded(false)}
                title="收起导航栏"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]"
              >
                <PanelLeftClose className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Desktop Command Palette Quick Trigger (Cmd+K) */}
          <button
            type="button"
            onClick={onOpenCommand}
            title="打开全局命令面板 (⌘K)"
            className={`h-9 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-chat)] hover:border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors flex items-center ${
              expanded ? 'w-full justify-between px-2.5' : 'w-10 justify-center'
            }`}
          >
            <span className="inline-flex items-center gap-2 text-xs">
              <Search className="w-3.5 h-3.5 shrink-0" />
              {expanded && <span>快速跳转…</span>}
            </span>
            {expanded && <span className="text-[11px] font-mono-num">⌘K</span>}
          </button>

          {/* Navigation Items */}
          <nav className={`flex flex-col gap-1 w-full ${expanded ? '' : 'items-center'}`}>
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = state.activeNav === item.id;
              const showBadge = item.id === 'compliance' && pendingCount > 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNav(item.id)}
                  title={`${item.label} (${item.shortcut})`}
                  aria-current={active ? 'page' : undefined}
                  className={`relative rounded-xl transition-colors focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                    expanded
                      ? 'w-full h-10 px-2.5 flex items-center justify-between gap-2'
                      : 'w-12 h-11 flex flex-col items-center justify-center gap-0.5'
                  } ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]'
                  }`}
                >
                  <span className={`flex items-center ${expanded ? 'gap-2.5 min-w-0' : 'flex-col gap-0.5'}`}>
                    <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={active ? 2.1 : 1.75} />
                    <span
                      className={`${
                        expanded ? 'text-xs font-medium truncate' : 'text-[10px] font-medium leading-none'
                      } whitespace-nowrap`}
                    >
                      {expanded ? item.label : item.shortLabel}
                    </span>
                  </span>
                  {showBadge && (
                    <span
                      className={`${
                        expanded
                          ? 'min-w-[18px] h-[18px] px-1 text-[11px]'
                          : 'absolute top-1 right-1.5 min-w-[15px] h-[15px] px-1 text-[10px]'
                      } rounded-full bg-[var(--accent)] text-white font-mono-num flex items-center justify-center`}
                    >
                      {pendingCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Bottom Controls: Expand + Shortcuts + Theme Picker + User Profile */}
        <div
          className={`flex flex-col gap-2 relative w-full ${expanded ? '' : 'items-center'}`}
          ref={popoverRef}
        >
          {!expanded && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              title="展开导航栏"
              className="w-10 h-9 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          )}

          <div className={`flex ${expanded ? 'items-center gap-1' : 'flex-col items-center gap-1.5'}`}>
            <button
              type="button"
              onClick={() => setThemeOpen((v) => !v)}
              title="切换五套天文主题预设"
              className={`h-9 rounded-xl flex items-center justify-center gap-2 transition-colors ${
                expanded ? 'flex-1 px-2.5 text-xs' : 'w-10'
              } ${
                themeOpen
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]'
              }`}
            >
              <Palette className="w-4 h-4 shrink-0" />
              {expanded && <span className="whitespace-nowrap">外观</span>}
            </button>

            {onOpenLauncher && (
              <button
                type="button"
                onClick={onOpenLauncher}
                title="下载更新 Windows 桌面启动器 (aistar.bat)"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] shrink-0"
              >
                <Monitor className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={onOpenShortcuts}
              title="桌面快捷键速查 (⌘/)"
              className="w-9 h-9 rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] shrink-0"
            >
              <Keyboard className="w-4 h-4" />
            </button>
          </div>

          {themeOpen && (
            <div
              className={`absolute bottom-12 w-64 p-3 rounded-2xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] shadow-2xl z-50 ${
                expanded ? 'left-0' : 'left-[62px]'
              }`}
            >
              <div className="flex items-center justify-between mb-2.5 px-1">
                <span className="text-xs font-semibold text-[var(--text-primary)]">外观主题预设</span>
                <button
                  type="button"
                  onClick={() => {
                    dispatch({ type: 'RESET_DEMO' });
                    setThemeOpen(false);
                  }}
                  title="重置示例数据"
                  className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <RotateCcw className="w-3 h-3" />
                  重置示例
                </button>
              </div>
              <div className="flex flex-col gap-1">
                {THEME_PRESETS.map((preset) => {
                  const selected = state.theme === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => dispatch({ type: 'SET_THEME', theme: preset.id })}
                      className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-left transition-colors ${
                        selected
                          ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                          : 'hover:bg-[var(--surface-list)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[var(--text-primary)]">{preset.name}</div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate">{preset.subtitle}</div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {preset.swatches.map((hex, i) => (
                          <span
                            key={i}
                            className="w-3.5 h-3.5 rounded-full border border-white/15"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* User Profile Strip */}
          <div
            title={`${currentUser?.name || '阿岚'}（专属 AI：${myCompanion?.name || '风'}）`}
            className={`pt-2 border-t border-[var(--border-hairline)] flex items-center ${
              expanded ? 'gap-2.5 px-1' : 'justify-center'
            }`}
          >
            <Avatar
              src={currentUser?.avatar}
              alt={currentUser?.name || '阿岚'}
              fallbackText={currentUser?.initials || '岚'}
              size="sm"
            />
            {expanded && (
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                  {currentUser?.name || '阿岚'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate">
                  我的 AI：{myCompanion?.name || '风'}
                </div>
              </div>
            )}
            {expanded && (
              <button
                type="button"
                onClick={() => setWalletOpen(true)}
                title="额度与会员"
                className="shrink-0 rounded-lg px-2 py-1 text-[11px] text-[var(--text-muted)] hover:bg-[var(--surface-list)] hover:text-[var(--text-primary)]"
              >
                额度
              </button>
            )}
            {expanded && (
              <button
                type="button"
                onClick={logout}
                title="退出登录"
                className="shrink-0 rounded-lg px-2 py-1 text-[11px] text-[var(--text-muted)] hover:bg-[var(--surface-list)] hover:text-[var(--text-primary)]"
              >
                退出
              </button>
            )}
          </div>
        </div>
      </aside>

      <WalletModal open={walletOpen} onClose={() => setWalletOpen(false)} />

      {/* Mobile Bottom Tab Bar (56px, strictly <= 15% mobile viewport cap) */}
      <nav
        aria-label="移动端主导航"
        className="md:hidden fixed bottom-0 left-0 right-0 h-14 bg-[var(--surface-rail)]/95 backdrop-blur-md border-t border-[var(--border-hairline)] grid grid-cols-5 items-center z-40 px-1"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = state.activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-lg transition-colors ${
                active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
              }`}
            >
              <Icon className="w-[19px] h-[19px]" strokeWidth={active ? 2.1 : 1.75} />
              <span className="text-[10px] font-medium leading-none">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </>
  );
}
