import React, { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { INITIAL_STATE, THEME_PRESETS } from '../data/seed';
import { api, clearAuth, connectWs, getToken, isReal } from '../services/real';
import { mapMessage, mapServerState, type SrvState } from '../services/mapState';
import {
  AIStatus,
  AppState,
  AuditEntry,
  CompanionQuota,
  MemoryCard,
  Message,
  ModerationConfig,
  NavSection,
  OriginCard,
  PrivacyLevel,
  ThemePreset,
} from '../types/aistar';

const STORAGE_KEY = 'aistar_frontend_v2_state';

type Action =
  | { type: 'SET_THEME'; theme: ThemePreset }
  | { type: 'SET_NAV'; nav: NavSection }
  | { type: 'SELECT_CONVERSATION'; conversationId: string }
  | { type: 'TOGGLE_PIN'; conversationId: string }
  | { type: 'TOGGLE_MUTE'; conversationId: string }
  | { type: 'ADD_MESSAGE'; conversationId: string; message: Message }
  | { type: 'EDIT_MESSAGE'; conversationId: string; messageId: string; content: string }
  | { type: 'RECALL_MESSAGE'; conversationId: string; messageId: string }
  | { type: 'TOGGLE_FAVORITE'; conversationId: string; messageId: string }
  | { type: 'INCREMENT_USAGE'; companionId: string; tokens: number; rmb: number }
  | { type: 'ADD_AUDIT'; entry: AuditEntry }
  | { type: 'ADD_MEMORIES'; items: MemoryCard[] }
  | { type: 'UPDATE_MEMORY'; id: string; patch: Partial<Pick<MemoryCard, 'content' | 'privacy' | 'category'>> }
  | { type: 'DELETE_MEMORY'; id: string }
  | { type: 'UPDATE_COMPANION_STATUS'; companionId: string; status: AIStatus; statusNote: string }
  | { type: 'UPDATE_COMPANION_QUOTA'; companionId: string; patch: Partial<CompanionQuota> }
  | { type: 'UPDATE_ORIGIN_CARD'; companionId: string; patch: Partial<OriginCard> }
  | { type: 'UPDATE_MODERATION'; patch: Partial<ModerationConfig> }
  | { type: 'DECIDE_INVITE'; inviteId: string; decision: 'approved' | 'rejected' }
  | { type: 'TOGGLE_VALIDATION_ITEM'; id: string }
  | { type: 'CREATE_GROUP'; title: string; companionIds: string[] }
  | { type: 'ADD_REMINDER'; text: string; dueLabel: string; companionId: string; companionName: string }
  | { type: 'TOGGLE_REMINDER'; id: string }
  | { type: 'DELETE_REMINDER'; id: string }
  | { type: 'ADD_MOMENT'; content: string }
  | { type: 'TOGGLE_MOMENT_LIKE'; id: string }
  | {
      type: 'ADD_MOMENT_COMMENT';
      momentId: string;
      comment: {
        authorName: string;
        authorType: 'human' | 'ai';
        ownerName?: string;
        content: string;
      };
    }
  | { type: 'RESET_DEMO' }
  | { type: 'HYDRATE'; patch: Partial<AppState> }
  | { type: 'UPSERT_MESSAGE'; conversationId: string; message: Message };

function loadState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL_STATE;
    const parsed = JSON.parse(raw) as Partial<AppState>;
    if (!parsed || !Array.isArray(parsed.companions) || !Array.isArray(parsed.conversations)) {
      return INITIAL_STATE;
    }
    return {
      ...INITIAL_STATE,
      ...parsed,
      moderation: { ...INITIAL_STATE.moderation, ...(parsed.moderation || {}) },
      reminders: Array.isArray(parsed.reminders) ? parsed.reminders : INITIAL_STATE.reminders,
      moments: Array.isArray(parsed.moments) ? parsed.moments : INITIAL_STATE.moments,
    };
  } catch {
    return INITIAL_STATE;
  }
}

