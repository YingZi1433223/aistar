import type {
  AppState,
  Companion,
  Conversation,
  HumanMember,
  MemoryCard,
  Message,
  MomentPost,
  ReminderItem,
} from '../types/aistar';

// /api/state 的原始形状（只声明用到的字段）
export interface SrvState {
  me: { id: string; name: string; aiId?: string };
  convs: any[];
  ais: Record<string, any>;
  users: Record<string, { id: string; name: string; aiId?: string }>;
  msgs: Record<string, any[]>;
  memories: Record<string, any[]>;
  reminders: any[];
  moments: any[];
  prefs: Record<string, { pin?: boolean; mute?: boolean }>;
  unread: Record<string, number>;
  wallet?: { credits?: number; spent?: number };
  friends?: string[];
  requests?: any[];
}

const ACCENTS = ['#7c8cff', '#5ad1b0', '#f0a15a', '#c58bff', '#6fb7ff', '#ff8f9c'];
const CATEGORIES = ['身份', '偏好', '在做的事', '关系', '健康', '忌讳'] as const;

function iso(ts: number): string {
  return new Date(Number(ts) || Date.now()).toISOString();
}

function label(m: any): string {
  if (m.recalled) return '（已撤回）';
  const k = m.kind || 'text';
  if (k === 'image') return '[图片]';
  if (k === 'voice') return '[语音]';
  if (k === 'sticker') return m.text && m.text !== '[表情]' ? m.text : '[表情]';
  if (k === 'file') return '[文件] ' + ((m.media && m.media.name) || '');
  if (k === 'location') return '[位置]';
  return String(m.text || '');
}

export function senderOf(srv: SrvState, from: string): { name: string; type: 'human' | 'ai' | 'system'; ownerName?: string } {
  const u = srv.users[from];
  if (u) return { name: u.name, type: 'human' };
  const a = srv.ais[from];
  if (a) {
    const owner = srv.users[a.ownerId];
    return { name: a.name, type: 'ai', ownerName: owner ? owner.name : '' };
  }
  return { name: '系统', type: 'system' };
}

export function mapMessage(srv: SrvState, convId: string, m: any): Message {
  const who = senderOf(srv, m.from);
  const usage = m.usage
    ? {
        inputTokens: Number(m.usage.in || 0),
        outputTokens: Number(m.usage.out || 0),
        totalTokens: Number(m.usage.in || 0) + Number(m.usage.out || 0),
        estimatedRmb: Number(m.usage.cost || 0),
      }
    : undefined;
  return {
    id: String(m.id),
    conversationId: convId,
    senderId: String(m.from),
    senderName: who.name,
    senderType: who.type,
    ownerName: who.ownerName,
    companionId: who.type === 'ai' ? String(m.from) : undefined,
    kind: m.kind ? String(m.kind) : undefined,
    media: m.media
      ? {
          id: String(m.media.id),
          mime: String(m.media.mime || ''),
          bytes: Number(m.media.bytes || 0),
          w: Number(m.media.w || 0),
          h: Number(m.media.h || 0),
          dur: Number(m.media.dur || 0),
          name: m.media.name ? String(m.media.name) : undefined,
        }
      : undefined,
    content: label(m),
    createdAt: iso(m.ts),
    editedAt: m.editedAt ? iso(m.editedAt) : undefined,
    replyToId: m.replyTo ? String(m.replyTo.id) : undefined,
    recalled: Boolean(m.recalled),
    usage,
  };
}

function convTitle(srv: SrvState, c: any): string {
  if (c.title) return String(c.title);
  const names = (c.members || [])
    .filter((id: string) => id !== srv.me.id)
    .map((id: string) => senderOf(srv, id).name)
    .filter(Boolean);
  return names.slice(0, 3).join('、') || '会话';
}

function mapCompanion(a: any, i: number): Companion {
  return {
    id: String(a.id),
    name: String(a.name || 'AI'),
    ownerId: String(a.ownerId || ''),
    ownerName: '',
    isMine: false,
    avatar: a.coverId ? '/api/file/' + a.coverId : '',
    avatarScale: false,
    accentColor: ACCENTS[i % ACCENTS.length],
    status: a.presence === 'online' ? 'online' : a.presence === 'busy' ? 'busy' : 'asleep',
    statusNote: String(a.tagline || ''),
    originCard: {
      tone: String((a.card && a.card.tone) || ''),
      salutation: String((a.card && a.card.call) || ''),
      temperament: String(a.persona || ''),
      openingLine: String((a.card && a.card.opener) || ''),
      version: '1',
    },
    quota: {
      mentionPermission: 'everyone',
      dailyLimit: 30,
      usedToday: 0,
      maxReplyStyle: 'balanced',
      allowStrangerGroupInvite: false,
      proactiveLimitPerDay: 3,
    },
  };
}

