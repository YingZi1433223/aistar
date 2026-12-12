import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  MessageSquare,
  Users,
  Brain,
  ShieldCheck,
  Layers,
  Palette,
  Keyboard,
  X,
  CornerDownLeft,
  Monitor,
} from 'lucide-react';
import { THEME_PRESETS } from '../../data/seed';
import { useAistarStore } from '../../store/useAistarStore';
import { NavSection } from '../../types/aistar';

interface CommandItem {
  id: string;
  group: string;
  title: string;
  subtitle?: string;
  shortcut?: string;
  icon: typeof Search;
  action: () => void;
}

const SHORTCUTS_LIST = [
  { keys: '⌘ K / Ctrl K', desc: '打开全局命令面板（跳转会话、视图、主题与记忆）' },
  { keys: '⌘ \\ / Ctrl \\', desc: '展开或收起右侧隐私与配额抽屉' },
  { keys: '⌘ F / Ctrl F', desc: '在当前会话内查找消息并定位' },
  { keys: 'Alt + 1 ~ 5', desc: '快速切换 5 个主功能视图' },
  { keys: 'Alt + ↑ / ↓', desc: '在会话列表中切换上一条 / 下一条会话' },
  { keys: '⌘ / / Ctrl /', desc: '打开或关闭桌面快捷键速查' },
  { keys: '拖拽分隔线', desc: '自由调节左侧列表与右侧抽屉宽度（双击恢复默认）' },
];