function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'SET_THEME':
      return { ...state, theme: action.theme };

    case 'SET_NAV':
      return { ...state, activeNav: action.nav };

    case 'SELECT_CONVERSATION':
      return {
        ...state,
        activeConversationId: action.conversationId,
        conversations: state.conversations.map((c) =>
          c.id === action.conversationId ? { ...c, unreadCount: 0 } : c
        ),
      };

    case 'TOGGLE_PIN':
      return {
        ...state,
        conversations: state.conversations.map((c) =>
          c.id === action.conversationId ? { ...c, pinned: !c.pinned } : c
        ),
      };

    case 'TOGGLE_MUTE':
      return {
        ...state,
        conversations: state.conversations.map((c) =>
          c.id === action.conversationId ? { ...c, muted: !c.muted } : c
        ),
      };

    case 'ADD_MESSAGE': {
      const existing = state.messages[action.conversationId] || [];
      return {
        ...state,
        messages: {
          ...state.messages,
          [action.conversationId]: [...existing, action.message],
        },
        conversations: state.conversations.map((c) =>
          c.id === action.conversationId ? { ...c, lastActiveAt: action.message.createdAt } : c
        ),
      };
    }

    case 'EDIT_MESSAGE': {
      const list = state.messages[action.conversationId] || [];
      return {
        ...state,
        messages: {
          ...state.messages,
          [action.conversationId]: list.map((m) =>
            m.id === action.messageId
              ? { ...m, content: action.content, editedAt: new Date().toISOString() }
              : m
          ),
        },
      };
    }

    case 'RECALL_MESSAGE': {
      const list = state.messages[action.conversationId] || [];
      return {
        ...state,
        messages: {
          ...state.messages,
          [action.conversationId]: list.map((m) =>
            m.id === action.messageId ? { ...m, recalled: true, content: '已撤回一条消息' } : m
          ),
        },
      };
    }

    case 'TOGGLE_FAVORITE': {
      const list = state.messages[action.conversationId] || [];
      return {
        ...state,
        messages: {
          ...state.messages,
          [action.conversationId]: list.map((m) =>
            m.id === action.messageId ? { ...m, favorited: !m.favorited } : m
          ),
        },
      };
    }

    case 'INCREMENT_USAGE':
      return {
        ...state,
        monthlyTokens: state.monthlyTokens + action.tokens,
        monthlyRmb: Number((state.monthlyRmb + action.rmb).toFixed(5)),
        companions: state.companions.map((c) =>
          c.id === action.companionId
            ? { ...c, quota: { ...c.quota, usedToday: c.quota.usedToday + 1 } }
            : c
        ),
      };

    case 'ADD_AUDIT':
      return {
        ...state,
        auditLogs: [action.entry, ...state.auditLogs].slice(0, 60),
      };

    case 'ADD_MEMORIES':
      return {
        ...state,
        memories: [...action.items, ...state.memories],
      };

    case 'UPDATE_MEMORY':
      return {
        ...state,
        memories: state.memories.map((m) =>
          m.id === action.id
            ? { ...m, ...action.patch, updatedAt: new Date().toISOString().slice(0, 10) }
            : m
        ),
      };

    case 'DELETE_MEMORY':
      return {
        ...state,
        memories: state.memories.filter((m) => m.id !== action.id),
      };

    case 'UPDATE_COMPANION_STATUS':
      return {
        ...state,
        companions: state.companions.map((c) =>
          c.id === action.companionId ? { ...c, status: action.status, statusNote: action.statusNote } : c
        ),
      };

    case 'UPDATE_COMPANION_QUOTA':
      return {
        ...state,
        companions: state.companions.map((c) =>
          c.id === action.companionId ? { ...c, quota: { ...c.quota, ...action.patch } } : c
        ),
      };

    case 'UPDATE_ORIGIN_CARD':
      return {
        ...state,
        companions: state.companions.map((c) =>
          c.id === action.companionId ? { ...c, originCard: { ...c.originCard, ...action.patch } } : c
        ),
      };

    case 'UPDATE_MODERATION':
      return {
        ...state,
        moderation: { ...state.moderation, ...action.patch },
      };

    case 'DECIDE_INVITE': {
      const target = state.pendingInvites.find((i) => i.id === action.inviteId);
      const updatedInvites = state.pendingInvites.map((i) =>
        i.id === action.inviteId ? { ...i, status: action.decision } : i
      );
      if (action.decision === 'approved' && target) {
        const newConvId = `conv-group-${Date.now()}`;
        const now = new Date().toISOString();
        return {
          ...state,
          pendingInvites: updatedInvites,
          conversations: [
            {
              id: newConvId,
              type: 'group',
              title: target.targetGroupName,
              subtitle: `${target.memberCount + 1} 人 · 已同意 ${target.companionName} 加入`,
              pinned: false,
              muted: false,
              memberHumanIds: ['u-alan', 'u-luli'],
              memberCompanionIds: ['ai-feng', 'ai-xingchen'],
              maxMembers: 50,
              unreadCount: 1,
              lastActiveAt: now,
            },
            ...state.conversations,
          ],
          messages: {
            ...state.messages,
            [newConvId]: [
              {
                id: `sys-${Date.now()}`,
                conversationId: newConvId,
                senderId: 'sys',
                senderName: '系统',
                senderType: 'system',
                content: `主人阿岚已同意将「${target.companionName}」加入「${target.targetGroupName}」。私密记忆已自动隔离。`,
                createdAt: now,
              },
            ],
          },
        };
      }
      return { ...state, pendingInvites: updatedInvites };
    }

    case 'TOGGLE_VALIDATION_ITEM':
      return {
        ...state,
        validationChecklist: state.validationChecklist.map((item) =>
          item.id === action.id ? { ...item, completed: !item.completed } : item
        ),
      };

    case 'CREATE_GROUP': {
      const id = `conv-group-${Date.now()}`;
      const now = new Date().toISOString();
      const compNames = state.companions
        .filter((c) => action.companionIds.includes(c.id))
        .map((c) => c.name)
        .join('、');
      return {
        ...state,
        activeConversationId: id,
        activeNav: 'chat',
        conversations: [
          {
            id,
            type: 'group',
            title: action.title,
            subtitle: `3 人 · ${action.companionIds.length} 个 AI 混居（上限 50 人）`,
            pinned: false,
            muted: false,
            memberHumanIds: ['u-alan', 'u-luli', 'u-chenmo'],
            memberCompanionIds: action.companionIds,
            maxMembers: 50,
            unreadCount: 0,
            lastActiveAt: now,
          },
          ...state.conversations,
        ],
        messages: {
          ...state.messages,
          [id]: [
            {
              id: `sys-${Date.now()}`,
              conversationId: id,
              senderId: 'sys',
              senderName: '系统',
              senderType: 'system',
              content: `新建混居群「${action.title}」，已邀请 AI：${compNames || '无'}。群内私密记忆自动隔离。`,
              createdAt: now,
            },
          ],
        },
      };
    }

    case 'ADD_REMINDER':
      return {
        ...state,
        reminders: [
          {
            id: `rem-${Date.now()}`,
            text: action.text,
            dueLabel: action.dueLabel || '今天',
            companionId: action.companionId,
            companionName: action.companionName,
            done: false,
            createdAt: new Date().toISOString(),
          },
          ...state.reminders,
        ],
      };

    case 'TOGGLE_REMINDER':
      return {
        ...state,
        reminders: state.reminders.map((r) => (r.id === action.id ? { ...r, done: !r.done } : r)),
      };

    case 'DELETE_REMINDER':
      return {
        ...state,
        reminders: state.reminders.filter((r) => r.id !== action.id),
      };

    case 'ADD_MOMENT': {
      const me = state.humans.find((h) => h.isCurrentUser);
      return {
        ...state,
        moments: [
          {
            id: `mom-${Date.now()}`,
            authorId: me?.id || 'u-alan',
            authorName: me?.name || '阿岚',
            authorType: 'human',
            content: action.content,
            createdAt: new Date().toISOString(),
            likedByMe: false,
            likeCount: 0,
            comments: [],
          },
          ...state.moments,
        ],
      };
    }

    case 'TOGGLE_MOMENT_LIKE':
      return {
        ...state,
        moments: state.moments.map((m) =>
          m.id === action.id
            ? {
                ...m,
                likedByMe: !m.likedByMe,
                likeCount: m.likedByMe ? Math.max(0, m.likeCount - 1) : m.likeCount + 1,
              }
            : m
        ),
      };

    case 'ADD_MOMENT_COMMENT':
      return {
        ...state,
        moments: state.moments.map((m) =>
          m.id === action.momentId
            ? {
                ...m,
                comments: [
                  ...m.comments,
                  {
                    id: `mc-${Date.now()}`,
                    ...action.comment,
                    createdAt: new Date().toISOString(),
                  },
                ],
              }
            : m
        ),
      };

    case 'HYDRATE':
      // 真后端整份替换；本地视图状态（主题、当前分区）保留。
      // 先用旧 state 兜底：mapServerState 不产出的字段（validationChecklist 等）不能变成 undefined，
      // 否则点「架构」会因为 undefined.filter 崩掉整页（表现为整块黑屏）。
      return { ...state, ...action.patch, theme: state.theme, activeNav: state.activeNav } as AppState;

    case 'UPSERT_MESSAGE': {
      const list = state.messages[action.conversationId] || [];
      const msg = action.message;
      const hit = list.findIndex((m) => m.id === msg.id);
      let next: Message[];
      if (hit >= 0) {
        next = list.map((m) => (m.id === msg.id ? { ...m, ...msg } : m));
      } else {
        const echo = list.findIndex(
          (m) => m.senderType === 'human' && m.content === msg.content && m.id.startsWith('msg-')
        );
        if (echo >= 0) {
          next = list.map((m, i) => (i === echo ? msg : m));
        } else {
          next = [...list, msg];
        }
      }
      return {
        ...state,
        messages: { ...state.messages, [action.conversationId]: next },
        conversations: state.conversations.map((c) =>
          c.id === action.conversationId
            ? { ...c, lastActiveAt: msg.createdAt, subtitle: msg.senderName + ': ' + msg.content.slice(0, 60) }
            : c
        ),
      };
    }

    case 'RESET_DEMO':
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // ignore
      }
      return INITIAL_STATE;

    default:
      return state;
  }
}

