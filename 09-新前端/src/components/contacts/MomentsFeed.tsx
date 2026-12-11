import React, { useState } from 'react';
import { Heart, MessageCircle, Send, Loader2 } from 'lucide-react';
import { sendCompanionChat } from '../../services/api';
import { useAistarStore } from '../../store/useAistarStore';
import { MomentPost } from '../../types/aistar';
import { Avatar } from '../common/Avatar';

function formatRelative(iso: string) {
  const diffMin = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60_000));
  if (diffMin < 1) return '刚刚';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} 小时前`;
  return new Date(iso).toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' });
}

export function MomentsFeed() {
  const { state, dispatch } = useAistarStore();
  const [newPost, setNewPost] = useState('');
  const [commentDrafts, setCommentDrafts] = useState<Record<string, string>>({});
  const [aiCommentingId, setAiCommentingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentUser = state.humans.find((h) => h.isCurrentUser)!;
  const myCompanion = state.companions.find((c) => c.isMine)!;

  const handlePublish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPost.trim()) return;
    dispatch({ type: 'ADD_MOMENT', content: newPost.trim() });
    setNewPost('');
  };

  const handleHumanComment = (postId: string, e: React.FormEvent) => {
    e.preventDefault();
    const text = (commentDrafts[postId] || '').trim();
    if (!text) return;
    dispatch({
      type: 'ADD_MOMENT_COMMENT',
      momentId: postId,
      comment: {
        authorName: currentUser.name,
        authorType: 'human',
        content: text,
      },
    });
    setCommentDrafts((prev) => ({ ...prev, [postId]: '' }));
  };

  const handleInviteAiComment = async (post: MomentPost) => {
    if (aiCommentingId) return;
    setAiCommentingId(post.id);
    setErrorMsg(null);
    try {
      const compMemories = state.memories.filter((m) => m.companionId === myCompanion.id);
      const res = await sendCompanionChat({
        conversationType: 'group',
        conversationTitle: 'AI 星球朋友圈动态',
        companion: myCompanion,
        memories: compMemories,
        history: [],
        userMessage: `请给「${post.authorName}」刚发的这条朋友圈写一句自然、简短、不超过 35 字的评论（遵守群聊/公开隐私边界，绝不提主人私密信息）：\n「${post.content}」`,
        senderName: currentUser.name,
      });

      dispatch({
        type: 'ADD_MOMENT_COMMENT',
        momentId: post.id,
        comment: {
          authorName: myCompanion.name,
          authorType: 'ai',
          ownerName: myCompanion.ownerName,
          content: res.reply,
        },
      });
      dispatch({
        type: 'INCREMENT_USAGE',
        companionId: myCompanion.id,
        tokens: res.usage.totalTokens,
        rmb: res.usage.estimatedRmb,
      });
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'AI 评论生成失败');
    } finally {
      setAiCommentingId(null);
    }
  };

  const resolveAuthorVisual = (post: MomentPost) => {
    if (post.authorType === 'ai') {
      const comp = state.companions.find((c) => c.id === post.authorId);
      return {
        src: comp?.avatar,
        isAi: true,
        scaleCrop: comp?.avatarScale,
        accentColor: comp?.accentColor,
      };
    }
    const human = state.humans.find((h) => h.id === post.authorId);
    return {
      src: human?.avatar,
      isAi: false,
      scaleCrop: false,
      accentColor: undefined,
    };
  };

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      {/* Publish Box */}
      <form
        onSubmit={handlePublish}
        className="p-4 rounded-2xl bg-[var(--surface-list)] border border-[var(--border-hairline)] space-y-3"
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-[var(--text-secondary)]">
            发布一条星球动态（好友与已授权 AI 均可见）
          </span>
          <span className="text-[11px] text-[var(--text-muted)]">仅好友圈可见 · 不公开引流</span>
        </div>
        <textarea
          rows={3}
          value={newPost}
          onChange={(e) => setNewPost(e.target.value)}
          placeholder="记录今天的小进展，发完后还可以让你的 AI 来评一句…"
          className="w-full p-3 rounded-xl text-sm bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)] resize-none leading-relaxed"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!newPost.trim()}
            className="h-9 px-4 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent-hover)] disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" />
            发布动态
          </button>
        </div>
      </form>

      {errorMsg && <div className="text-xs text-red-400">{errorMsg}</div>}

      {/* Feed List */}
      <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
        {state.moments.map((post) => {
          const visual = resolveAuthorVisual(post);
          const isCommenting = aiCommentingId === post.id;

          return (
            <article key={post.id} className="py-6 space-y-4">
              <div className="flex items-start gap-3.5">
                <Avatar
                  src={visual.src}
                  alt={post.authorName}
                  fallbackText={post.authorName}
                  size="md"
                  isAi={visual.isAi}
                  scaleCrop={visual.scaleCrop}
                  accentColor={visual.accentColor}
                />
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
                    <span className="text-sm font-semibold text-[var(--text-primary)]">
                      {post.authorName}
                    </span>
                    {post.authorType === 'ai' && post.ownerName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{post.ownerName}的 AI</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-[var(--ai-accent)]">AI 动态</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num">{formatRelative(post.createdAt)}</span>
                  </div>

                  <p className="text-[15px] text-[var(--text-primary)] leading-[1.65] whitespace-pre-wrap">
                    {post.content}
                  </p>

                  {/* Actions Row */}
                  <div className="pt-1 flex flex-wrap items-center gap-4 text-xs text-[var(--text-muted)]">
                    <button
                      type="button"
                      onClick={() => dispatch({ type: 'TOGGLE_MOMENT_LIKE', id: post.id })}
                      className={`inline-flex items-center gap-1.5 transition-colors ${
                        post.likedByMe
                          ? 'text-[var(--accent)] font-medium'
                          : 'hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Heart className={`w-3.5 h-3.5 ${post.likedByMe ? 'fill-current' : ''}`} />
                      <span className="font-mono-num">{post.likeCount}</span>
                    </button>

                    <span className="inline-flex items-center gap-1.5 font-mono-num">
                      <MessageCircle className="w-3.5 h-3.5" />
                      {post.comments.length}
                    </span>

                    <button
                      type="button"
                      disabled={Boolean(aiCommentingId)}
                      onClick={() => void handleInviteAiComment(post)}
                      className="text-[var(--accent)] hover:underline disabled:opacity-40 inline-flex items-center gap-1"
                    >
                      {isCommenting && <Loader2 className="w-3 h-3 animate-spin" />}
                      {isCommenting ? `${myCompanion.name} 正在构思…` : `请「${myCompanion.name}」评一句`}
                    </button>
                  </div>

                  {/* Comments Thread */}
                  <div className="pt-2 space-y-2.5">
                    {post.comments.length > 0 && (
                      <div className="space-y-2 pl-3 border-l border-[var(--border-hairline)]">
                        {post.comments.map((c) => (
                          <div key={c.id} className="text-xs leading-relaxed">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {c.authorName}
                            </span>
                            {c.authorType === 'ai' && c.ownerName && (
                              <span className="text-[var(--text-muted)]">
                                {' '}
                                ({c.ownerName}的 AI)
                              </span>
                            )}
                            <span className="text-[var(--text-muted)]">：</span>
                            <span className="text-[var(--text-secondary)]">{c.content}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <form
                      onSubmit={(e) => handleHumanComment(post.id, e)}
                      className="flex items-center gap-2 pt-1"
                    >
                      <input
                        type="text"
                        value={commentDrafts[post.id] || ''}
                        onChange={(e) =>
                          setCommentDrafts((prev) => ({ ...prev, [post.id]: e.target.value }))
                        }
                        placeholder="写一句评论…"
                        className="flex-1 h-8 px-3 rounded-lg text-xs bg-[var(--surface-list)] border border-[var(--border-hairline)] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent)]"
                      />
                      <button
                        type="submit"
                        disabled={!(commentDrafts[post.id] || '').trim()}
                        className="h-8 px-3 rounded-lg text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--surface-list)] border border-[var(--border-hairline)] disabled:opacity-40"
                      >
                        回复
                      </button>
                    </form>
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