export function CommandPalette({
  open,
  onClose,
  shortcutsOpen,
  onCloseShortcuts,
  onOpenLauncher,
}: {
  open: boolean;
  onClose: () => void;
  shortcutsOpen: boolean;
  onCloseShortcuts: () => void;
  onOpenLauncher?: () => void;
}) {
  const { state, dispatch } = useAistarStore();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const commands = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [];

    // Conversations
    for (const conv of state.conversations) {
      items.push({
        id: `conv-${conv.id}`,
        group: '切换会话',
        title: conv.title,
        subtitle: conv.subtitle,
        icon: MessageSquare,
        action: () => {
          dispatch({ type: 'SELECT_CONVERSATION', conversationId: conv.id });
          dispatch({ type: 'SET_NAV', nav: 'chat' });
          onClose();
        },
      });
    }

    // Navigation Views
    const views: Array<{ id: NavSection; title: string; subtitle: string; shortcut: string; icon: typeof Search }> = [
      { id: 'chat', title: '消息工作区', subtitle: '1v1 陪伴与多 AI 混居群聊', shortcut: 'Alt+1', icon: MessageSquare },
      { id: 'contacts', title: 'AI 名片与星球动态', subtitle: '出身卡编辑导出 · 好友与 AI 动态', shortcut: 'Alt+2', icon: Users },
      { id: 'memory', title: '记忆库与迁移向导', subtitle: '三层隐私分级 · 本地解析导入', shortcut: 'Alt+3', icon: Brain },
      { id: 'compliance', title: '配额防火墙与合规中心', subtitle: '授权管理 · 审核钩子 · 审计日志', shortcut: 'Alt+4', icon: ShieldCheck },
      { id: 'architecture', title: '架构重构与产品评估', subtitle: '原仓库对照 · PostgreSQL 方案 · 验证清单', shortcut: 'Alt+5', icon: Layers },
    ];
    for (const v of views) {
      items.push({
        id: `nav-${v.id}`,
        group: '前往视图',
        title: v.title,
        subtitle: v.subtitle,
        shortcut: v.shortcut,
        icon: v.icon,
        action: () => {
          dispatch({ type: 'SET_NAV', nav: v.id });
          onClose();
        },
      });
    }

    if (onOpenLauncher) {
      items.push({
        id: 'tool-launcher',
        group: '桌面工具',
        title: '更新 Windows 桌面启动器（aistar.bat v2.2）',
        subtitle: '配置真 App / 模拟器 / 手机窗启动脚本并一键下载',
        icon: Monitor,
        action: () => {
          onClose();
          onOpenLauncher();
        },
      });
    }

    // Themes
    for (const preset of THEME_PRESETS) {
      items.push({
        id: `theme-${preset.id}`,
        group: '切换主题预设',
        title: `切换主题：${preset.name}`,
        subtitle: preset.subtitle,
        icon: Palette,
        action: () => {
          dispatch({ type: 'SET_THEME', theme: preset.id });
          onClose();
        },
      });
    }

    // Top Memories quick jump
    for (const mem of state.memories.slice(0, 8)) {
      items.push({
        id: `mem-${mem.id}`,
        group: '记忆库检索',
        title: mem.content,
        subtitle: `${mem.category} · ${
          mem.privacy === 'private' ? '私密' : mem.privacy === 'group' ? '群内可用' : '公开'
        }`,
        icon: Brain,
        action: () => {
          dispatch({ type: 'SET_NAV', nav: 'memory' });
          onClose();
        },
      });
    }

    return items;
  }, [state.conversations, state.memories, dispatch, onClose, onOpenLauncher]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands.slice(0, 14);
    return commands.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        (item.subtitle && item.subtitle.toLowerCase().includes(q)) ||
        item.group.toLowerCase().includes(q)
    );
  }, [commands, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter' && filtered[activeIdx]) {
      e.preventDefault();
      filtered[activeIdx].action();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="桌面全局命令面板"
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-black/55 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            onKeyDown={handleKeyDown}
            className="w-full max-w-xl rounded-2xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] shadow-2xl overflow-hidden"
          >
            <div className="h-13 px-4 flex items-center gap-3 border-b border-[var(--border-hairline)]">
              <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="输入会话名、视图、主题或记忆关键词…"
                className="flex-1 bg-transparent text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
              />
              <span className="text-[11px] font-mono-num text-[var(--text-muted)] shrink-0">
                ESC 关闭
              </span>
            </div>

            <div className="max-h-[52vh] overflow-y-auto py-1.5">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                  没有匹配「{query}」的指令或记忆
                </div>
              ) : (
                filtered.map((item, idx) => {
                  const Icon = item.icon;
                  const active = idx === activeIdx;
                  const showGroupHeader = idx === 0 || filtered[idx - 1].group !== item.group;
                  return (
                    <div key={item.id}>
                      {showGroupHeader && (
                        <div className="px-4 pt-2.5 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
                          {item.group}
                        </div>
                      )}
                      <button
                        type="button"
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={item.action}
                        className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--surface-list)]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                            }`}
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                              {item.title}
                            </div>
                            {item.subtitle && (
                              <div className="text-[11px] text-[var(--text-muted)] truncate">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {item.shortcut && (
                            <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
                              {item.shortcut}
                            </span>
                          )}
                          {active && <CornerDownLeft className="w-3.5 h-3.5 text-[var(--accent)]" />}
                        </div>
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2 border-t border-[var(--border-hairline)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
              <span>↑ ↓ 选择 · Enter 执行</span>
              <span className="font-mono-num">AI 星球桌面工作台</span>
            </div>
          </div>
        </div>
      )}

      {shortcutsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="桌面快捷键速查"
          onClick={onCloseShortcuts}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md p-6 rounded-2xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] shadow-2xl space-y-5"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Keyboard className="w-4 h-4 text-[var(--accent)]" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">桌面快捷键速查</h3>
              </div>
              <button
                type="button"
                onClick={onCloseShortcuts}
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
              {SHORTCUTS_LIST.map((item) => (
                <div key={item.keys} className="py-2.5 flex items-center justify-between gap-4 text-xs">
                  <span className="text-[var(--text-secondary)]">{item.desc}</span>
                  <span className="font-mono-num text-[11px] text-[var(--text-primary)] whitespace-nowrap shrink-0">
                    {item.keys}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
