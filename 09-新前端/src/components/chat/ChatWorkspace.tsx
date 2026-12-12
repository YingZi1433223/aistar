import React, { useEffect, useMemo, useRef, useState } from 'react';
import { isReal } from '../../services/real';
import {
  Search,
  Pin,
  BellOff,
  PanelRight,
  Send,
  AtSign,
  Plus,
  Copy,
  Reply,
  Pencil,
  Bookmark,
  Undo2,
  X,
  ArrowLeft,
  Lock,
  Globe,
  Users,
  ShieldAlert,
  Check,
  Palette,
  Bell,
  Trash2,
  Download,
  ChevronUp,
  ChevronDown,
  AlignJustify,
  Monitor,
  Image as ImageIcon,
  Sparkles,
  Mic,
  Square,
  Forward as ForwardIcon,
  Flag,
  CalendarClock,
  Phone,
  Video,
} from 'lucide-react';
import { THEME_PRESETS } from '../../data/seed';
import { sendCompanionChat } from '../../services/api';
import { CallOverlay, requestCall } from './CallOverlay';
import { useAistarStore } from '../../store/useAistarStore';
import { AIStatus, Companion, Message, MessageMedia } from '../../types/aistar';
import { api, fileUrl, uploadBlob } from '../../services/real';
import { Avatar } from '../common/Avatar';

const STATUS_META: Record<AIStatus, { label: string; color: string }> = {
  online: { label: '在线', color: '#16A34A' },
  busy: { label: '在忙', color: '#D97706' },
  asleep: { label: '在睡', color: '#64748B' },
};

function formatTime(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '';
  }
}

function formatDayLabel(iso: string) {
  try {
    const d = new Date(iso);
    const today = new Date();
    if (d.toDateString() === today.toDateString()) return '今天';
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return '昨天';
    return d.toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
  } catch {
    return '';
  }
}

function shrinkImage(file: File, maxSide: number): Promise<{ blob: Blob; w: number; h: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const s = Math.min(1, maxSide / Math.max(w, h));
      const tw = Math.max(1, Math.round(w * s));
      const th = Math.max(1, Math.round(h * s));
      const cv = document.createElement('canvas');
      cv.width = tw;
      cv.height = th;
      cv.getContext('2d')?.drawImage(img, 0, 0, tw, th);
      URL.revokeObjectURL(url);
      cv.toBlob((b) => resolve({ blob: b && b.size ? b : file, w: tw, h: th }), 'image/jpeg', 0.86);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve({ blob: file, w: 0, h: 0 });
    };
    img.src = url;
  });
}