export interface AuthApi {
  ready: boolean;
  meId: string;
  meName: string;
  refresh: () => Promise<void>;
  logout: () => void;
}

interface StoreContextValue extends AuthApi {
  state: AppState;
  dispatch: React.Dispatch<Action>;
  setPrivacyLevel: (id: string, privacy: PrivacyLevel) => void;
}

const StoreContext = createContext<StoreContextValue | null>(null);

function messageFor(srv: SrvState, convId: string, raw: any): Message {
  return mapMessage(srv, convId, raw);
}

export function AistarProvider({
  children,
  onLogout,
}: {
  children: React.ReactNode;
  onLogout?: () => void;
}) {
  const [state, dispatchRaw] = useReducer(reducer, undefined, loadState);
  const stateRef = useRef(state);
  stateRef.current = state;
  const srvRef = useRef<SrvState | null>(null);
  const [ready, setReady] = useState(!isReal());
  const [meId, setMeId] = useState('');
  const [meName, setMeName] = useState(() => {
    try {
      return localStorage.getItem('aistar_name') || '';
    } catch {
      return '';
    }
  });

  const applyServer = useCallback((srv: SrvState) => {
    srvRef.current = srv;
    setMeId(srv.me ? srv.me.id : '');
    setMeName((srv.me && srv.me.name) || '');
    dispatchRaw({ type: 'HYDRATE', patch: mapServerState(srv) });
  }, []);

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setReady(true);
      return;
    }
    try {
      const srv = (await api('/api/state')) as SrvState;
      applyServer(srv);
    } catch (e) {
      if (e instanceof Error && /auth|登录|401/.test(e.message)) {
        clearAuth();
        onLogout?.();
        return;
      }
      console.warn('[aistar] 拉取状态失败', e);
    } finally {
      setReady(true);
    }
  }, [applyServer, onLogout]);

  useEffect(() => {
    if (!isReal()) {
      setReady(true);
      return;
    }
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!meId) return;
    const stop = connectWs(meId, (ev) => {
      if (ev.type === 'msg') {
        const convId = String(ev.convId || '');
        const srv = srvRef.current;
        if (!srv) return;
        const raw = (ev as any).msg;
        const replies = ((ev as any).replies || []) as any[];
        if (raw) dispatchRaw({ type: 'UPSERT_MESSAGE', conversationId: convId, message: messageFor(srv, convId, raw) });
        for (const r of replies) {
          if (!raw || r.id !== raw.id) {
            dispatchRaw({ type: 'UPSERT_MESSAGE', conversationId: convId, message: messageFor(srv, convId, r) });
          }
        }
        if (!stateRef.current.conversations.some((c) => c.id === convId)) void refresh();
      } else if (ev.type === 'memory' || ev.type === 'proactive' || ev.type === 'remind') {
        void refresh();
      }
    });
    return stop;
  }, [meId, refresh]);

  const logout = useCallback(() => {
    clearAuth();
    onLogout?.();
  }, [onLogout]);

  // 所有 dispatch 都从这里过：先落本地，再按动作类型补一次服务端调用。
  const dispatch = useCallback(
    (action: Action) => {
      dispatchRaw(action);
      if (!isReal()) return;
      const cur = stateRef.current;
      const warn = (e: unknown) => console.warn('[aistar] 同步失败', action.type, e);
      const run = async () => {
        switch (action.type) {
          case 'ADD_MESSAGE': {
            const msg = action.message;
            if (msg.senderType !== 'human' || msg.id.startsWith('sys-')) return;
            await api('/api/send', {
  convId: action.conversationId,
  text: msg.content,
  kind: msg.kind,
  media: msg.media ? { id: msg.media.id } : undefined,
});
            return;
          }
          case 'TOGGLE_PIN': {
            const c = cur.conversations.find((x) => x.id === action.conversationId);
            await api('/api/conv/pref', { convId: action.conversationId, pin: !(c && c.pinned) });
            return;
          }
          case 'TOGGLE_MUTE': {
            const c = cur.conversations.find((x) => x.id === action.conversationId);
            await api('/api/conv/pref', { convId: action.conversationId, mute: !(c && c.muted) });
            return;
          }
          case 'EDIT_MESSAGE':
            await api('/api/msg/edit', { convId: action.conversationId, msgId: action.messageId, text: action.content });
            return;
          case 'RECALL_MESSAGE':
            await api('/api/msg/recall', { convId: action.conversationId, msgId: action.messageId });
            return;
          case 'TOGGLE_FAVORITE': {
            const hit = (cur.messages[action.conversationId] || []).find((m) => m.id === action.messageId);
            const on = hit && hit.favorited;
            await api(on ? '/api/fav/delete' : '/api/fav', { convId: action.conversationId, msgId: action.messageId });
            return;
          }
          case 'ADD_MEMORIES': {
            for (const item of action.items) {
              await api('/api/memory', {
                aiId: item.companionId,
                key: item.category,
                value: item.content,
                scope: item.privacy,
              });
            }
            return;
          }
          case 'UPDATE_MEMORY': {
            const hit = cur.memories.find((m) => m.id === action.id);
            if (!hit) return;
            await api('/api/memory', {
              aiId: hit.companionId,
              id: hit.id,
              key: action.patch.category || hit.category,
              value: action.patch.content || hit.content,
              scope: action.patch.privacy || hit.privacy,
            });
            return;
          }
          case 'DELETE_MEMORY': {
            const hit = cur.memories.find((m) => m.id === action.id);
            if (!hit) return;
            await api('/api/memory/delete', { aiId: hit.companionId, id: hit.id });
            return;
          }
          case 'ADD_REMINDER':
            await api('/api/remind', {
              text: action.text,
              at: Date.now() + 10 * 60 * 1000,
              aiId: action.companionId,
            });
            return;
          case 'TOGGLE_REMINDER':
          case 'DELETE_REMINDER':
            await api('/api/remind/delete', { id: action.id });
            return;
          case 'ADD_MOMENT':
            await api('/api/moment', { text: action.content });
            await refresh();
            return;
          case 'TOGGLE_MOMENT_LIKE':
            await api('/api/moment/like', { id: action.id });
            return;
          case 'ADD_MOMENT_COMMENT':
            await api('/api/moment/comment', { id: action.momentId, text: action.comment.content });
            return;
          default:
            return;
        }
      };
      run().catch(warn);
    },
    [refresh]
  );

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', state.theme);
    const preset = THEME_PRESETS.find((t) => t.id === state.theme);
    if (preset?.isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [state.theme]);

  useEffect(() => {
    if (!isReal()) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // ignore
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [state]);

  const setPrivacyLevel = useCallback(
    (id: string, privacy: PrivacyLevel) => {
      dispatch({ type: 'UPDATE_MEMORY', id, patch: { privacy } });
    },
    [dispatch]
  );

  const value = useMemo(
    () => ({ state, dispatch, setPrivacyLevel, ready, meId, meName, refresh, logout }),
    [state, dispatch, setPrivacyLevel, ready, meId, meName, refresh, logout]
  );

  if (!ready) {
    return React.createElement(
      'div',
      {
        className:
          'h-[100dvh] w-full flex items-center justify-center bg-[var(--bg)] text-[var(--text-muted)] text-[13px]',
      },
      '正在进来…'
    );
  }

  return React.createElement(StoreContext.Provider, { value }, children);
}

export function useAistarStore() {
  const ctx = useContext(StoreContext);
  if (!ctx) {
    throw new Error('useAistarStore must be used within AistarProvider');
  }
  return ctx;
}