export function mapServerState(srv: SrvState): Partial<AppState> {
  const me = srv.me;

  const companions: Companion[] = Object.values(srv.ais || {}).map((a, i) => {
    const c = mapCompanion(a, i);
    c.isMine = a.ownerId === me.id;
    c.ownerName = (srv.users[a.ownerId] && srv.users[a.ownerId].name) || (a.ownerId === me.id ? me.name : '');
    return c;
  });

  const humans: HumanMember[] = Object.values(srv.users || {}).map((u) => {
    const ai = u.aiId ? srv.ais[u.aiId] : null;
    return {
      id: String(u.id),
      name: String(u.name),
      role: u.id === me.id ? '我' : '好友',
      avatar: '',
      initials: String(u.name || '?').slice(0, 1),
      companionId: ai ? String(ai.id) : '',
      isCurrentUser: u.id === me.id,
    };
  });

  const conversations: Conversation[] = (srv.convs || []).map((c) => {
    const list = srv.msgs[c.id] || [];
    const last = list[list.length - 1];
    const pref = (srv.prefs || {})[c.id] || {};
    const humans2 = (c.members || []).filter((id: string) => srv.users[id]);
    const comps = (c.members || []).filter((id: string) => srv.ais[id]);
    const sub = last ? senderOf(srv, last.from).name + ': ' + label(last) : '';
    return {
      id: String(c.id),
      type: c.type === 'group' ? 'group' : 'dm',
      adminId: c.admin ? String(c.admin) : undefined,
      creatorId: c.creatorId ? String(c.creatorId) : undefined,
      announceText: c.announce && c.announce.text ? String(c.announce.text) : '',
      aiModes: c.aiMode ? { ...c.aiMode } : {},
      title: convTitle(srv, c),
      subtitle: sub.slice(0, 80),
      pinned: Boolean(pref.pin),
      muted: Boolean(pref.mute),
      memberHumanIds: humans2,
      memberCompanionIds: comps,
      maxMembers: 50,
      unreadCount: Number((srv.unread || {})[c.id] || 0),
      lastActiveAt: iso(last ? last.ts : Date.now()),
    };
  });

  conversations.sort((a, b) => Number(b.pinned) - Number(a.pinned) || +new Date(b.lastActiveAt) - +new Date(a.lastActiveAt));

  const messages: Record<string, Message[]> = {};
  for (const [cid, list] of Object.entries(srv.msgs || {})) {
    messages[cid] = (list || []).map((m) => mapMessage(srv, cid, m));
  }

  const memories: MemoryCard[] = [];
  for (const [aiId, list] of Object.entries(srv.memories || {})) {
    for (const m of list || []) {
      const cat = CATEGORIES.includes(m.key as any) ? (m.key as any) : '偏好';
      memories.push({
        id: String(m.id),
        companionId: aiId,
        category: cat,
        content: String(m.value || ''),
        privacy: m.scope === 'group' ? 'group' : m.scope === 'public' ? 'public' : 'private',
        source: 'manual',
        createdAt: iso(m.createdAt),
        updatedAt: iso(m.editedAt || m.createdAt),
      });
    }
  }

  const reminders: ReminderItem[] = (srv.reminders || []).map((r) => ({
    id: String(r.id),
    text: String(r.text || ''),
    dueLabel: r.at ? new Date(Number(r.at)).toLocaleString('zh-CN', { hour12: false }) : '',
    companionId: String(r.aiId || ''),
    companionName: (srv.ais[r.aiId] && srv.ais[r.aiId].name) || '',
    done: Boolean(r.sent),
    createdAt: iso(r.ts),
  }));

  const moments: MomentPost[] = (srv.moments || []).map((m) => {
    const who = senderOf(srv, m.uid);
    return {
      id: String(m.id),
      authorId: String(m.uid),
      authorName: who.name,
      authorType: who.type === 'ai' ? 'ai' : 'human',
      ownerName: who.ownerName,
      content: String(m.text || ''),
      createdAt: iso(m.ts),
      likedByMe: Array.isArray(m.likes) && m.likes.includes(me.id),
      likeCount: Array.isArray(m.likes) ? m.likes.length : 0,
      comments: (m.comments || []).map((c: any) => {
        const cw = senderOf(srv, c.uid);
        return {
          id: String(c.id),
          authorName: cw.name,
          authorType: cw.type === 'ai' ? 'ai' : 'human',
          ownerName: cw.ownerName,
          content: String(c.text || ''),
          createdAt: iso(c.ts),
        };
      }),
    };
  });

  return {
    humans,
    companions,
    conversations,
    messages,
    memories,
    reminders,
    moments,
    activeConversationId: conversations.length ? conversations[0].id : '',
    monthlyRmb: Number((srv.wallet && srv.wallet.spent) || 0),
    monthlyTokens: 0,
    auditLogs: [],
    friends: Array.isArray(srv.friends) ? srv.friends.map(String) : [],
    friendRequests: (srv.requests || [])
      .filter((r: any) => r && r.status === 'pending')
      .map((r: any) => {
        const ai = (srv.ais || {})[r.aiId] || {};
        const from = (srv.users || {})[r.fromUid] || {};
        const conv = r.convId ? (srv.convs || []).find((c: any) => c.id === r.convId) : null;
        return {
          id: String(r.id),
          kind: r.kind === 'invite' ? 'invite' : 'dm',
          aiId: String(r.aiId || ''),
          aiName: String(ai.name || ''),
          fromName: String(from.name || ''),
          convTitle: conv ? String(conv.title || '') : '',
          status: String(r.status || 'pending'),
        };
      }),
    pendingInvites: [],
    moderation: {
      enabled: true,
      blockOnMatch: true,
      showAiWatermark: true,
      strictPrivateIsolation: true,
      blockedWords: [],
    },
  };
}