export function ChatWorkspace({
  onOpenLauncher,
}: {
  onOpenLauncher?: () => void;
}) {
  const { state, dispatch, refresh } = useAistarStore();
  const [searchQuery, setSearchQuery] = useState('');
  const [convFilter, setConvFilter] = useState<'all' | 'dm' | 'group'>('all');
  const [inspectorOpen, setInspectorOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [inspectorTab, setInspectorTab] = useState<'context' | 'reminders' | 'favorites'>('context');
  const [reminderInput, setReminderInput] = useState('');
  const [reminderDue, setReminderDue] = useState('今晚 21:00');
  const [mobileShowChat, setMobileShowChat] = useState(false);

  const [draft, setDraft] = useState('');
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [mentionIdx, setMentionIdx] = useState(0);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [thinkingCompanion, setThinkingCompanion] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [selectedGroupAis, setSelectedGroupAis] = useState<string[]>(['ai-feng', 'ai-xingchen']);
  const [groupPanelOpen, setGroupPanelOpen] = useState(false);
  const [announceDraft, setAnnounceDraft] = useState('');
  const [invitePicked, setInvitePicked] = useState('');
  const [forwardMsg, setForwardMsg] = useState<Message | null>(null);
  const [reportMsg, setReportMsg] = useState<Message | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [schedOpen, setSchedOpen] = useState(false);
  const [schedText, setSchedText] = useState('');
  const [schedAt, setSchedAt] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const [kickArmed, setKickArmed] = useState('');
  const [drawOpen, setDrawOpen] = useState(false);
  const [drawPrompt, setDrawPrompt] = useState('');
  const [drawBusy, setDrawBusy] = useState(false);

  // Desktop ergonomics: resizable split panes, in-chat search (Cmd+F), and density toggle
  const [listWidth, setListWidth] = useState(296);
  const [inspectorWidth, setInspectorWidth] = useState(328);
  const [compactMode, setCompactMode] = useState(false);
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatQuery, setInChatQuery] = useState('');
  const [inChatMatchIdx, setInChatMatchIdx] = useState(0);

  const feedEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const inChatInputRef = useRef<HTMLInputElement>(null);
  const messageNodeMap = useRef<Record<string, HTMLDivElement | null>>({});

  const currentUser = state.humans.find((h) => h.isCurrentUser)!;
  const activeConv =
    state.conversations.find((c) => c.id === state.activeConversationId) || state.conversations[0];
  const activeMessages = state.messages[activeConv?.id || ''] || [];

  const convCompanions = useMemo(() => {
    if (!activeConv) return [];
    return state.companions.filter((c) => activeConv.memberCompanionIds.includes(c.id));
  }, [activeConv, state.companions]);

  const filteredConversations = useMemo(() => {
    return [...state.conversations]
      .filter((c) => (convFilter === 'all' ? true : c.type === convFilter))
      .filter((c) => {
        if (!searchQuery.trim()) return true;
        const q = searchQuery.trim().toLowerCase();
        if (c.title.toLowerCase().includes(q) || c.subtitle.toLowerCase().includes(q)) return true;
        const msgs = state.messages[c.id] || [];
        return msgs.some((m) => !m.recalled && m.content.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime();
      });
  }, [state.conversations, state.messages, convFilter, searchQuery]);

  const favoriteMessages = useMemo(() => {
    const out: Array<{ convId: string; convTitle: string; message: Message }> = [];
    for (const conv of state.conversations) {
      const msgs = state.messages[conv.id] || [];
      for (const m of msgs) {
        if (m.favorited && !m.recalled) {
          out.push({ convId: conv.id, convTitle: conv.title, message: m });
        }
      }
    }
    return out.sort(
      (a, b) => new Date(b.message.createdAt).getTime() - new Date(a.message.createdAt).getTime()
    );
  }, [state.conversations, state.messages]);

  const mentionCandidates = useMemo(() => {
    const q = mentionQuery.trim().toLowerCase();
    return convCompanions.filter(
      (c) => !q || c.name.toLowerCase().includes(q) || c.ownerName.toLowerCase().includes(q)
    );
  }, [convCompanions, mentionQuery]);

  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeMessages.length, thinkingCompanion, activeConv?.id]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 2600);
  };

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (activeConv?.type === 'group') {
      const match = value.match(/@([^\s@]*)$/);
      if (match) {
        setMentionOpen(true);
        setMentionQuery(match[1]);
        setMentionIdx(0);
      } else {
        setMentionOpen(false);
        setMentionQuery('');
      }
    }
  };

  const insertMention = (companion: Companion) => {
    const replaced = draft.match(/@([^\s@]*)$/)
      ? draft.replace(/@([^\s@]*)$/, `@${companion.name} `)
      : `${draft}${draft && !draft.endsWith(' ') ? ' ' : ''}@${companion.name} `;
    setDraft(replaced);
    setMentionOpen(false);
    setMentionQuery('');
    inputRef.current?.focus();
  };

  const checkAccessAndQuota = (
    comp: Companion,
    isGroup: boolean
  ): { ok: true } | { ok: false; reason: string; outcome: 'blocked_permission' | 'blocked_quota' } => {
    if (isGroup && !comp.isMine && comp.quota.mentionPermission === 'owner_only') {
      return {
        ok: false,
        outcome: 'blocked_permission',
        reason: `无法调用「${comp.name}」：主人 ${comp.ownerName} 将其授权设为「仅主人自己可 @」。`,
      };
    }
    if (comp.quota.usedToday >= comp.quota.dailyLimit) {
      return {
        ok: false,
        outcome: 'blocked_quota',
        reason: `无法调用「${comp.name}」：今日调用次数已达主人上限（${comp.quota.usedToday}/${comp.quota.dailyLimit}）。`,
      };
    }
    return { ok: true };
  };

  const fileRef = useRef<HTMLInputElement | null>(null);
  const [busyUpload, setBusyUpload] = useState(false);
  const [recording, setRecording] = useState(false);
  const recRef = useRef<{ mr: MediaRecorder | null; chunks: Blob[]; stream: MediaStream | null; t0: number }>({
    mr: null,
    chunks: [],
    stream: null,
    t0: 0,
  });

  const sendMediaMessage = (kind: 'image' | 'voice', media: MessageMedia) => {
    if (!activeConv) return;
    const msg: Message = {
      id: `msg-${Date.now()}`,
      conversationId: activeConv.id,
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderType: 'human',
      content: kind === 'image' ? '[图片]' : '[语音]',
      kind,
      media,
      createdAt: new Date().toISOString(),
    };
    dispatch({ type: 'ADD_MESSAGE', conversationId: activeConv.id, message: msg });
  };

  const pickImage = async (file: File) => {
    if (busyUpload) return;
    setBusyUpload(true);
    try {
      const gif = /gif/i.test(file.type || '');
      const shrunk = gif ? { blob: file, w: 0, h: 0 } : await shrinkImage(file, 1600);
      if (shrunk.blob.size > 2 * 1024 * 1024) throw new Error('这张图太大，压不进 2MB');
      const up = await uploadBlob(shrunk.blob, { name: file.name, w: shrunk.w, h: shrunk.h });
      sendMediaMessage('image', { id: up.id, mime: up.mime, bytes: up.bytes, w: shrunk.w, h: shrunk.h, dur: 0, name: file.name });
    } catch (e) {
      showToast(e instanceof Error ? e.message : '图片发不出去');
    } finally {
      setBusyUpload(false);
    }
  };

  const toggleRecord = async () => {
    if (!recording) {
      if (!navigator.mediaDevices || typeof MediaRecorder === 'undefined') {
        showToast('这个设备不支持录音');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mr = new MediaRecorder(stream);
        const rec = { mr, chunks: [] as Blob[], stream, t0: Date.now() };
        mr.ondataavailable = (ev) => {
          if (ev.data && ev.data.size) rec.chunks.push(ev.data);
        };
        mr.start();
        recRef.current = rec;
        setRecording(true);
      } catch {
        showToast('拿不到麦克风权限');
      }
      return;
    }
    const rec = recRef.current;
    setRecording(false);
    if (!rec.mr) return;
    const dur = (Date.now() - rec.t0) / 1000;
    const blob = await new Promise<Blob | null>((resolve) => {
      rec.mr!.onstop = () => {
        rec.stream?.getTracks().forEach((t) => t.stop());
        const type = (rec.mr!.mimeType || 'audio/webm').split(';')[0];
        const out = new Blob(rec.chunks, { type });
        resolve(dur < 0.7 || out.size < 800 ? null : out);
      };
      rec.mr!.stop();
    });
    recRef.current = { mr: null, chunks: [], stream: null, t0: 0 };
    if (!blob) {
      showToast('太短了，多说一会儿');
      return;
    }
    try {
      setBusyUpload(true);
      const up = await uploadBlob(blob, { name: 'voice', dur });
      sendMediaMessage('voice', { id: up.id, mime: up.mime, bytes: up.bytes, w: 0, h: 0, dur });
    } catch (e) {
      showToast(e instanceof Error ? e.message : '语音发不出去');
    } finally {
      setBusyUpload(false);
    }
  };

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || !activeConv || thinkingCompanion) return;

    // 1. Local moderation hook check
    if (state.moderation.enabled) {
      const matched = state.moderation.blockedWords.find((w) => w.trim() && text.includes(w.trim()));
      if (matched && state.moderation.blockOnMatch) {
        dispatch({
          type: 'ADD_AUDIT',
          entry: {
            id: `aud-${Date.now()}`,
            timestamp: new Date().toISOString(),
            companionId: 'system',
            companionName: '审核钩子',
            ownerName: '系统',
            triggeredBy: currentUser.name,
            conversationTitle: activeConv.title,
            outcome: 'blocked_moderation',
            detail: `本地审核拦截命中词条「${matched}」`,
          },
        });
        showToast(`内容触发本地审核规则（${matched}），已阻止发送并写入审计日志`);
        return;
      }
    }

    const now = new Date().toISOString();
    const userMsg: Message = {
      id: `msg-${Date.now()}`,
      conversationId: activeConv.id,
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderType: 'human',
      content: text,
      createdAt: now,
      replyToId: replyTo?.id,
    };

    dispatch({ type: 'ADD_MESSAGE', conversationId: activeConv.id, message: userMsg });
    setDraft('');
    setReplyTo(null);
    setMentionOpen(false);

    // 接了真后端：消息由 /api/send 落库，回复走 WebSocket，本地不再模拟。
    if (isReal()) return;

    // Auto-capture "提醒我..." phrases into Reminders list (aistar Batch A4)
    const remindMatch = text.match(/提醒我(.{2,40})/);
    if (remindMatch) {
      const cleanTask = remindMatch[1].replace(/[。！？.!?]+$/, '').trim();
      if (cleanTask) {
        dispatch({
          type: 'ADD_REMINDER',
          text: cleanTask,
          dueLabel: '对话自动识别',
          companionId: myCompanion.id,
          companionName: myCompanion.name,
        });
        showToast(`已自动加入提醒待办：「${cleanTask}」`);
      }
    }

    // 2. Determine which AI companions should respond
    let targets: Companion[] = [];
    if (activeConv.type === 'dm') {
      targets = convCompanions.slice(0, 1);
    } else {
      targets = convCompanions.filter((c) => text.includes(`@${c.name}`));
    }

    if (targets.length === 0) {
      return;
    }

    const updatedHistory = [...activeMessages, userMsg];

    for (const comp of targets) {
      const gate = checkAccessAndQuota(comp, activeConv.type === 'group');
      if (!gate.ok) {
        dispatch({
          type: 'ADD_AUDIT',
          entry: {
            id: `aud-${Date.now()}-${comp.id}`,
            timestamp: new Date().toISOString(),
            companionId: comp.id,
            companionName: comp.name,
            ownerName: comp.ownerName,
            triggeredBy: currentUser.name,
            conversationTitle: activeConv.title,
            outcome: gate.outcome,
            detail: gate.reason,
          },
        });
        dispatch({
          type: 'ADD_MESSAGE',
          conversationId: activeConv.id,
          message: {
            id: `sys-block-${Date.now()}-${comp.id}`,
            conversationId: activeConv.id,
            senderId: 'sys',
            senderName: '权限与配额防火墙',
            senderType: 'system',
            content: gate.reason,
            createdAt: new Date().toISOString(),
          },
        });
        continue;
      }

      setThinkingCompanion(comp.name);
      try {
        const compMemories = state.memories.filter((m) => m.companionId === comp.id);
        const result = await sendCompanionChat({
          conversationType: activeConv.type,
          conversationTitle: activeConv.title,
          companion: comp,
          memories: compMemories,
          history: updatedHistory,
          userMessage: text,
          senderName: currentUser.name,
        });

        const aiMsg: Message = {
          id: `msg-ai-${Date.now()}-${comp.id}`,
          conversationId: activeConv.id,
          senderId: comp.id,
          senderName: comp.name,
          senderType: 'ai',
          ownerName: comp.ownerName,
          companionId: comp.id,
          content: result.reply,
          createdAt: new Date().toISOString(),
          usage: {
            ...result.usage,
            latencyMs: result.latencyMs,
            filteredPrivateCount:
              activeConv.type === 'group'
                ? compMemories.filter((m) => m.privacy === 'private').length
                : 0,
          },
        };

        updatedHistory.push(aiMsg);
        dispatch({ type: 'ADD_MESSAGE', conversationId: activeConv.id, message: aiMsg });
        dispatch({
          type: 'INCREMENT_USAGE',
          companionId: comp.id,
          tokens: result.usage.totalTokens,
          rmb: result.usage.estimatedRmb,
        });
        dispatch({
          type: 'ADD_AUDIT',
          entry: {
            id: `aud-${Date.now()}-${comp.id}`,
            timestamp: new Date().toISOString(),
            companionId: comp.id,
            companionName: comp.name,
            ownerName: comp.ownerName,
            triggeredBy: currentUser.name,
            conversationTitle: activeConv.title,
            outcome: 'allowed',
            detail:
              activeConv.type === 'group'
                ? `群内调用通过 · 物理屏蔽 ${compMemories.filter((m) => m.privacy === 'private').length} 条私密记忆`
                : '私聊陪伴响应 · 完整记忆上下文',
            tokens: result.usage.totalTokens,
            estimatedRmb: result.usage.estimatedRmb,
          },
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : '回复生成失败';
        dispatch({
          type: 'ADD_MESSAGE',
          conversationId: activeConv.id,
          message: {
            id: `sys-err-${Date.now()}`,
            conversationId: activeConv.id,
            senderId: 'sys',
            senderName: '系统提示',
            senderType: 'system',
            content: `${comp.name} 暂时未能回应：${message}`,
            createdAt: new Date().toISOString(),
          },
        });
      } finally {
        setThinkingCompanion(null);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionOpen && mentionCandidates.length > 0) {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setMentionIdx((i) => (i + 1) % mentionCandidates.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setMentionIdx((i) => (i - 1 + mentionCandidates.length) % mentionCandidates.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        insertMention(mentionCandidates[mentionIdx]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionOpen(false);
        return;
      }
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSend();
    }
  };

  const canEditMessage = (msg: Message) => {
    if (msg.senderId !== currentUser.id || msg.recalled) return false;
    return Date.now() - new Date(msg.createdAt).getTime() <= 120_000;
  };

  const groupConv = activeConv && activeConv.type === 'group' ? activeConv : null;
  const groupMembers = useMemo(() => {
    if (!groupConv) return [] as Array<{ id: string; name: string; isAi: boolean; owner: string }>;
    const out: Array<{ id: string; name: string; isAi: boolean; owner: string }> = [];
    for (const id of groupConv.memberHumanIds || []) {
      const h = state.humans.find((x) => x.id === id);
      if (h) out.push({ id: h.id, name: h.name, isAi: false, owner: '' });
    }
    for (const id of groupConv.memberCompanionIds || []) {
      const c = state.companions.find((x) => x.id === id);
      if (c) out.push({ id: c.id, name: c.name, isAi: true, owner: c.ownerName });
    }
    return out;
  }, [groupConv, state.humans, state.companions]);
  const iAmGroupAdmin = Boolean(groupConv && groupConv.creatorId === currentUser.id);
  const inviteCandidates = useMemo(() => {
    const inH = new Set(groupConv ? groupConv.memberHumanIds : []);
    const inA = new Set(groupConv ? groupConv.memberCompanionIds : []);
    const ais = state.companions
      .filter((c) => !inA.has(c.id))
      .map((c) => ({ id: c.id, name: c.name, kind: 'AI' }));
    const hs = state.humans
      .filter((h) => !inH.has(h.id) && !h.isCurrentUser)
      .map((h) => ({ id: h.id, name: h.name, kind: '人' }));
    return ais.concat(hs).slice(0, 40);
  }, [groupConv, state.humans, state.companions]);

  const groupCall = async (path: string, body: Record<string, unknown>, ok: string) => {
    setBusyAction(true);
    try {
      await api(path, body);
      await refresh();
      showToast(ok);
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : '操作没成');
      return false;
    } finally {
      setBusyAction(false);
    }
  };

  const doForward = async (toConv: string) => {
    if (!forwardMsg || !activeConv) return;
    const ok = await groupCall('/api/msg/forward', { fromConv: activeConv.id, toConv, msgId: forwardMsg.id }, '转发过去了');
    if (ok) setForwardMsg(null);
  };

  const doReport = async () => {
    if (!reportMsg || !activeConv) return;
    const ok = await groupCall('/api/report', { convId: activeConv.id, msgId: reportMsg.id, reason: reportReason.trim() }, '举报收到了，我们会看');
    if (ok) {
      setReportMsg(null);
      setReportReason('');
    }
  };

  const startCallWith = (mode: 'audio' | 'video') => {
    if (!activeConv) return;
    const others = activeConv.memberHumanIds.filter((id) => id !== currentUser.id);
    if (!others.length) return showToast('这里没有可以通话的人');
    const peer = others[0];
    const name = state.humans.find((h) => h.id === peer)?.name || '对方';
    if (others.length > 1) showToast('群聊里先只打给「' + name + '」');
    requestCall({ convId: activeConv.id, peer, peerName: name, mode });
  };

  const doDraw = async () => {
    if (!activeConv) return;
    const prompt = drawPrompt.trim();
    if (!prompt) return showToast('要画什么');
    setDrawBusy(true);
    try {
      const r = await api<{ ok: boolean; credits: number; price: number }>('/api/draw', {
        convId: activeConv.id,
        prompt,
      });
      setDrawOpen(false);
      setDrawPrompt('');
      showToast('画好了（扣 ¥' + Number(r.price).toFixed(2) + '，剩 ¥' + Number(r.credits).toFixed(2) + '）');
      await refresh();
    } catch (e) {
      showToast(e instanceof Error ? e.message : '画不出来');
    } finally {
      setDrawBusy(false);
    }
  };

  const doSchedule = async () => {
    if (!activeConv || !schedText.trim()) return;
    const at = new Date(schedAt).getTime();
    if (!isFinite(at)) {
      showToast('先选个时间');
      return;
    }
    const ok = await groupCall('/api/sched', { convId: activeConv.id, text: schedText.trim(), at }, '定时消息排上了');
    if (ok) {
      setSchedOpen(false);
      setSchedText('');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGroupName.trim() || selectedGroupAis.length === 0) return;
    if (isReal()) {
      setBusyAction(true);
      try {
        const r = await api<{ conv: { id: string }; pending: string[] }>('/api/conv/group', {
          title: newGroupName.trim(),
          members: selectedGroupAis,
        });
        setNewGroupName('');
        setNewGroupOpen(false);
        await refresh();
        dispatch({ type: 'SELECT_CONVERSATION', conversationId: r.conv.id });
        setMobileShowChat(true);
        showToast(r.pending && r.pending.length ? '群建好了，有 ' + r.pending.length + ' 个 AI 要等主人同意' : '群建好了');
      } catch (err) {
        showToast(err instanceof Error ? err.message : '建群没成');
      } finally {
        setBusyAction(false);
      }
      return;
    }
    dispatch({
      type: 'CREATE_GROUP',
      title: newGroupName.trim(),
      companionIds: selectedGroupAis,
    });
    setNewGroupName('');
    setNewGroupOpen(false);
    setMobileShowChat(true);
    showToast('已创建新的多 AI 混居群聊');
  };

  const myCompanion = state.companions.find((c) => c.isMine)!;
  const myMemories = state.memories.filter((m) => m.companionId === myCompanion.id);
  const groupVisibleMemories = myMemories.filter((m) => m.privacy !== 'private');
  const shieldedPrivateMemories = myMemories.filter((m) => m.privacy === 'private');

  const inChatMatches = useMemo(() => {
    const q = inChatQuery.trim().toLowerCase();
    if (!q) return [];
    return activeMessages
      .filter((m) => !m.recalled && m.content.toLowerCase().includes(q))
      .map((m) => m.id);
  }, [activeMessages, inChatQuery]);

  const activeMatchMessageId =
    inChatMatches.length > 0 ? inChatMatches[inChatMatchIdx % inChatMatches.length] : null;

  useEffect(() => {
    setInChatMatchIdx(0);
  }, [inChatQuery, activeConv?.id]);

  useEffect(() => {
    if (activeMatchMessageId) {
      messageNodeMap.current[activeMatchMessageId]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeMatchMessageId]);

  useEffect(() => {
    const handleDesktopKeys = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key === '\\') {
        e.preventDefault();
        setInspectorOpen((v) => !v);
      } else if (mod && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setInChatSearchOpen(true);
        window.setTimeout(() => inChatInputRef.current?.focus(), 20);
      } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        if (filteredConversations.length <= 1) return;
        e.preventDefault();
        const currIdx = filteredConversations.findIndex((c) => c.id === activeConv?.id);
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx =
          (currIdx + delta + filteredConversations.length) % filteredConversations.length;
        dispatch({
          type: 'SELECT_CONVERSATION',
          conversationId: filteredConversations[nextIdx].id,
        });
      }
    };
    window.addEventListener('keydown', handleDesktopKeys);
    return () => window.removeEventListener('keydown', handleDesktopKeys);
  }, [filteredConversations, activeConv?.id, dispatch]);

  const startPaneResize = (pane: 'list' | 'inspector', e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = pane === 'list' ? listWidth : inspectorWidth;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';

    const onMove = (moveEvt: MouseEvent) => {
      const dx = moveEvt.clientX - startX;
      if (pane === 'list') {
        setListWidth(Math.max(240, Math.min(420, startW + dx)));
      } else {
        setInspectorWidth(Math.max(280, Math.min(440, startW - dx)));
      }
    };
    const onUp = () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleExportTranscript = () => {
    if (!activeConv) return;
    const lines = [
      `# AI 星球会话导出：${activeConv.title}`,
      `> 导出时间：${new Date().toLocaleString('zh-CN', { hour12: false })} · ${activeConv.subtitle}`,
      '',
      ...activeMessages
        .filter((m) => !m.recalled)
        .map((m) => {
          const who =
            m.senderType === 'ai'
              ? `${m.senderName}（${m.ownerName}的 AI · AI 生成）`
              : m.senderName;
          return `- **[${formatTime(m.createdAt)}] ${who}**：${m.content}`;
        }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aistar-${activeConv.title}-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`已导出「${activeConv.title}」Markdown 对话记录`);
  };

  const cycleThemeMobile = () => {
    const idx = THEME_PRESETS.findIndex((t) => t.id === state.theme);
    const next = THEME_PRESETS[(idx + 1) % THEME_PRESETS.length];
    dispatch({ type: 'SET_THEME', theme: next.id });
    showToast(`已切换至「${next.name}」主题`);
  };

  return (
    <div
      className="flex-1 flex min-w-0 h-full overflow-hidden pb-14 md:pb-0"
      style={
        {
          '--list-w': `${listWidth}px`,
          '--inspector-w': `${inspectorWidth}px`,
        } as React.CSSProperties
      }
    >
      {/* Column 1: Conversation List (Resizable on desktop / full mobile when list active) */}
      <section
        aria-label="会话列表"
        className={`${
          mobileShowChat ? 'hidden md:flex' : 'flex'
        } flex-col w-full md:w-[var(--list-w)] shrink-0 border-r border-[var(--border-hairline)] bg-[var(--surface-list)] theme-transition min-h-0`}
      >
        <header className="h-14 px-4 flex items-center justify-between border-b border-[var(--border-hairline)] shrink-0">
          <h1 className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)] whitespace-nowrap">
            AI 星球
          </h1>
          <div className="flex items-center gap-1.5">
            {onOpenLauncher && (
              <button
                type="button"
                onClick={onOpenLauncher}
                title="查看并下载新版 Windows 安卓模拟器启动器 aistar.bat"
                className="md:hidden h-8 px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-medium bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>安卓启动器</span>
              </button>
            )}
            <button
              type="button"
              onClick={cycleThemeMobile}
              title="切换主题预设"
              className="md:hidden w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
            >
              <Palette className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (isReal()) setSelectedGroupAis([myCompanion.id]);
                setNewGroupOpen(true);
              }}
              title="新建多 AI 混居群"
              className="h-8 px-2.5 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)] bg-[var(--surface-elevated)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              建群
            </button>
          </div>
        </header>

        {/* Search + Segmented Filter */}
        <div className="p-3 space-y-2.5 border-b border-[var(--border-hairline)] shrink-0">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索会话、AI 或聊天记录…"
              className="w-full h-9 pl-8 pr-3 rounded-lg text-xs bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[var(--surface-chat)] border border-[var(--border-hairline)]">
            {[
              { id: 'all', label: '全部' },
              { id: 'group', label: '混居群' },
              { id: 'dm', label: '私聊' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setConvFilter(tab.id as 'all' | 'dm' | 'group')}
                className={`h-7 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  convFilter === tab.id
                    ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Conversations Scroll List */}
        <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
          {filteredConversations.length === 0 ? (
            <div className="p-8 text-center text-xs text-[var(--text-muted)]">
              没有匹配的会话，尝试清空关键词或新建一个混居群。
            </div>
          ) : (
            filteredConversations.map((conv) => {
              const selected = conv.id === activeConv?.id;
              const msgs = state.messages[conv.id] || [];
              const q = searchQuery.trim().toLowerCase();
              const matchedMsg = q
                ? [...msgs].reverse().find((m) => !m.recalled && m.content.toLowerCase().includes(q))
                : undefined;
              const lastMsg = matchedMsg || msgs[msgs.length - 1];
              const primaryAi = state.companions.find((c) => c.id === conv.memberCompanionIds[0]);

              return (
                <div
                  key={conv.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    dispatch({ type: 'SELECT_CONVERSATION', conversationId: conv.id });
                    setMobileShowChat(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      dispatch({ type: 'SELECT_CONVERSATION', conversationId: conv.id });
                      setMobileShowChat(true);
                    }
                  }}
                  className={`group w-full px-3.5 py-3 flex items-start gap-3 cursor-pointer transition-colors ${
                    selected
                      ? 'bg-[var(--accent-soft)]'
                      : 'hover:bg-[var(--surface-elevated)]/60'
                  }`}
                >
                  <Avatar
                    src={primaryAi?.avatar}
                    alt={conv.title}
                    fallbackText={conv.title}
                    size="md"
                    isAi={conv.type === 'dm'}
                    scaleCrop={primaryAi?.avatarScale}
                    accentColor={primaryAi?.accentColor}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {conv.title}
                      </span>
                      <span className="text-[11px] font-mono-num text-[var(--text-muted)] shrink-0">
                        {formatTime(conv.lastActiveAt)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--text-secondary)] truncate">
                      {lastMsg
                        ? `${lastMsg.senderType === 'system' ? '' : `${lastMsg.senderName}: `}${lastMsg.content}`
                        : conv.subtitle}
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                      <span className="truncate">
                        {conv.type === 'group'
                          ? `${conv.memberHumanIds.length} 人 · ${conv.memberCompanionIds.length} AI`
                          : '1v1 私聊陪伴'}
                        {conv.pinned ? ' · 已置顶' : ''}
                        {conv.muted ? ' · 免打扰' : ''}
                      </span>
                      <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            dispatch({ type: 'TOGGLE_PIN', conversationId: conv.id });
                          }}
                          title={conv.pinned ? '取消置顶' : '置顶会话'}
                          className="p-1 rounded hover:bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            dispatch({ type: 'TOGGLE_MUTE', conversationId: conv.id });
                          }}
                          title={conv.muted ? '开启提醒' : '免打扰'}
                          className="p-1 rounded hover:bg-[var(--surface-elevated)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <BellOff className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Quiet Monthly Usage Summary */}
        <div className="px-4 py-2.5 border-t border-[var(--border-hairline)] flex items-center justify-between text-[11px] text-[var(--text-muted)] shrink-0">
          <span>本月估算用量</span>
          <span className="font-mono-num text-[var(--text-secondary)]">
            {state.monthlyTokens.toLocaleString()} tok · ¥{state.monthlyRmb.toFixed(4)}
          </span>
        </div>
      </section>

      {/* Desktop Drag Resize Handle (List <-> Chat) */}
      <div
        role="separator"
        aria-orientation="vertical"
        title="拖拽调整列表宽度（双击恢复默认）"
        onMouseDown={(e) => startPaneResize('list', e)}
        onDoubleClick={() => setListWidth(296)}
        className="hidden md:block w-1 -ml-[2px] -mr-[2px] cursor-col-resize hover:bg-[var(--accent)]/40 active:bg-[var(--accent)]/60 transition-colors z-20 shrink-0"
      />

      {/* Column 2: Active Conversation Canvas */}
      <main
        className={`${
          mobileShowChat ? 'flex' : 'hidden md:flex'
        } flex-1 flex-col min-w-0 min-h-0 relative bg-[var(--surface-chat)] theme-transition`}
        style={{ backgroundImage: 'var(--ambient-glow)' }}
      >
        {/* Chat Top Bar (56px) */}
        <header className="h-14 px-4 md:px-6 flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] bg-[var(--surface-list)]/75 backdrop-blur-md shrink-0 z-10">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileShowChat(false)}
              aria-label="返回会话列表"
              className="md:hidden w-10 h-10 -ml-2 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--surface-elevated)]"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h2 className="text-[15px] font-semibold text-[var(--text-primary)] truncate">
                {activeConv?.title}
              </h2>
              <div className="text-xs text-[var(--text-muted)] truncate flex items-center gap-1.5">
                <span>{activeConv?.subtitle}</span>
                {activeConv?.type === 'group' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[var(--ai-accent)]">私密记忆已隔离</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setInChatSearchOpen((v) => !v);
                if (!inChatSearchOpen) {
                  window.setTimeout(() => inChatInputRef.current?.focus(), 20);
                }
              }}
              title="在会话内查找消息 (⌘F)"
              className={`hidden sm:flex w-9 h-9 rounded-lg items-center justify-center transition-colors ${
                inChatSearchOpen
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]'
              }`}
            >
              <Search className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setCompactMode((v) => !v)}
              title={compactMode ? '切换为舒适间距' : '切换为桌面紧凑模式'}
              className={`hidden md:flex w-9 h-9 rounded-lg items-center justify-center transition-colors ${
                compactMode
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]'
              }`}
            >
              <AlignJustify className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleExportTranscript}
              title="导出当前会话为 Markdown"
              className="hidden sm:flex w-9 h-9 rounded-lg items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors"
            >
              <Download className="w-4 h-4" />
            </button>

            {onOpenLauncher && (
              <button
                type="button"
                onClick={onOpenLauncher}
                title="查看并下载新版 Windows 启动器 aistar.bat"
                className="h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Monitor className="w-3.5 h-3.5" />
                <span>启动器 v2.2</span>
              </button>
            )}

            <button
              type="button"
              title="语音通话"
              onClick={() => startCallWith('audio')}
              className="h-9 w-9 rounded-lg inline-flex items-center justify-center shrink-0 border bg-[var(--surface-elevated)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)] transition-colors"
            >
              <Phone className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title="视频通话"
              onClick={() => startCallWith('video')}
              className="h-9 w-9 rounded-lg inline-flex items-center justify-center shrink-0 border bg-[var(--surface-elevated)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)] transition-colors"
            >
              <Video className="w-3.5 h-3.5" />
            </button>

            {activeConv?.type === 'group' && (
              <button
                type="button"
                onClick={() => {
                  setAnnounceDraft(activeConv.announceText || '');
                  setGroupPanelOpen(true);
                }}
                title="群管理：公告、邀请、移人"
                className="h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium border bg-[var(--surface-elevated)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)] transition-colors whitespace-nowrap shrink-0"
              >
                <Users className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">群管理</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setInspectorOpen((v) => !v)}
              title="展开或收起上下文检查抽屉 (⌘\\)"
              className={`h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                inspectorOpen
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-transparent'
                  : 'bg-[var(--surface-elevated)] text-[var(--text-secondary)] border-[var(--border-hairline)] hover:text-[var(--text-primary)]'
              }`}
            >
              <PanelRight className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">上下文与隐私</span>
            </button>
          </div>
        </header>

        {/* Desktop In-Chat Search Strip (Cmd+F) */}
        {inChatSearchOpen && (
          <div className="px-4 md:px-6 py-2 border-b border-[var(--border-hairline)] bg-[var(--surface-list)]/90 flex items-center gap-2 shrink-0 z-10">
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
            <input
              ref={inChatInputRef}
              type="text"
              value={inChatQuery}
              onChange={(e) => setInChatQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setInChatSearchOpen(false);
                  setInChatQuery('');
                } else if (e.key === 'Enter' && inChatMatches.length > 0) {
                  setInChatMatchIdx((i) => (i + 1) % inChatMatches.length);
                }
              }}
              placeholder="在当前会话中搜索消息内容…"
              className="flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
            />
            {inChatQuery.trim() && (
              <span className="text-[11px] font-mono-num text-[var(--text-muted)] whitespace-nowrap">
                {inChatMatches.length > 0
                  ? `${(inChatMatchIdx % inChatMatches.length) + 1} / ${inChatMatches.length}`
                  : '0 条匹配'}
              </span>
            )}
            <button
              type="button"
              disabled={inChatMatches.length === 0}
              onClick={() =>
                setInChatMatchIdx((i) => (i - 1 + inChatMatches.length) % inChatMatches.length)
              }
              aria-label="上一条匹配"
              className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={inChatMatches.length === 0}
              onClick={() => setInChatMatchIdx((i) => (i + 1) % inChatMatches.length)}
              aria-label="下一条匹配"
              className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-30"
            >
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setInChatSearchOpen(false);
                setInChatQuery('');
              }}
              aria-label="关闭查找"
              className="p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Message Feed */}
        <div
          className={`flex-1 overflow-y-auto px-4 md:px-6 ${
            compactMode ? 'py-3 space-y-2.5' : 'py-5 space-y-5'
          }`}
        >
          {activeMessages.map((msg, idx) => {
            const prevMsg = idx > 0 ? activeMessages[idx - 1] : null;
            const currentDay = formatDayLabel(msg.createdAt);
            const prevDay = prevMsg ? formatDayLabel(prevMsg.createdAt) : null;
            const showDayDivider = Boolean(currentDay && currentDay !== prevDay);

            if (msg.senderType === 'system') {
              return (
                <div key={msg.id} className="space-y-4">
                  {showDayDivider && (
                    <div className="flex items-center justify-center">
                      <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
                        {currentDay}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-center">
                    <div className="max-w-xl px-3.5 py-1.5 rounded-lg bg-[var(--surface-elevated)]/80 border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] text-center leading-relaxed">
                      {msg.content}
                    </div>
                  </div>
                </div>
              );
            }

            const isSelf = msg.senderId === currentUser.id;
            const isAi = msg.senderType === 'ai';
            const comp = isAi ? state.companions.find((c) => c.id === msg.companionId) : undefined;
            const human = !isAi ? state.humans.find((h) => h.id === msg.senderId) : undefined;
            const quotedMsg = msg.replyToId
              ? activeMessages.find((m) => m.id === msg.replyToId)
              : undefined;

            return (
              <React.Fragment key={msg.id}>
                {showDayDivider && (
                  <div className="flex items-center justify-center">
                    <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
                      {currentDay}
                    </span>
                  </div>
                )}
                <div
                  ref={(el) => {
                    messageNodeMap.current[msg.id] = el;
                  }}
                  className={`group flex items-start gap-3 max-w-3xl rounded-2xl transition-colors ${
                    isSelf ? 'ml-auto flex-row-reverse' : ''
                  } ${
                    activeMatchMessageId === msg.id
                      ? 'ring-1 ring-[var(--accent)] bg-[var(--accent-soft)]/50 p-1.5 -m-1.5'
                      : ''
                  }`}
                >
                <Avatar
                  src={isAi ? comp?.avatar : human?.avatar}
                  alt={msg.senderName}
                  fallbackText={msg.senderName}
                  size="sm"
                  isAi={isAi}
                  scaleCrop={comp?.avatarScale}
                  accentColor={comp?.accentColor}
                />

                <div className={`flex flex-col min-w-0 max-w-[82%] ${isSelf ? 'items-end' : 'items-start'}`}>
                  {/* Clean Unboxed Metadata Line (Zero-Pill Rule) */}
                  <div
                    className={`flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)] mb-1 ${
                      isSelf ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    <span className="font-medium text-[var(--text-secondary)]">{msg.senderName}</span>
                    {isAi && msg.ownerName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{msg.ownerName}的 AI</span>
                      </>
                    )}
                    {isAi && state.moderation.showAiWatermark && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[var(--ai-accent)]">AI 生成</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{formatTime(msg.createdAt)}</span>
                    {msg.editedAt && !msg.recalled && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>已编辑</span>
                      </>
                    )}
                    {msg.favorited && !msg.recalled && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[var(--accent)]">已收藏</span>
                      </>
                    )}
                  </div>

                  {/* Quoted message preview */}
                  {quotedMsg && !msg.recalled && (
                    <div className="mb-1.5 px-2.5 py-1 rounded-lg bg-[var(--surface-elevated)]/70 border border-[var(--border-hairline)] text-[11px] text-[var(--text-muted)] max-w-full truncate">
                      回复 {quotedMsg.senderName}：{quotedMsg.content}
                    </div>
                  )}

                  {/* Message Bubble */}
                  {editingId === msg.id ? (
                    <div className="w-full min-w-[240px] p-2.5 rounded-2xl bg-[var(--surface-elevated)] border border-[var(--accent)] space-y-2">
                      <textarea
                        value={editingText}
                        onChange={(e) => setEditingText(e.target.value)}
                        rows={2}
                        className="w-full text-sm bg-transparent text-[var(--text-primary)] focus:outline-none resize-none"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-2.5 py-1 text-xs rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-list)]"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (editingText.trim()) {
                              dispatch({
                                type: 'EDIT_MESSAGE',
                                conversationId: activeConv.id,
                                messageId: msg.id,
                                content: editingText.trim(),
                              });
                              showToast('消息已更新');
                            }
                            setEditingId(null);
                          }}
                          className="px-2.5 py-1 text-xs font-medium rounded-lg bg-[var(--accent)] text-white"
                        >
                          保存
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`px-4 py-2.5 rounded-2xl text-[15px] leading-[1.6] whitespace-pre-wrap break-words border ${
                        msg.recalled
                          ? 'bg-transparent border-[var(--border-hairline)] text-[var(--text-muted)] italic text-xs'
                          : isSelf
                          ? 'bg-[var(--surface-bubble-self)] text-white border-transparent rounded-tr-sm'
                          : isAi
                          ? 'bg-[var(--surface-bubble-ai)] text-[var(--text-primary)] border-[var(--border-hairline)] rounded-tl-sm'
                          : 'bg-[var(--surface-bubble-other)] text-[var(--text-primary)] border-[var(--border-hairline)] rounded-tl-sm'
                      }`}
                    >
                      {msg.kind === 'image' && msg.media ? (
                        <img
                          src={fileUrl(msg.media.id)}
                          alt={msg.media.name || '图片'}
                          onClick={() => window.open(fileUrl(msg.media!.id), '_blank')}
                          className="max-w-[240px] max-h-[280px] rounded-xl object-cover cursor-zoom-in"
                        />
                      ) : msg.kind === 'voice' && msg.media ? (
                        <audio controls src={fileUrl(msg.media.id)} className="h-9 max-w-[220px]" />
                      ) : (
                        msg.content
                      )}
                    </div>
                  )}

                  {/* Usage & Privacy Footer for AI Replies (Unboxed Tabular Numerals) */}
                  {isAi && msg.usage && !msg.recalled && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-mono-num text-[var(--text-muted)]">
                      <span>{msg.usage.totalTokens} tokens</span>
                      <span aria-hidden="true">·</span>
                      <span>¥{msg.usage.estimatedRmb.toFixed(5)}</span>
                      {typeof msg.usage.filteredPrivateCount === 'number' &&
                        msg.usage.filteredPrivateCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans text-[var(--ai-accent)]">
                              已屏蔽 {msg.usage.filteredPrivateCount} 条私密记忆
                            </span>
                          </>
                        )}
                    </div>
                  )}

                  {/* Message Hover Actions */}
                  {!msg.recalled && editingId !== msg.id && (
                    <div className="mt-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(msg.content);
                          showToast('已复制消息文本');
                        }}
                        title="复制"
                        className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setReplyTo(msg);
                          inputRef.current?.focus();
                        }}
                        title="引用回复"
                        className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]"
                      >
                        <Reply className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          dispatch({
                            type: 'TOGGLE_FAVORITE',
                            conversationId: activeConv.id,
                            messageId: msg.id,
                          });
                          showToast(msg.favorited ? '已取消收藏' : '已加入收藏');
                        }}
                        title="收藏"
                        className={`p-1.5 rounded-md hover:bg-[var(--surface-elevated)] ${
                          msg.favorited
                            ? 'text-[var(--accent)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <Bookmark className="w-3.5 h-3.5" />
                      </button>
                      {!msg.recalled && (
                        <button
                          type="button"
                          onClick={() => setForwardMsg(msg)}
                          title="转发到别的会话"
                          className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]"
                        >
                          <ForwardIcon className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {msg.senderId !== currentUser.id && !msg.recalled && (
                        <button
                          type="button"
                          onClick={() => { setReportMsg(msg); setReportReason(''); }}
                          title="举报这条"
                          className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]"
                        >
                          <Flag className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {canEditMessage(msg) && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(msg.id);
                            setEditingText(msg.content);
                          }}
                          title="编辑（2 分钟内）"
                          className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)]"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {isSelf && (
                        <button
                          type="button"
                          onClick={() => {
                            dispatch({
                              type: 'RECALL_MESSAGE',
                              conversationId: activeConv.id,
                              messageId: msg.id,
                            });
                            showToast('已撤回消息');
                          }}
                          title="撤回"
                          className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-red-400 hover:bg-[var(--surface-elevated)]"
                        >
                          <Undo2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
              </React.Fragment>
            );
          })}

          {thinkingCompanion && (
            <div className="flex items-center gap-2.5 text-xs text-[var(--text-secondary)] pl-1">
              <span>{thinkingCompanion} 正在结合授权记忆思考回复…</span>
            </div>
          )}
          <div ref={feedEndRef} />
        </div>

        {/* Composer Area */}
        <div className="px-4 md:px-6 pb-4 pt-2 border-t border-[var(--border-hairline)] bg-[var(--surface-list)]/80 backdrop-blur-md shrink-0 relative">
          {/* Anchored @ Mention Picker (Fixes mobile sheet jump bug from original aistar) */}
          {mentionOpen && activeConv?.type === 'group' && (
            <div
              role="listbox"
              aria-label="选择要调用的 AI"
              className="absolute left-4 right-4 md:left-6 md:right-auto md:w-[420px] bottom-[calc(100%+8px)] rounded-2xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] shadow-2xl overflow-hidden z-30"
            >
              <div className="px-3.5 py-2 border-b border-[var(--border-hairline)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                <span>选择本群 AI 伙伴（Enter 确认）</span>
                <button
                  type="button"
                  onClick={() => setMentionOpen(false)}
                  className="p-1 hover:text-[var(--text-primary)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] max-h-60 overflow-y-auto">
                {mentionCandidates.map((comp, idx) => {
                  const gate = checkAccessAndQuota(comp, true);
                  const remaining = Math.max(0, comp.quota.dailyLimit - comp.quota.usedToday);
                  return (
                    <button
                      key={comp.id}
                      type="button"
                      onClick={() => insertMention(comp)}
                      className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                        idx === mentionIdx
                          ? 'bg-[var(--accent-soft)]'
                          : 'hover:bg-[var(--surface-list)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar
                          src={comp.avatar}
                          alt={comp.name}
                          fallbackText={comp.name}
                          size="sm"
                          isAi
                          scaleCrop={comp.avatarScale}
                          accentColor={comp.accentColor}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            @{comp.name}{' '}
                            <span className="font-normal text-[var(--text-muted)]">
                              · {comp.ownerName}的 AI
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
                            <span style={{ color: STATUS_META[comp.status].color }}>
                              {STATUS_META[comp.status].label}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num">
                              余 {remaining}/{comp.quota.dailyLimit} 次
                            </span>
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-[11px] whitespace-nowrap shrink-0 ${
                          gate.ok ? 'text-[var(--ai-accent)]' : 'text-amber-500'
                        }`}
                      >
                        {gate.ok
                          ? '可调用'
                          : gate.outcome === 'blocked_permission'
                          ? '仅主人'
                          : '配额满'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Reply Context Strip */}
          {replyTo && (
            <div className="mb-2 px-3 py-1.5 rounded-lg bg-[var(--surface-elevated)] border border-[var(--border-hairline)] flex items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span className="truncate">
                引用 {replyTo.senderName}：{replyTo.content}
              </span>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Quick @ Mention Triggers for Group Chats */}
          {activeConv?.type === 'group' && (
            <div className="mb-2 flex items-center gap-2 overflow-x-auto pb-0.5">
              <button
                type="button"
                onClick={() => {
                  setMentionOpen((v) => !v);
                  setMentionQuery('');
                  inputRef.current?.focus();
                }}
                className="h-7 px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-medium bg-[var(--surface-elevated)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
              >
                <AtSign className="w-3.5 h-3.5" />
                提及 AI
              </button>
              {convCompanions.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => insertMention(c)}
                  className="h-7 px-2.5 rounded-lg text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors whitespace-nowrap shrink-0"
                >
                  @{c.name}
                  <span className="text-[var(--text-muted)] ml-1">({c.ownerName})</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex items-end gap-2.5">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files && e.target.files[0];
                e.target.value = '';
                if (f) void pickImage(f);
              }}
            />
            <button
              type="button"
              title="发图片"
              onClick={() => fileRef.current?.click()}
              disabled={busyUpload}
              className="h-11 w-11 rounded-xl inline-flex items-center justify-center shrink-0 bg-[var(--surface-elevated)] border border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <ImageIcon className="w-4 h-4" />
            </button>
            <button
              type="button"
              title={recording ? '结束录音，发出去' : '录一条语音' }
              onClick={() => void toggleRecord()}
              disabled={busyUpload}
              className={`h-11 w-11 rounded-xl inline-flex items-center justify-center shrink-0 border disabled:opacity-40 ${
                recording
                  ? 'bg-[var(--accent)] text-white border-transparent animate-pulse'
                  : 'bg-[var(--surface-elevated)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {recording ? <Square className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
            <button
              type="button"
              title="让 AI 画一张（按张扣额度）"
              onClick={() => setDrawOpen(true)}
              className="h-11 w-11 rounded-xl inline-flex items-center justify-center shrink-0 border bg-[var(--surface-elevated)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Sparkles className="w-4 h-4" />
            </button>
            <button
              type="button"
              title="定时发送（最多 30 天内）"
              onClick={() => {
                setSchedText(draft);
                const d = new Date(Date.now() + 10 * 60 * 1000);
                const p = (n: number) => (n < 10 ? '0' + n : String(n));
                setSchedAt(d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()));
                setSchedOpen(true);
              }}
              className="h-11 w-11 rounded-xl inline-flex items-center justify-center shrink-0 border bg-[var(--surface-elevated)] border-[var(--border-hairline)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <CalendarClock className="w-4 h-4" />
            </button>
            <textarea
              ref={inputRef}
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={1}
              placeholder={
                activeConv?.type === 'group'
                  ? '输入消息，键入 @ 选择要回复的 AI 伙伴（可同时 @ 多位）…'
                  : `给「${convCompanions[0]?.name || '风'}」发消息（全部三层记忆可用）…`
              }
              className="flex-1 min-h-[44px] max-h-32 px-3.5 py-2.5 rounded-xl text-sm bg-[var(--surface-elevated)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] resize-none leading-relaxed"
            />
            <button
              type="button"
              onClick={() => void handleSend()}
              disabled={!draft.trim() || Boolean(thinkingCompanion)}
              className="h-11 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">发送</span>
            </button>
          </div>
        </div>
      </main>

      {/* Column 3: Right Context, Reminders & Favorites Drawer (Resizable on desktop / slide-over on <lg) */}
      {inspectorOpen && (
        <>
          <div
            role="separator"
            aria-orientation="vertical"
            title="拖拽调整右侧抽屉宽度（双击恢复默认）"
            onMouseDown={(e) => startPaneResize('inspector', e)}
            onDoubleClick={() => setInspectorWidth(328)}
            className="hidden lg:block w-1 -ml-[2px] -mr-[2px] cursor-col-resize hover:bg-[var(--accent)]/40 active:bg-[var(--accent)]/60 transition-colors z-20 shrink-0"
          />
          <div
            onClick={() => setInspectorOpen(false)}
            className="lg:hidden fixed inset-0 bg-black/50 backdrop-blur-[2px] z-30"
          />
          <aside
            aria-label="当前会话上下文、提醒与收藏"
            className="fixed right-0 top-0 bottom-14 lg:static lg:bottom-auto flex flex-col w-[320px] lg:w-[var(--inspector-w)] max-w-[88vw] shrink-0 border-l border-[var(--border-hairline)] bg-[var(--surface-list)] theme-transition overflow-y-auto z-40 shadow-2xl lg:shadow-none"
          >
            <div className="h-14 px-4 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] shrink-0">
              <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-chat)] border border-[var(--border-hairline)] flex-1">
                {[
                  { id: 'context', label: '隐私配额' },
                  { id: 'reminders', label: `提醒(${state.reminders.filter((r) => !r.done).length})` },
                  { id: 'favorites', label: `收藏(${favoriteMessages.length})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setInspectorTab(t.id as 'context' | 'reminders' | 'favorites')}
                    className={`flex-1 h-7 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                      inspectorTab === t.id
                        ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setInspectorOpen(false)}
                aria-label="关闭抽屉"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {inspectorTab === 'context' && (
              <div className="p-5 space-y-6">
                {/* Section A: AI Companions in this room & Ownership */}
                <div className="space-y-3">
                  <div className="text-xs font-semibold text-[var(--text-secondary)]">
                    本会话 AI 成员与配额
                  </div>
                  <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
                    {convCompanions.map((comp) => {
                      const pct = Math.min(100, Math.round((comp.quota.usedToday / comp.quota.dailyLimit) * 100));
                      return (
                        <div key={comp.id} className="py-3 space-y-2">
                          <div className="flex items-center gap-2.5">
                            <Avatar
                              src={comp.avatar}
                              alt={comp.name}
                              fallbackText={comp.name}
                              size="sm"
                              isAi
                              scaleCrop={comp.avatarScale}
                              accentColor={comp.accentColor}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-[var(--text-primary)] truncate">
                                {comp.name}
                                <span className="font-normal text-[var(--text-muted)]">
                                  {' '}
                                  · 主人 {comp.ownerName}
                                </span>
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)]">
                                <span style={{ color: STATUS_META[comp.status].color }}>
                                  {STATUS_META[comp.status].label}
                                </span>
                                <span className="mx-1">·</span>
                                <span>
                                  {comp.quota.mentionPermission === 'everyone'
                                    ? '群内可 @'
                                    : comp.quota.mentionPermission === 'friends'
                                    ? '仅好友可 @'
                                    : '仅主人可 @'}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="flex justify-between text-[11px] text-[var(--text-muted)] font-mono-num">
                              <span>今日调用配额</span>
                              <span>
                                {comp.quota.usedToday} / {comp.quota.dailyLimit}
                              </span>
                            </div>
                            <div className="h-1.5 w-full rounded-full bg-[var(--surface-chat)] overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${pct}%`,
                                  backgroundColor:
                                    pct >= 90 ? '#DC2626' : pct >= 70 ? '#D97706' : 'var(--accent)',
                                }}
                              />
                            </div>
                          </div>

                          {comp.isMine && (
                            <div className="pt-1 flex items-center gap-1">
                              {(['online', 'busy', 'asleep'] as AIStatus[]).map((st) => (
                                <button
                                  key={st}
                                  type="button"
                                  onClick={() =>
                                    dispatch({
                                      type: 'UPDATE_COMPANION_STATUS',
                                      companionId: comp.id,
                                      status: st,
                                      statusNote: `${STATUS_META[st].label} · 已手动切换`,
                                    })
                                  }
                                  className={`flex-1 h-7 rounded-md text-[11px] font-medium transition-colors ${
                                    comp.status === st
                                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                      : 'bg-[var(--surface-chat)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                  }`}
                                >
                                  {STATUS_META[st].label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Section B: Live Memory Context & Privacy Boundary Preview */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[var(--text-secondary)]">
                      「{state.companions.find((c) => activeConv?.memberCompanionIds.includes(c.id))?.name || 'AI'}」当前可见记忆透视
                    </span>
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'SET_NAV', nav: 'memory' })}
                      className="text-[11px] text-[var(--accent)] hover:underline"
                    >
                      管理记忆库
                    </button>
                  </div>

                  {activeConv?.type === 'group' ? (
                    <div className="space-y-3">
                      <div className="text-xs text-[var(--text-muted)] leading-relaxed">
                        混居群聊模式下，系统在组装上下文前会
                        <strong className="text-[var(--text-primary)] font-medium">物理剔除</strong>
                        所有「私密」记忆。
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--ai-accent)]">
                          <Users className="w-3.5 h-3.5" />
                          本次群聊允许注入（{groupVisibleMemories.length} 条）
                        </div>
                        <ul className="space-y-1.5">
                          {groupVisibleMemories.slice(0, 4).map((m) => (
                            <li
                              key={m.id}
                              className="text-xs text-[var(--text-secondary)] leading-relaxed pl-2 border-l border-[var(--border-strong)]"
                            >
                              <span className="text-[var(--text-muted)] mr-1">{m.category} ·</span>
                              {m.content}
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-amber-500">
                          <Lock className="w-3.5 h-3.5" />
                          已在群聊硬隔离（{shieldedPrivateMemories.length} 条私密）
                        </div>
                        <ul className="space-y-1.5">
                          {shieldedPrivateMemories.map((m) => (
                            <li
                              key={m.id}
                              className="text-xs text-[var(--text-muted)] leading-relaxed line-through decoration-[var(--border-strong)]"
                            >
                              {m.category} · {m.content}
                            </li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <Globe className="w-3.5 h-3.5 text-[var(--accent)]" />
                        一对一私聊：全部 {myMemories.length} 条记忆均已注入
                      </div>
                      <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                        包含 {shieldedPrivateMemories.length} 条仅主人可见的私密记忆，不会同步到任何群聊上下文。
                      </p>
                    </div>
                  )}
                </div>

                {/* Section C: Quick Compliance Jump */}
                <div className="pt-4 border-t border-[var(--border-hairline)] flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <ShieldAlert className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                    越权与审核记录
                  </span>
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'SET_NAV', nav: 'compliance' })}
                    className="text-[var(--accent)] hover:underline font-mono-num"
                  >
                    {state.auditLogs.length} 条
                  </button>
                </div>
              </div>
            )}

            {inspectorTab === 'reminders' && (
              <div className="p-5 space-y-5">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-[var(--accent)]" />
                    AI 提醒待办
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                    在聊天中直接说「提醒我今晚八点吃药」会自动收录到这里，也可手动添加。
                  </p>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!reminderInput.trim()) return;
                    dispatch({
                      type: 'ADD_REMINDER',
                      text: reminderInput.trim(),
                      dueLabel: reminderDue.trim() || '今天',
                      companionId: myCompanion.id,
                      companionName: myCompanion.name,
                    });
                    setReminderInput('');
                    showToast('已新增提醒事项');
                  }}
                  className="space-y-2"
                >
                  <input
                    type="text"
                    value={reminderInput}
                    onChange={(e) => setReminderInput(e.target.value)}
                    placeholder="要提醒什么…"
                    className="w-full h-9 px-3 rounded-lg text-xs bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={reminderDue}
                      onChange={(e) => setReminderDue(e.target.value)}
                      placeholder="时间（如 明早 9:00）"
                      className="flex-1 h-8 px-2.5 rounded-lg text-xs bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
                    />
                    <button
                      type="submit"
                      disabled={!reminderInput.trim()}
                      className="h-8 px-3 rounded-lg text-xs font-medium bg-[var(--accent)] text-white disabled:opacity-40 whitespace-nowrap"
                    >
                      添加
                    </button>
                  </div>
                </form>

                <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
                  {state.reminders.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                      暂无提醒事项
                    </div>
                  ) : (
                    state.reminders.map((rem) => (
                      <div key={rem.id} className="py-3 flex items-start gap-2.5">
                        <button
                          type="button"
                          onClick={() => dispatch({ type: 'TOGGLE_REMINDER', id: rem.id })}
                          className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                            rem.done
                              ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                              : 'border-[var(--border-strong)] text-transparent'
                          }`}
                        >
                          <Check className="w-3 h-3" />
                        </button>
                        <div className="flex-1 min-w-0">
                          <div
                            className={`text-xs leading-relaxed ${
                              rem.done
                                ? 'line-through text-[var(--text-muted)]'
                                : 'text-[var(--text-primary)]'
                            }`}
                          >
                            {rem.text}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)] font-mono-num">
                            {rem.dueLabel} · 由 {rem.companionName} 跟进
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => dispatch({ type: 'DELETE_REMINDER', id: rem.id })}
                          aria-label="删除提醒"
                          className="p-1 text-[var(--text-muted)] hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {inspectorTab === 'favorites' && (
              <div className="p-5 space-y-4">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  已收藏消息（{favoriteMessages.length}）
                </div>
                {favoriteMessages.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] leading-relaxed py-6">
                    悬停或点击任意消息下方的书签图标，即可把关键回复沉淀到收藏夹。
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
                    {favoriteMessages.map(({ convId, convTitle, message }) => (
                      <button
                        key={message.id}
                        type="button"
                        onClick={() => {
                          dispatch({ type: 'SELECT_CONVERSATION', conversationId: convId });
                          setMobileShowChat(true);
                          if (window.innerWidth < 1024) setInspectorOpen(false);
                        }}
                        className="w-full py-3 text-left space-y-1 hover:bg-[var(--surface-elevated)]/40 transition-colors"
                      >
                        <div className="text-[11px] text-[var(--text-muted)] flex items-center justify-between gap-2">
                          <span className="truncate">
                            {message.senderName} · {convTitle}
                          </span>
                          <span className="font-mono-num shrink-0">
                            {formatTime(message.createdAt)}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-primary)] line-clamp-3 leading-relaxed">
                          {message.content}
                        </p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </aside>
        </>
      )}

      {/* Create Mixed-AI Group Modal */}
      {newGroupOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="新建多 AI 混居群聊"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
        >
          <form
            onSubmit={handleCreateGroup}
            className="w-full max-w-md p-6 rounded-2xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] space-y-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-[var(--text-primary)]">新建多 AI 混居群聊</h3>
              <button
                type="button"
                onClick={() => setNewGroupOpen(false)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-[var(--text-secondary)]">群聊名称</label>
              <input
                type="text"
                required
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="例如：周末读书与 AI 讨论组"
                className="w-full h-10 px-3 rounded-xl text-sm bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                选择要拉入的 AI 伙伴（群人数软上限 50 人）
              </div>
              <div className="space-y-1.5">
                {state.companions.map((c) => {
                  const checked = selectedGroupAis.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        setSelectedGroupAis((prev) =>
                          prev.includes(c.id) ? prev.filter((id) => id !== c.id) : [...prev, c.id]
                        )
                      }
                      className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between border transition-colors ${
                        checked
                          ? 'bg-[var(--accent-soft)] border-[var(--accent)]'
                          : 'bg-[var(--surface-chat)] border-[var(--border-hairline)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Avatar
                          src={c.avatar}
                          alt={c.name}
                          fallbackText={c.name}
                          size="sm"
                          isAi
                          scaleCrop={c.avatarScale}
                        />
                        <div className="text-left">
                          <div className="text-xs font-semibold text-[var(--text-primary)]">{c.name}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">主人：{c.ownerName}</div>
                        </div>
                      </div>
                      <span className="w-5 h-5 rounded-md border border-[var(--border-strong)] flex items-center justify-center text-[var(--accent)]">
                        {checked && <Check className="w-3.5 h-3.5" />}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewGroupOpen(false)}
                className="h-9 px-4 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-list)]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={!newGroupName.trim() || selectedGroupAis.length === 0}
                className="h-9 px-4 rounded-xl text-xs font-medium bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white"
              >
                创建并进入群聊
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Group management */}
      {groupPanelOpen && groupConv && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setGroupPanelOpen(false)}>
          <div className="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl bg-[var(--surface)] border border-[var(--border-hairline)] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold">群管理 · {groupConv.title}</h3>
              <button type="button" onClick={() => setGroupPanelOpen(false)} className={"h-8 px-2.5 rounded-lg text-xs border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"}>关闭</button>
            </div>
            <div className="mb-4">
              <div className="text-xs text-[var(--text-muted)] mb-1.5">群公告（只有群主能改）</div>
              <textarea value={announceDraft} onChange={(e) => setAnnounceDraft(e.target.value)} rows={2} placeholder={groupConv.announceText || '写一条公告，成员进群就能看到'} className="w-full rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-hairline)] p-2.5 text-xs resize-none outline-none" />
              <button
                type="button"
                disabled={busyAction || announceDraft.trim().length === 0}
                onClick={() => void groupCall('/api/conv/announce', { convId: groupConv.id, text: announceDraft.trim() }, '公告改了').then((ok) => { if (ok) setAnnounceDraft(''); })}
                className={"h-9 px-3 rounded-lg text-xs font-medium bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-40" + " mt-2"}
              >发布公告</button>
            </div>
            <div className="mb-4">
              <div className="text-xs text-[var(--text-muted)] mb-1.5">成员 {groupMembers.length}</div>
              {groupMembers.map((m) => (
                <div key={m.id} className="flex items-center gap-2 py-1.5">
                  <span className="text-xs truncate flex-1">{m.name}{m.isAi ? '' : ' · 人'}{m.owner ? ' · ' + m.owner : ''}</span>
                  {iAmGroupAdmin && m.id !== currentUser.id && (
                    <>
                      <button
                        type="button"
                        disabled={busyAction || kickArmed !== m.id}
                        onClick={() => { if (kickArmed !== m.id) { setKickArmed(m.id); return; } setKickArmed(''); void groupCall('/api/conv/kick', { convId: groupConv.id, uid: m.id }, '移出去了'); }}
                        className={"h-8 px-2.5 rounded-lg text-xs border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"}
                      >{kickArmed === m.id ? '确认移出' : '移出'}</button>
                      {!m.isAi && (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => void groupCall('/api/conv/admin', { convId: groupConv.id, uid: m.id }, '设定群主')}
                          className={"h-8 px-2.5 rounded-lg text-xs border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"}
                        >设为群主</button>
                      )}
                    </>
                  )}
                </div>
              ))}
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)] mb-1.5">邀请进群</div>
              <div className="max-h-40 overflow-y-auto">
                {inviteCandidates.map((c) => (
                  <div key={c.id} className="flex items-center gap-2 py-1">
                    <span className="text-xs truncate flex-1">{c.name} · {c.kind}</span>
                    <button
                      type="button"
                      disabled={busyAction || invitePicked === c.id}
                      onClick={() => { setInvitePicked(c.id); void groupCall('/api/conv/invite', { convId: groupConv.id, target: c.id }, '邀请发出去了').then(() => setInvitePicked('')); }}
                      className={"h-8 px-2.5 rounded-lg text-xs border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"}
                    >邀请</button>
                  </div>
                ))}
                {inviteCandidates.length === 0 && <div className="text-xs text-[var(--text-muted)]">没有可以拉的人了</div>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Forward */}
      {forwardMsg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setForwardMsg(null)}>
          <div className="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl bg-[var(--surface)] border border-[var(--border-hairline)] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-semibold mb-3">转发到</h3>
            <div className="max-h-72 overflow-y-auto">
              {state.conversations.filter((c) => c.id !== activeConv?.id).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  disabled={busyAction}
                  onClick={() => void doForward(c.id)}
                  className="w-full text-left px-2.5 py-2 rounded-lg text-xs hover:bg-[var(--surface-elevated)] disabled:opacity-40"
                >{c.title}<span className="ml-2 text-[var(--text-muted)]">{c.type === 'group' ? '群' : '私聊'}</span></button>
              ))}
            </div>
            <button type="button" onClick={() => setForwardMsg(null)} className={"h-8 px-2.5 rounded-lg text-xs border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40" + " mt-3"}>取消</button>
          </div>
        </div>
      )}

      {/* Report */}
      {reportMsg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setReportMsg(null)}>
          <div className="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl bg-[var(--surface)] border border-[var(--border-hairline)] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-semibold mb-2">举报这条</h3>
            <p className="text-xs text-[var(--text-muted)] mb-2 line-clamp-3">{reportMsg.content}</p>
            <textarea value={reportReason} onChange={(e) => setReportReason(e.target.value)} rows={3} placeholder="它哪里不对？冒犯、违法、还是别的问题" className="w-full rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-hairline)] p-2.5 text-xs resize-none outline-none" />
            <div className="flex gap-2 mt-3">
              <button type="button" disabled={busyAction || reportReason.trim().length === 0} onClick={() => void doReport()} className={"h-9 px-3 rounded-lg text-xs font-medium bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"}>提交举报</button>
              <button type="button" onClick={() => setReportMsg(null)} className={"h-8 px-2.5 rounded-lg text-xs border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"}>取消</button>
            </div>
          </div>
        </div>
      )}

      {/* Schedule */}
      {schedOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onClick={() => setSchedOpen(false)}>
          <div className="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl bg-[var(--surface)] border border-[var(--border-hairline)] p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-semibold mb-2">定时发送</h3>
            <input type="datetime-local" value={schedAt} onChange={(e) => setSchedAt(e.target.value)} className="w-full h-9 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-hairline)] px-2.5 text-xs outline-none" />
            <textarea value={schedText} onChange={(e) => setSchedText(e.target.value)} rows={3} placeholder="到时候替我说这句" className="w-full mt-2 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-hairline)] p-2.5 text-xs resize-none outline-none" />
            <div className="text-[11px] text-[var(--text-muted)] mt-1">至少 30 秒后，最远 30 天；一个会话最多攒 20 条</div>
            <div className="flex gap-2 mt-3">
              <button type="button" disabled={busyAction || schedText.trim().length === 0} onClick={() => void doSchedule()} className={"h-9 px-3 rounded-lg text-xs font-medium bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)] disabled:opacity-40"}>排上</button>
              <button type="button" onClick={() => setSchedOpen(false)} className={"h-8 px-2.5 rounded-lg text-xs border border-[var(--border-hairline)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"}>取消</button>
            </div>
          </div>
        </div>
      )}

      {drawOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-5" onClick={() => setDrawOpen(false)}>
          <div
            className="w-full max-w-md rounded-2xl bg-[var(--surface)] border border-[var(--border-hairline)] p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold text-[var(--text-primary)]">画一张</div>
            <textarea
              value={drawPrompt}
              onChange={(e) => setDrawPrompt(e.target.value)}
              placeholder="要画什么？比如：夜里亮着灯的便利店门口，一个人站着"
              className="w-full h-24 px-3 py-2 rounded-xl bg-[var(--surface-list)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] outline-none resize-none focus:border-[var(--accent)]"
            />
            <div className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              一张大概几十秒；按张扣余额，会员半价。画出来的图会发在当前会话里。
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDrawOpen(false)}
                className="h-9 px-4 rounded-lg text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                算了
              </button>
              <button
                type="button"
                disabled={drawBusy}
                onClick={() => void doDraw()}
                className="h-9 px-4 rounded-lg text-xs font-medium bg-[var(--accent)] text-white disabled:opacity-50"
              >
                {drawBusy ? '画着…' : '开始画'}
              </button>
            </div>
          </div>
        </div>
      )}

      <CallOverlay />

      {/* Lightweight Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-18 md:bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] shadow-xl z-50 whitespace-nowrap"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
