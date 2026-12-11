import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Download,
  Upload,
  Trash2,
  Lock,
  Users,
  Globe,
  FileText,
  Check,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import { SAMPLE_EXPORT_TEXT } from '../../data/seed';
import { extractMemoriesFromText, parseExportedFileLocally } from '../../services/api';
import { useAistarStore } from '../../store/useAistarStore';
import {
  ExtractedMemoryCandidate,
  MemoryCard,
  MemoryCategory,
  PrivacyLevel,
} from '../../types/aistar';

const CATEGORIES: MemoryCategory[] = ['身份', '偏好', '在做的事', '关系', '健康', '忌讳'];

const PRIVACY_META: Record<
  PrivacyLevel,
  { label: string; desc: string; icon: typeof Lock; color: string }
> = {
  private: {
    label: '私密',
    desc: '仅主人 1v1 私聊可见，群聊物理屏蔽',
    icon: Lock,
    color: '#D97706',
  },
  group: {
    label: '群内可用',
    desc: '允许 AI 在熟人混居群中自然引用',
    icon: Users,
    color: '#34D399',
  },
  public: {
    label: '公开',
    desc: '展示在 AI 对外名片与群聊自我介绍',
    icon: Globe,
    color: '#5B8CFF',
  },
};

export function MemoryVaultView() {
  const { state, dispatch, setPrivacyLevel } = useAistarStore();
  const [tab, setTab] = useState<'vault' | 'migrate'>('vault');
  const [privacyFilter, setPrivacyFilter] = useState<'all' | PrivacyLevel>('all');
  const [query, setQuery] = useState('');

  // Manual creation
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('偏好');
  const [newPrivacy, setNewPrivacy] = useState<PrivacyLevel>('private');

  // Migration wizard
  const [rawImportText, setRawImportText] = useState('');
  const [importMeta, setImportMeta] = useState<string | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<ExtractedMemoryCandidate[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const myCompanion = state.companions.find((c) => c.isMine)!;
  const myMemories = useMemo(
    () => state.memories.filter((m) => m.companionId === myCompanion.id),
    [state.memories, myCompanion.id]
  );

  const counts = useMemo(() => {
    return {
      all: myMemories.length,
      private: myMemories.filter((m) => m.privacy === 'private').length,
      group: myMemories.filter((m) => m.privacy === 'group').length,
      public: myMemories.filter((m) => m.privacy === 'public').length,
    };
  }, [myMemories]);

  const filteredMemories = useMemo(() => {
    return myMemories
      .filter((m) => (privacyFilter === 'all' ? true : m.privacy === privacyFilter))
      .filter((m) => {
        if (!query.trim()) return true;
        const q = query.trim().toLowerCase();
        return m.content.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
      });
  }, [myMemories, privacyFilter, query]);

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 2800);
  };

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    const today = new Date().toISOString().slice(0, 10);
    const card: MemoryCard = {
      id: `mem-${Date.now()}`,
      companionId: myCompanion.id,
      category: newCategory,
      content: newContent.trim(),
      privacy: newPrivacy,
      source: 'manual',
      createdAt: today,
      updatedAt: today,
    };
    dispatch({ type: 'ADD_MEMORIES', items: [card] });
    setNewContent('');
    flash(`已新增一条「${PRIVACY_META[newPrivacy].label}」记忆`);
  };

  const handleExportMemories = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      companion: myCompanion.name,
      owner: myCompanion.ownerName,
      memories: myMemories,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aistar-memories-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    flash('已导出全部记忆卡 JSON，随时可带走');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseExportedFileLocally(file.name, text);
      setRawImportText(parsed.extractedText);
      setImportMeta(
        `已在浏览器本地解析 ${file.name} · ${parsed.formatLabel} · 识别约 ${parsed.conversationCount} 段对话（原文件未上传存储）`
      );
      setExtractError(null);
    } catch {
      setExtractError('读取文件失败，请确认文件为 UTF-8 编码的 JSON、Markdown 或 TXT。');
    }
    e.target.value = '';
  };

  const handleRunExtract = async () => {
    if (!rawImportText.trim()) return;
    setExtracting(true);
    setExtractError(null);
    try {
      const items = await extractMemoriesFromText(rawImportText, importMeta || '粘贴对话文本');
      setCandidates(items);
      if (items.length === 0) {
        setExtractError('未从该片段中识别到明确的长期记忆，建议补充更具体的对话内容。');
      }
    } catch (err: unknown) {
      setExtractError(err instanceof Error ? err.message : '提炼失败，请稍后重试');
    } finally {
      setExtracting(false);
    }
  };

  const handleConfirmImport = () => {
    const chosen = candidates.filter((c) => c.selected && c.content.trim());
    if (chosen.length === 0) return;
    const today = new Date().toISOString().slice(0, 10);
    const newCards: MemoryCard[] = chosen.map((c, i) => ({
      id: `mem-mig-${Date.now()}-${i}`,
      companionId: myCompanion.id,
      category: c.category,
      content: c.content.trim(),
      privacy: c.suggestedPrivacy,
      source: 'migrated',
      createdAt: today,
      updatedAt: today,
    }));
    dispatch({ type: 'ADD_MEMORIES', items: newCards });
    setCandidates([]);
    setRawImportText('');
    setImportMeta(null);
    setTab('vault');
    flash(`已导入 ${newCards.length} 条记忆卡，隐私分级已实时同步至群聊隔离规则`);
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[var(--surface-chat)] pb-14 md:pb-0">
      {/* Top Bar */}
      <header className="h-14 px-5 md:px-8 flex items-center justify-between gap-4 border-b border-[var(--border-hairline)] bg-[var(--surface-list)] shrink-0">
        <div className="flex items-center gap-4 min-w-0">
          <h1 className="text-[15px] font-semibold text-[var(--text-primary)] whitespace-nowrap">
            记忆库与迁移
          </h1>
          <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-chat)] border border-[var(--border-hairline)]">
            <button
              type="button"
              onClick={() => setTab('vault')}
              className={`h-7 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'vault'
                  ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              记忆卡管理（{counts.all}）
            </button>
            <button
              type="button"
              onClick={() => setTab('migrate')}
              className={`h-7 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'migrate'
                  ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              记忆迁移向导
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={handleExportMemories}
          className="h-8 px-3 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--surface-elevated)] border border-[var(--border-hairline)] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          导出 JSON
        </button>
      </header>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto px-5 md:px-8 py-6">
        {tab === 'vault' ? (
          <div className="max-w-5xl mx-auto space-y-6">
            {/* Summary Strip (Clean Unboxed Metrics) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-5 border-b border-[var(--border-hairline)]">
              <div>
                <div className="text-xs text-[var(--text-muted)]">全部记忆</div>
                <div className="mt-1 text-2xl font-bold font-mono-num text-[var(--text-primary)]">
                  {counts.all}
                </div>
              </div>
              <div>
                <div className="text-xs text-amber-500">私密 · 仅私聊</div>
                <div className="mt-1 text-2xl font-bold font-mono-num text-[var(--text-primary)]">
                  {counts.private}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--ai-accent)]">群内可用</div>
                <div className="mt-1 text-2xl font-bold font-mono-num text-[var(--text-primary)]">
                  {counts.group}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--accent)]">公开 · 名片可见</div>
                <div className="mt-1 text-2xl font-bold font-mono-num text-[var(--text-primary)]">
                  {counts.public}
                </div>
              </div>
            </div>

            {/* Quick Add Bar */}
            <form
              onSubmit={handleAddManual}
              className="p-4 rounded-2xl bg-[var(--surface-list)] border border-[var(--border-hairline)] space-y-3"
            >
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                手动写入「{myCompanion.name}」的长期记忆
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="例如：喝咖啡只喝冰美式，不加糖不加奶…"
                  className="flex-1 h-10 px-3.5 rounded-xl text-sm bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                />
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
                  className="h-10 px-3 rounded-xl text-xs bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={newPrivacy}
                  onChange={(e) => setNewPrivacy(e.target.value as PrivacyLevel)}
                  className="h-10 px-3 rounded-xl text-xs bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)]"
                >
                  <option value="private">私密（仅私聊）</option>
                  <option value="group">群内可用</option>
                  <option value="public">公开（名片可见）</option>
                </select>
                <button
                  type="submit"
                  disabled={!newContent.trim()}
                  className="h-10 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  写入记忆
                </button>
              </div>
            </form>

            {/* Filter & Search Row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-list)] border border-[var(--border-hairline)] self-start">
                {(
                  [
                    { id: 'all', label: '全部' },
                    { id: 'private', label: '私密' },
                    { id: 'group', label: '群内可用' },
                    { id: 'public', label: '公开' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPrivacyFilter(item.id)}
                    className={`h-7 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      privacyFilter === item.id
                        ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="筛选记忆内容或分类…"
                  className="w-full h-8 pl-8 pr-3 rounded-lg text-xs bg-[var(--surface-list)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            {/* Clean Hairline List of Memory Cards */}
            {filteredMemories.length === 0 ? (
              <div className="py-16 text-center space-y-3 border-t border-[var(--border-hairline)]">
                <p className="text-sm text-[var(--text-secondary)]">当前筛选条件下暂无记忆条目</p>
                <button
                  type="button"
                  onClick={() => setTab('migrate')}
                  className="h-9 px-4 rounded-xl text-xs font-medium bg-[var(--accent)] text-white"
                >
                  从 ChatGPT / Claude / DeepSeek 迁移旧记忆
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
                {filteredMemories.map((mem) => (
                  <div
                    key={mem.id}
                    className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-[15px] text-[var(--text-primary)] leading-relaxed">
                        {mem.content}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                        <span>{mem.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>{mem.source === 'migrated' ? '迁移导入' : '手动写入'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{mem.updatedAt}</span>
                        <span aria-hidden="true">·</span>
                        <span style={{ color: PRIVACY_META[mem.privacy].color }}>
                          {PRIVACY_META[mem.privacy].desc}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-list)] border border-[var(--border-hairline)]">
                        {(['private', 'group', 'public'] as PrivacyLevel[]).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() => {
                              setPrivacyLevel(mem.id, lvl);
                              flash(`已切换为「${PRIVACY_META[lvl].label}」`);
                            }}
                            className={`h-7 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                              mem.privacy === lvl
                                ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            {PRIVACY_META[lvl].label}
                          </button>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          dispatch({ type: 'DELETE_MEMORY', id: mem.id });
                          flash('已删除该条记忆');
                        }}
                        title="删除记忆"
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-red-400 hover:bg-[var(--surface-list)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Memory Migration Wizard */
          <div className="max-w-4xl mx-auto space-y-6">
            <div className="space-y-2 pb-5 border-b border-[var(--border-hairline)]">
              <h2 className="text-lg font-semibold text-[var(--text-primary)]">
                从旧平台一键迁移长期记忆
              </h2>
              <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                支持 OpenAI（<code className="font-mono-num text-xs">conversations.json</code>）、Claude、DeepSeek 导出包或直接粘贴一段历史对话。系统自动按隐私最小化原则提炼结构化记忆卡，供你逐条复核确认后再入库。
              </p>
              <div className="flex items-center gap-1.5 text-xs text-[var(--ai-accent)] pt-1">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>隐私硬约束：原始导出文件仅在当前浏览器内存中解析，绝不落服务端长期存储。</span>
              </div>
            </div>

            {/* Step 1: Upload or Paste */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="h-9 px-3.5 rounded-xl bg-[var(--surface-list)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-xs font-medium text-[var(--text-primary)] inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  选择导出文件（JSON / MD / TXT）
                  <input
                    type="file"
                    accept=".json,.md,.txt,application/json,text/plain"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setRawImportText(SAMPLE_EXPORT_TEXT);
                    setImportMeta('已载入示例 ChatGPT 对话片段（含健康隐私与偏好信息）');
                    setExtractError(null);
                  }}
                  className="h-9 px-3 rounded-xl text-xs font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] inline-flex items-center gap-1.5 transition-colors"
                >
                  <FileText className="w-3.5 h-3.5" />
                  填入示范对话片段体验
                </button>
              </div>

              {importMeta && (
                <div className="text-xs text-[var(--text-secondary)]">{importMeta}</div>
              )}

              <textarea
                rows={7}
                value={rawImportText}
                onChange={(e) => setRawImportText(e.target.value)}
                placeholder="在此粘贴与 ChatGPT / Claude / DeepSeek 的历史对话片段，或通过上方按钮本地解析导出文件…"
                className="w-full p-4 rounded-2xl text-sm bg-[var(--surface-list)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] leading-relaxed"
              />

              {extractError && (
                <div className="text-xs text-red-400">{extractError}</div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void handleRunExtract()}
                  disabled={!rawImportText.trim() || extracting}
                  className="h-10 px-5 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-2"
                >
                  {extracting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {extracting ? '正在结构化提炼并分级…' : '提炼候选记忆卡'}
                </button>
              </div>
            </div>

            {/* Step 2: Review Extracted Candidates */}
            {candidates.length > 0 && (
              <div className="pt-6 border-t border-[var(--border-hairline)] space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                      复核候选记忆卡（共 {candidates.length} 条）
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5">
                      健康、住址、财务等敏感项已默认设为「私密」，你可以逐条修改分级或取消勾选。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleConfirmImport}
                    disabled={candidates.filter((c) => c.selected).length === 0}
                    className="h-9 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Check className="w-3.5 h-3.5" />
                    确认导入所选（{candidates.filter((c) => c.selected).length}）
                  </button>
                </div>

                <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
                  {candidates.map((cand) => (
                    <div key={cand.id} className="py-4 flex flex-col md:flex-row md:items-start gap-3">
                      <button
                        type="button"
                        onClick={() =>
                          setCandidates((prev) =>
                            prev.map((x) =>
                              x.id === cand.id ? { ...x, selected: !x.selected } : x
                            )
                          )
                        }
                        aria-label="勾选导入"
                        className={`mt-1 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          cand.selected
                            ? 'bg-[var(--accent)] border-[var(--accent)] text-white'
                            : 'border-[var(--border-strong)] text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </button>

                      <div className="flex-1 min-w-0 space-y-2">
                        <input
                          type="text"
                          value={cand.content}
                          onChange={(e) =>
                            setCandidates((prev) =>
                              prev.map((x) =>
                                x.id === cand.id ? { ...x, content: e.target.value } : x
                              )
                            )
                          }
                          className="w-full px-3 py-1.5 rounded-lg text-sm bg-[var(--surface-list)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                        />
                        <div className="text-xs text-[var(--text-muted)] flex flex-wrap items-center gap-2">
                          <span>分类：{cand.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>分级建议理由：{cand.reason}</span>
                        </div>
                      </div>

                      <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-list)] border border-[var(--border-hairline)] shrink-0 self-start">
                        {(['private', 'group', 'public'] as PrivacyLevel[]).map((lvl) => (
                          <button
                            key={lvl}
                            type="button"
                            onClick={() =>
                              setCandidates((prev) =>
                                prev.map((x) =>
                                  x.id === cand.id ? { ...x, suggestedPrivacy: lvl } : x
                                )
                              )
                            }
                            className={`h-7 px-2.5 rounded-md text-xs font-medium whitespace-nowrap ${
                              cand.suggestedPrivacy === lvl
                                ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {PRIVACY_META[lvl].label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {notice && (
        <div className="fixed bottom-18 md:bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] shadow-xl z-50">
          {notice}
        </div>
      )}
    </div>
  );
}
