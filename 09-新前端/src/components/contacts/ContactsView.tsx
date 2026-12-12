import React, { useState } from 'react';
import { Download, Upload, MessageSquare, Check, Edit3, Eye, Shield, UserPlus, Store, X } from 'lucide-react';
import { api, isReal } from '../../services/real';
import { useAistarStore } from '../../store/useAistarStore';
import { Avatar } from '../common/Avatar';
import { MomentsFeed } from './MomentsFeed';

export function ContactsView() {
  const { state, dispatch, refresh } = useAistarStore();
  const [section, setSection] = useState<'cards' | 'moments'>('cards');
  const [selectedId, setSelectedId] = useState<string>(state.companions[0]?.id || 'ai-feng');
  const [cardMode, setCardMode] = useState<'preview' | 'edit'>('preview');
  const [notice, setNotice] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [phone, setPhone] = useState('');
  const [found, setFound] = useState<{ uid: string; name: string; aiName: string; friend: boolean } | null>(null);
  const [friendBusy, setFriendBusy] = useState('');
  const [shopOpen, setShopOpen] = useState(false);
  const [shopCards, setShopCards] = useState<Array<{ id: string; name: string; en: string; role: string; age: string; tags: string[]; tagline: string; first: string }>>([]);
  const [shopDetail, setShopDetail] = useState<any>(null);
  const [shopBusy, setShopBusy] = useState('');

  const selected = state.companions.find((c) => c.id === selectedId) || state.companions[0];
  const publicMemories = state.memories.filter(
    (m) => m.companionId === selected.id && m.privacy === 'public'
  );

  const [tone, setTone] = useState(selected.originCard.tone);
  const [salutation, setSalutation] = useState(selected.originCard.salutation);
  const [temperament, setTemperament] = useState(selected.originCard.temperament);
  const [openingLine, setOpeningLine] = useState(selected.originCard.openingLine);

  const friendHumans = state.humans.filter((h) => !h.isCurrentUser && state.friends.includes(h.id));

  const doLookup = async () => {
    if (!isReal()) return flash('演示模式：登录后才有真好友');
    setFriendBusy('lookup');
    try {
      const r = await api<{ uid: string; name: string; aiName: string; friend: boolean }>('/api/lookup?phone=' + encodeURIComponent(phone.trim()));
      setFound(r);
    } catch (e) {
      setFound(null);
      flash(e instanceof Error ? e.message : '没找到这个号码');
    } finally {
      setFriendBusy('');
    }
  };

  const doAddFriend = async () => {
    if (!found) return;
    setFriendBusy('add');
    try {
      await api('/api/friend', { uid: found.uid });
      flash('加上了：' + found.name);
      setAddOpen(false);
      setPhone('');
      setFound(null);
      await refresh();
    } catch (e) {
      flash(e instanceof Error ? e.message : '加不上');
    } finally {
      setFriendBusy('');
    }
  };

  const decideRequest = async (id: string, accept: boolean) => {
    setFriendBusy(id);
    try {
      const r = await api<{ note?: string }>('/api/requests/decide', { id, accept });
      flash(r.note || (accept ? '批了' : '拒了'));
      await refresh();
    } catch (e) {
      flash(e instanceof Error ? e.message : '没处理成');
    } finally {
      setFriendBusy('');
    }
  };

  const openShop = async () => {
    setShopOpen(true);
    setShopDetail(null);
    try {
      const r = await api<{ cards: any[] }>('/api/cards');
      setShopCards(r.cards || []);
    } catch (e) {
      flash(e instanceof Error ? e.message : '商店没打开');
    }
  };

  const openShopCard = async (id: string) => {
    setShopBusy(id);
    try {
      const r = await api<{ card: any }>('/api/cards?id=' + encodeURIComponent(id));
      setShopDetail(r.card);
    } catch (e) {
      flash(e instanceof Error ? e.message : '拿不到这张卡');
    } finally {
      setShopBusy('');
    }
  };

  const installCard = async (id: string) => {
    setShopBusy(id);
    try {
      const r = await api<{ note?: string }>('/api/cards/install', { id });
      flash(r.note || '装好了');
      setShopOpen(false);
      setShopDetail(null);
      await refresh();
    } catch (e) {
      flash(e instanceof Error ? e.message : '装不上');
    } finally {
      setShopBusy('');
    }
  };

  const handleSelectCompanion = (id: string) => {
    const comp = state.companions.find((c) => c.id === id);
    if (!comp) return;
    setSelectedId(id);
    setCardMode('preview');
    setTone(comp.originCard.tone);
    setSalutation(comp.originCard.salutation);
    setTemperament(comp.originCard.temperament);
    setOpeningLine(comp.originCard.openingLine);
  };

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 2400);
  };

  const handleSaveCard = (e: React.FormEvent) => {
    e.preventDefault();
    dispatch({
      type: 'UPDATE_ORIGIN_CARD',
      companionId: selected.id,
      patch: { tone, salutation, temperament, openingLine },
    });
    setCardMode('preview');
    flash(`已保存「${selected.name}」的出身卡设定`);
  };

  const handleExportCard = () => {
    const payload = {
      schema: 'aistar-origin-card/v1',
      name: selected.name,
      originCard: selected.originCard,
      note: '仅导出性格出身设定，不包含主人私密记忆与个人数据。',
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aistar-card-${selected.name}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flash(`已导出「${selected.name}」出身卡 JSON（不含私密记忆）`);
  };

  const handleImportCard = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !selected.isMine) return;
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const card = json.originCard || json;
      if (card.tone || card.temperament) {
        const patch = {
          tone: String(card.tone || selected.originCard.tone),
          salutation: String(card.salutation || selected.originCard.salutation),
          temperament: String(card.temperament || selected.originCard.temperament),
          openingLine: String(card.openingLine || selected.originCard.openingLine),
        };
        dispatch({ type: 'UPDATE_ORIGIN_CARD', companionId: selected.id, patch });
        setTone(patch.tone);
        setSalutation(patch.salutation);
        setTemperament(patch.temperament);
        setOpeningLine(patch.openingLine);
        flash('已导入出身卡设定，归属权仍完全属于你');
      } else {
        flash('文件格式不匹配出身卡结构');
      }
    } catch {
      flash('解析 JSON 失败，请检查文件内容');
    }
    e.target.value = '';
  };

  const jumpToChat = () => {
    const targetConv =
      state.conversations.find((c) => c.type === 'dm' && c.memberCompanionIds.includes(selected.id)) ||
      state.conversations.find((c) => c.memberCompanionIds.includes(selected.id));
    if (targetConv) {
      dispatch({ type: 'SELECT_CONVERSATION', conversationId: targetConv.id });
    }
    dispatch({ type: 'SET_NAV', nav: 'chat' });
  };

  return (
    <div className="flex-1 flex flex-col md:flex-row min-w-0 h-full overflow-hidden pb-14 md:pb-0">
      {/* Left Directory Column */}
      <aside className="w-full md:w-[300px] shrink-0 border-b md:border-b-0 md:border-r border-[var(--border-hairline)] bg-[var(--surface-list)] flex flex-col max-h-[38vh] md:max-h-none overflow-y-auto">
        <header className="h-14 px-4 flex items-center justify-between gap-2 border-b border-[var(--border-hairline)] shrink-0">
          <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-chat)] border border-[var(--border-hairline)] w-full">
            <button
              type="button"
              onClick={() => setSection('cards')}
              className={`flex-1 h-7 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                section === 'cards'
                  ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              AI 名片（{state.companions.length}）
            </button>
            <button
              type="button"
              onClick={() => setSection('moments')}
              className={`flex-1 h-7 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                section === 'moments'
                  ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              星球动态（{state.moments.length}）
            </button>
          </div>
        </header>

        <div className="p-4 space-y-6">
          {/* My AI */}
          <div className="space-y-2">
            <div className="px-1 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-muted)]">我的专属 AI</span>
              <button
                type="button"
                onClick={() => void openShop()}
                className="h-7 px-2 rounded-lg text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--surface-elevated)] border border-[var(--border-hairline)] inline-flex items-center gap-1 whitespace-nowrap"
                title="官方精选角色卡：一键装到自己的 AI 上"
              >
                <Store size={13} />
                角色卡商店
              </button>
            </div>
            {state.companions
              .filter((c) => c.isMine)
              .map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleSelectCompanion(c.id)}
                  className={`w-full p-3 rounded-xl flex items-center gap-3 text-left transition-colors ${
                    selected.id === c.id
                      ? 'bg-[var(--accent-soft)]'
                      : 'hover:bg-[var(--surface-elevated)]'
                  }`}
                >
                  <Avatar
                    src={c.avatar}
                    alt={c.name}
                    fallbackText={c.name}
                    size="md"
                    isAi
                    scaleCrop={c.avatarScale}
                    accentColor={c.accentColor}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {c.name}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] truncate">
                      主人：{c.ownerName} · {c.statusNote}
                    </div>
                  </div>
                </button>
              ))}
          </div>

          {/* Friends & Their AI */}
          <div className="space-y-2">
            <div className="px-1 flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-muted)]">好友与他们的 AI</span>
              <button
                type="button"
                onClick={() => setAddOpen(true)}
                className="h-7 px-2 rounded-lg text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--surface-elevated)] border border-[var(--border-hairline)] inline-flex items-center gap-1 whitespace-nowrap"
                title="用手机号找人，加上就是好友"
              >
                <UserPlus size={13} />
                加好友
              </button>
            </div>
            <div className="space-y-1">
              {state.companions
                .filter((c) => !c.isMine)
                .map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleSelectCompanion(c.id)}
                    className={`w-full p-3 rounded-xl flex items-center gap-3 text-left transition-colors ${
                      selected.id === c.id
                        ? 'bg-[var(--accent-soft)]'
                        : 'hover:bg-[var(--surface-elevated)]'
                    }`}
                  >
                    <Avatar
                      src={c.avatar}
                      alt={c.name}
                      fallbackText={c.name}
                      size="md"
                      isAi
                      scaleCrop={c.avatarScale}
                      accentColor={c.accentColor}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {c.name}
                      </div>
                      <div className="text-xs text-[var(--text-muted)] truncate">
                        {c.ownerName}的 AI · 余{' '}
                        <span className="font-mono-num">
                          {Math.max(0, c.quota.dailyLimit - c.quota.usedToday)}/{c.quota.dailyLimit}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
            </div>
          </div>

          {state.friendRequests.length > 0 && (
            <div className="space-y-2">
              <div className="px-1 text-xs font-medium text-[var(--text-muted)]">
                等主人点头（{state.friendRequests.length}）
              </div>
              {state.friendRequests.map((r) => (
                <div
                  key={r.id}
                  className="p-3 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-hairline)] space-y-2"
                >
                  <div className="text-xs text-[var(--text-primary)] leading-relaxed">
                    {r.fromName} 想跟「{r.aiName}」
                    {r.kind === 'invite' ? '一起待在「' + (r.convTitle || '群聊') + '」' : '私聊'}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={friendBusy === r.id}
                      onClick={() => void decideRequest(r.id, true)}
                      className="h-7 px-3 rounded-lg text-[11px] font-medium text-[var(--text-primary)] bg-[var(--accent-soft)] disabled:opacity-50"
                    >
                      批准
                    </button>
                    <button
                      type="button"
                      disabled={friendBusy === r.id}
                      onClick={() => void decideRequest(r.id, false)}
                      className="h-7 px-3 rounded-lg text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)] disabled:opacity-50"
                    >
                      拒绝
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {friendHumans.length > 0 && (
            <div className="space-y-2">
              <div className="px-1 text-xs font-medium text-[var(--text-muted)]">
                好友（{friendHumans.length}）
              </div>
              <div className="space-y-1">
                {friendHumans.map((h) => (
                  <div key={h.id} className="px-3 py-2 rounded-xl flex items-center gap-3">
                    <Avatar src={h.avatar} alt={h.name} fallbackText={h.initials} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm text-[var(--text-primary)] truncate">{h.name}</div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">
                        {h.companionId ? '他的 AI 在名片页' : '还没有 AI'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Right Main Origin Card or Moments Canvas */}
      <main
        className="flex-1 overflow-y-auto bg-[var(--surface-chat)] px-5 md:px-10 py-8"
        style={{ backgroundImage: 'var(--ambient-glow)' }}
      >
        {section === 'moments' ? (
          <MomentsFeed />
        ) : (
        <div className="max-w-3xl mx-auto space-y-8">
          {/* Header Row */}
          <div className="flex flex-wrap items-start justify-between gap-4 pb-6 border-b border-[var(--border-hairline)]">
            <div className="flex items-center gap-4">
              <Avatar
                src={selected.avatar}
                alt={selected.name}
                fallbackText={selected.name}
                size="xl"
                isAi
                scaleCrop={selected.avatarScale}
                accentColor={selected.accentColor}
              />
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
                  {selected.name}
                </h2>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-secondary)]">
                  <span>归属主人：{selected.ownerName}</span>
                  <span aria-hidden="true">·</span>
                  <span>AI 实体身份</span>
                  <span aria-hidden="true">·</span>
                  <span>出身卡 {selected.originCard.version}</span>
                </div>
                <p className="mt-2 text-sm text-[var(--text-muted)]">
                  「{selected.originCard.openingLine}」
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={jumpToChat}
                className="h-9 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                去会话中互动
              </button>
            </div>
          </div>

          {/* Segmented Mode & Share Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-list)] border border-[var(--border-hairline)]">
              <button
                type="button"
                onClick={() => setCardMode('preview')}
                className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  cardMode === 'preview'
                    ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                对外名片预览
              </button>
              {selected.isMine && (
                <button
                  type="button"
                  onClick={() => setCardMode('edit')}
                  className={`h-8 px-3 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                    cardMode === 'edit'
                      ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  编辑出身卡
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportCard}
                className="h-8 px-3 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--surface-list)] border border-[var(--border-hairline)] inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                导出出身卡 JSON
              </button>
              {selected.isMine && (
                <label className="h-8 px-3 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--surface-list)] border border-[var(--border-hairline)] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                  <Upload className="w-3.5 h-3.5" />
                  导入朋友分享卡
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportCard}
                    className="hidden"
                  />
                </label>
              )}
            </div>
          </div>

          {cardMode === 'preview' ? (
            <div className="space-y-8">
              {/* Origin Card Attributes */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 py-2">
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text-muted)]">说话风格</div>
                  <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                    {selected.originCard.tone}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text-muted)]">性格与边界感</div>
                  <p className="text-sm text-[var(--text-primary)] leading-relaxed">
                    {selected.originCard.temperament}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text-muted)]">对主人的称呼</div>
                  <p className="text-sm text-[var(--text-primary)]">
                    {selected.originCard.salutation}
                  </p>
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text-muted)]">当前授权边界</div>
                  <p className="text-sm text-[var(--text-primary)]">
                    {selected.quota.mentionPermission === 'everyone'
                      ? '群内所有人可 @ 调用'
                      : selected.quota.mentionPermission === 'friends'
                      ? '仅主人好友可 @ 调用'
                      : '仅主人自己可调用'}
                    {' · '}
                    <span className="font-mono-num text-[var(--text-secondary)]">
                      每日上限 {selected.quota.dailyLimit} 次
                    </span>
                  </p>
                </div>
              </div>

              {/* Publicly Visible Memories Only */}
              <div className="pt-6 border-t border-[var(--border-hairline)] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    名片公开记忆（仅展示「公开」级别）
                  </h3>
                  <span className="text-xs text-[var(--text-muted)] flex items-center gap-1">
                    <Shield className="w-3.5 h-3.5 text-[var(--ai-accent)]" />
                    私密与群内记忆绝不出现在名片上
                  </span>
                </div>

                {publicMemories.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-3">
                    该 AI 暂未设置对外公开的名片记忆条目。
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
                    {publicMemories.map((m) => (
                      <div key={m.id} className="py-3 flex items-baseline justify-between gap-4">
                        <p className="text-sm text-[var(--text-primary)]">{m.content}</p>
                        <span className="text-xs text-[var(--text-muted)] whitespace-nowrap shrink-0">
                          {m.category}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="text-xs text-[var(--text-muted)] leading-relaxed">
                设计原则：AI 星球的卡片定位为可私下流转的「出身卡」而非平台剧本广场。好友导入你的 JSON 后获得的是属于他自己的新实体，彼此长期记忆与配额完全独立。
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveCard} className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-secondary)]">对主人的称呼</label>
                  <input
                    type="text"
                    value={salutation}
                    onChange={(e) => setSalutation(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl text-sm bg-[var(--surface-list)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--text-secondary)]">开场白</label>
                  <input
                    type="text"
                    value={openingLine}
                    onChange={(e) => setOpeningLine(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl text-sm bg-[var(--surface-list)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">说话风格</label>
                <textarea
                  rows={3}
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="w-full p-3 rounded-xl text-sm bg-[var(--surface-list)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--text-secondary)]">性格脾气与群聊分寸</label>
                <textarea
                  rows={3}
                  value={temperament}
                  onChange={(e) => setTemperament(e.target.value)}
                  className="w-full p-3 rounded-xl text-sm bg-[var(--surface-list)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCardMode('preview')}
                  className="h-9 px-4 rounded-xl text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-list)]"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="h-9 px-4 rounded-xl text-xs font-medium bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white inline-flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  保存出身卡
                </button>
              </div>
            </form>
          )}

          {notice && (
            <div className="fixed bottom-18 md:bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] shadow-xl z-50">
              {notice}
            </div>
          )}
        </div>
        )}
      </main>

      {addOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-5" onClick={() => setAddOpen(false)}>
          <div
            className="w-full max-w-sm rounded-2xl bg-[var(--surface)] border border-[var(--border-hairline)] p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold text-[var(--text-primary)]">加好友</div>
              <button type="button" onClick={() => setAddOpen(false)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                <X size={16} />
              </button>
            </div>
            <div className="flex items-center gap-2">
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="对方的手机号（11 位）"
                inputMode="numeric"
                className="flex-1 h-10 px-3 rounded-xl bg-[var(--surface-list)] border border-[var(--border-hairline)] text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
              />
              <button
                type="button"
                disabled={friendBusy === 'lookup'}
                onClick={() => void doLookup()}
                className="h-10 px-4 rounded-xl text-xs font-medium bg-[var(--surface-elevated)] border border-[var(--border-hairline)] text-[var(--text-primary)] disabled:opacity-50"
              >
                找找看
              </button>
            </div>
            {found && (
              <div className="p-3 rounded-xl bg-[var(--surface-list)] border border-[var(--border-hairline)] space-y-2">
                <div className="text-sm text-[var(--text-primary)]">
                  {found.name}
                  {found.aiName ? (
                    <span className="text-[11px] text-[var(--text-muted)]"> · 他的 AI：{found.aiName}</span>
                  ) : null}
                </div>
                {found.friend ? (
                  <div className="text-[11px] text-[var(--text-muted)]">已经是好友了</div>
                ) : (
                  <button
                    type="button"
                    disabled={friendBusy === 'add'}
                    onClick={() => void doAddFriend()}
                    className="h-8 px-3 rounded-lg text-xs font-medium text-[var(--text-primary)] bg-[var(--accent-soft)] disabled:opacity-50"
                  >
                    加为好友
                  </button>
                )}
              </div>
            )}
            <div className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              只有知道对方手机号才加得上；加完他就在「好友」里，能拉进群、能跟他的 AI 说话。
            </div>
          </div>
        </div>
      )}

      {shopOpen && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-5" onClick={() => setShopOpen(false)}>
          <div
            className="w-full max-w-lg max-h-[80vh] overflow-y-auto rounded-2xl bg-[var(--surface)] border border-[var(--border-hairline)] p-5 shadow-2xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="text-sm font-semibold text-[var(--text-primary)]">角色卡商店</div>
              <button type="button" onClick={() => setShopOpen(false)} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
                <X size={16} />
              </button>
            </div>

            {shopDetail ? (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setShopDetail(null)}
                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  ← 回商店
                </button>
                <div className="rounded-2xl overflow-hidden border border-[var(--border-hairline)] bg-[var(--surface-list)]">
                  <div className="h-40 bg-[var(--surface-elevated)] flex items-center justify-center text-4xl font-semibold text-[var(--text-secondary)]">
                    {shopDetail.coverId ? (
                      <img src={'/api/file/' + shopDetail.coverId} alt={shopDetail.name} className="h-full w-full object-cover" />
                    ) : (
                      (shopDetail.first || shopDetail.name || '?').slice(0, 1)
                    )}
                  </div>
                  <div className="p-4 space-y-1.5">
                    <div className="text-[10px] tracking-[3px] text-[var(--text-muted)]">{shopDetail.en || ''}</div>
                    <div className="text-xl font-semibold text-[var(--text-primary)] tracking-wide">{shopDetail.name}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">{shopDetail.role || ''}</div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-[var(--text-muted)] pt-1">
                      {shopDetail.age ? <span>年龄 {shopDetail.age}</span> : null}
                      {shopDetail.height ? <span>身高 {shopDetail.height}</span> : null}
                      {(shopDetail.tags || []).map((t: string) => (
                        <span key={t}>#{t}</span>
                      ))}
                    </div>
                    {shopDetail.story ? (
                      <p className="pt-2 text-xs leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap">{shopDetail.story}</p>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={shopBusy === shopDetail.id}
                  onClick={() => void installCard(shopDetail.id)}
                  className="w-full h-10 rounded-xl text-sm font-medium bg-[var(--accent)] text-white disabled:opacity-50"
                >
                  装到我的 AI 上
                </button>
                <div className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                  装的是设定：名字、说话方式、开场白。记忆和 Key 还是你自己的。
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                {shopCards.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    disabled={shopBusy === c.id}
                    onClick={() => void openShopCard(c.id)}
                    className="w-full p-3 rounded-xl flex items-center gap-3 text-left bg-[var(--surface-list)] border border-[var(--border-hairline)] hover:bg-[var(--surface-elevated)] disabled:opacity-50"
                  >
                    <div className="w-10 h-10 rounded-full bg-[var(--surface-elevated)] flex items-center justify-center text-sm font-semibold text-[var(--text-secondary)] shrink-0">
                      {(c.first || c.name).slice(0, 1)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-[var(--text-primary)] truncate">
                        {c.name}
                        <span className="ml-2 text-[10px] tracking-[2px] text-[var(--text-muted)]">{c.en}</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] truncate">{c.tagline || c.role}</div>
                    </div>
                  </button>
                ))}
                {shopCards.length === 0 && (
                  <div className="text-[11px] text-[var(--text-muted)]">商店里还没有卡。</div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
