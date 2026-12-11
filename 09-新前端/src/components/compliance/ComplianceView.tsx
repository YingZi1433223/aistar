import React, { useState } from 'react';
import { ShieldCheck, Plus, X, Check, Ban, AlertTriangle } from 'lucide-react';
import { useAistarStore } from '../../store/useAistarStore';
import { MentionPermission } from '../../types/aistar';
import { Avatar } from '../common/Avatar';

const PERM_LABELS: Record<MentionPermission, string> = {
  owner_only: '仅主人自己',
  friends: '仅好友可 @',
  everyone: '群内所有人',
};

const OUTCOME_META = {
  allowed: { label: '放行调用', color: '#16A34A' },
  blocked_permission: { label: '越权拦截', color: '#D97706' },
  blocked_quota: { label: '配额拦截', color: '#DC2626' },
  blocked_moderation: { label: '审核拦截', color: '#DC2626' },
};

export function ComplianceView() {
  const { state, dispatch } = useAistarStore();
  const [newWord, setNewWord] = useState('');
  const [notice, setNotice] = useState<string | null>(null);

  const flash = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 2400);
  };

  const handleAddWord = (e: React.FormEvent) => {
    e.preventDefault();
    const w = newWord.trim();
    if (!w || state.moderation.blockedWords.includes(w)) return;
    dispatch({
      type: 'UPDATE_MODERATION',
      patch: { blockedWords: [...state.moderation.blockedWords, w] },
    });
    setNewWord('');
    flash(`已将「${w}」加入本地审核拦截词表`);
  };

  const handleRemoveWord = (word: string) => {
    dispatch({
      type: 'UPDATE_MODERATION',
      patch: {
        blockedWords: state.moderation.blockedWords.filter((w) => w !== word),
      },
    });
  };

  return (
    <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[var(--surface-chat)] pb-14 md:pb-0">
      <header className="h-14 px-5 md:px-8 flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--surface-list)] shrink-0">
        <h1 className="text-[15px] font-semibold text-[var(--text-primary)] whitespace-nowrap">
          配额防火墙、隐私与合规中心
        </h1>
        <span className="text-xs font-mono-num text-[var(--text-muted)]">
          本月估算 ¥{state.monthlyRmb.toFixed(4)} · {state.monthlyTokens.toLocaleString()} tok
        </span>
      </header>

      <div className="flex-1 overflow-y-auto px-5 md:px-8 py-6">
        <div className="max-w-5xl mx-auto space-y-10">
          {/* Section 1: Ownership Authorization & Quota Firewall */}
          <section className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                01. AI 所有权授权与配额防火墙
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                由所有权模型派生的第一道防线：决定谁能 @ 你的 AI 以及每日最高调用次数，防止在混居群中被无节制消耗账单。以下改动会即时生效于群聊。
              </p>
            </div>

            <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
              {state.companions.map((comp) => (
                <div
                  key={comp.id}
                  className="py-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center"
                >
                  <div className="lg:col-span-4 flex items-center gap-3">
                    <Avatar
                      src={comp.avatar}
                      alt={comp.name}
                      fallbackText={comp.name}
                      size="md"
                      isAi
                      scaleCrop={comp.avatarScale}
                      accentColor={comp.accentColor}
                    />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[var(--text-primary)]">
                        {comp.name}
                        <span className="text-xs font-normal text-[var(--text-muted)] ml-1.5">
                          主人：{comp.ownerName}
                        </span>
                      </div>
                      <div className="text-xs text-[var(--text-muted)] font-mono-num">
                        今日已用 {comp.quota.usedToday} / 上限 {comp.quota.dailyLimit} 次
                      </div>
                    </div>
                  </div>

                  {/* Mention Permission Control */}
                  <div className="lg:col-span-4">
                    <div className="text-[11px] text-[var(--text-muted)] mb-1">允许谁在群聊中 @</div>
                    <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-list)] border border-[var(--border-hairline)]">
                      {(['owner_only', 'friends', 'everyone'] as MentionPermission[]).map((perm) => (
                        <button
                          key={perm}
                          type="button"
                          onClick={() => {
                            dispatch({
                              type: 'UPDATE_COMPANION_QUOTA',
                              companionId: comp.id,
                              patch: { mentionPermission: perm },
                            });
                            flash(`已将「${comp.name}」的调用权限设为：${PERM_LABELS[perm]}`);
                          }}
                          className={`h-7 px-2.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                            comp.quota.mentionPermission === perm
                              ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)]'
                              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {PERM_LABELS[perm]}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Daily Quota Adjuster */}
                  <div className="lg:col-span-4 flex items-center justify-between lg:justify-end gap-4">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[var(--text-muted)]">日上限</span>
                      <input
                        type="number"
                        min={1}
                        max={200}
                        value={comp.quota.dailyLimit}
                        onChange={(e) => {
                          const val = Math.max(1, Math.min(200, Number(e.target.value) || 1));
                          dispatch({
                            type: 'UPDATE_COMPANION_QUOTA',
                            companionId: comp.id,
                            patch: { dailyLimit: val },
                          });
                        }}
                        className="w-16 h-8 px-2 rounded-lg text-xs font-mono-num bg-[var(--surface-list)] border border-[var(--border-hairline)] text-[var(--text-primary)] text-right"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        dispatch({
                          type: 'UPDATE_COMPANION_QUOTA',
                          companionId: comp.id,
                          patch: { usedToday: 0 },
                        });
                        flash(`已重置「${comp.name}」今日已用配额`);
                      }}
                      className="h-8 px-2.5 rounded-lg text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] bg-[var(--surface-list)] border border-[var(--border-hairline)] whitespace-nowrap"
                    >
                      清零计数
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Section 2: Group Invite Approvals (Owner Consent) */}
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              02. 拉入群聊的主人审批
            </h2>
            <div className="divide-y divide-[var(--border-hairline)] border-t border-b border-[var(--border-hairline)]">
              {state.pendingInvites.map((inv) => (
                <div
                  key={inv.id}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <div className="text-sm text-[var(--text-primary)]">
                      <strong>{inv.requesterName}</strong> 请求将你的 AI「{inv.companionName}」拉入群聊
                      「{inv.targetGroupName}」
                    </div>
                    <div className="text-xs text-[var(--text-muted)] font-mono-num">
                      当前群人数 {inv.memberCount} / 50 上限 · 同意后自动沿用你的私密记忆隔离与日配额
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {inv.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            dispatch({ type: 'DECIDE_INVITE', inviteId: inv.id, decision: 'rejected' });
                            flash('已拒绝该拉群请求');
                          }}
                          className="h-8 px-3 rounded-lg text-xs text-[var(--text-secondary)] bg-[var(--surface-list)] border border-[var(--border-hairline)] inline-flex items-center gap-1"
                        >
                          <Ban className="w-3.5 h-3.5" />
                          拒绝
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            dispatch({ type: 'DECIDE_INVITE', inviteId: inv.id, decision: 'approved' });
                            flash(`已同意「${inv.companionName}」加入「${inv.targetGroupName}」`);
                          }}
                          className="h-8 px-3 rounded-lg text-xs font-medium bg-[var(--accent)] text-white inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          同意加入
                        </button>
                      </>
                    ) : (
                      <span className="text-xs text-[var(--text-muted)]">
                        {inv.status === 'approved' ? '已同意并建群' : '已拒绝'}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Section 3: Compliance Guardrails & Local Moderation Hook */}
          <section className="space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                03. 内容审核钩子与合规开关
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                对应原仓库 <code className="font-mono-num">moderation.mjs</code> 审核钩子与国内深度合成标识要求。本地词表仅作演示与兜底，公网放量前必须接入阿里云内容安全或腾讯天御上游判定接口。
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 py-2">
              <label className="p-4 rounded-xl bg-[var(--surface-list)] border border-[var(--border-hairline)] flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">AI 身份显式标识</div>
                  <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                    每条 AI 回复标注「AI 生成」与主人归属，不伪装人类
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={state.moderation.showAiWatermark}
                  onChange={(e) =>
                    dispatch({
                      type: 'UPDATE_MODERATION',
                      patch: { showAiWatermark: e.target.checked },
                    })
                  }
                  className="mt-0.5 accent-[var(--accent)]"
                />
              </label>

              <label className="p-4 rounded-xl bg-[var(--surface-list)] border border-[var(--border-hairline)] flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">群聊私密记忆硬隔离</div>
                  <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                    在前端与服务端双层过滤 private 记忆，物理杜绝泄密
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={state.moderation.strictPrivateIsolation}
                  onChange={(e) =>
                    dispatch({
                      type: 'UPDATE_MODERATION',
                      patch: { strictPrivateIsolation: e.target.checked },
                    })
                  }
                  className="mt-0.5 accent-[var(--accent)]"
                />
              </label>

              <label className="p-4 rounded-xl bg-[var(--surface-list)] border border-[var(--border-hairline)] flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-[var(--text-primary)]">本地敏感词拦截钩子</div>
                  <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                    发送前预检词表，命中即阻断并写入下方审计记录
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={state.moderation.enabled}
                  onChange={(e) =>
                    dispatch({
                      type: 'UPDATE_MODERATION',
                      patch: { enabled: e.target.checked },
                    })
                  }
                  className="mt-0.5 accent-[var(--accent)]"
                />
              </label>
            </div>

            {/* Editable Blocked Word List */}
            <div className="p-4 rounded-xl bg-[var(--surface-list)] border border-[var(--border-hairline)] space-y-3">
              <form onSubmit={handleAddWord} className="flex gap-2">
                <input
                  type="text"
                  value={newWord}
                  onChange={(e) => setNewWord(e.target.value)}
                  placeholder="添加本地拦截测试词（添加后在聊天输入即可测试拦截）…"
                  className="flex-1 h-9 px-3 rounded-lg text-xs bg-[var(--surface-chat)] border border-[var(--border-hairline)] text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="submit"
                  className="h-9 px-3.5 rounded-lg text-xs font-medium bg-[var(--surface-elevated)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] text-[var(--text-primary)] inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  添加词条
                </button>
              </form>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[var(--text-secondary)]">
                {state.moderation.blockedWords.map((word) => (
                  <span key={word} className="inline-flex items-center gap-1">
                    <span>{word}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveWord(word)}
                      aria-label={`移除 ${word}`}
                      className="text-[var(--text-muted)] hover:text-red-400"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* Section 4: Business & Key Economics Comparison Table */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  04. 商业模式与合规阶段对照（内测零资金流原则）
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  所有模型推理通过服务端代理安全托管，前端不存储明文密钥；正式收费严格前置 ICP 许可证与大模型登记。
                </p>
              </div>
            </div>

            <div className="overflow-x-auto border-t border-b border-[var(--border-hairline)]">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                    <th className="py-3 pr-4 font-medium">阶段与方案</th>
                    <th className="py-3 px-4 font-medium">目标用户</th>
                    <th className="py-3 px-4 font-medium">推理成本归属</th>
                    <th className="py-3 px-4 font-medium">配额与限制</th>
                    <th className="py-3 pl-4 font-medium">合规前置条件</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)] text-[var(--text-secondary)]">
                  <tr>
                    <td className="py-3 pr-4 font-medium text-[var(--text-primary)]">内测 BYOK 托管</td>
                    <td className="py-3 px-4">已有 Key 的早期极客</td>
                    <td className="py-3 px-4">用户自付厂商（平台 ¥0）</td>
                    <td className="py-3 px-4 font-mono-num">50 人群上限 · 自定义日配额</td>
                    <td className="py-3 pl-4">邀请码小范围闭环、不收费</td>
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-medium text-[var(--text-primary)]">新客试用钩子</td>
                    <td className="py-3 px-4">无 Key 观望好友</td>
                    <td className="py-3 px-4">平台严格限额补贴</td>
                    <td className="py-3 px-4 font-mono-num">3 天 / 30 条/天 · 到期锁对话不锁记忆</td>
                    <td className="py-3 pl-4">记忆沉没成本引导转化</td>
                  </tr>
                  <tr>
                    <td className="py-3 pr-4 font-medium text-[var(--text-primary)]">正式订阅 VIP</td>
                    <td className="py-3 px-4">成熟社交与陪伴用户</td>
                    <td className="py-3 px-4">平台打包对话服务（非转售 Key）</td>
                    <td className="py-3 px-4 font-mono-num">按月订阅（杜绝预付卡余额风险）</td>
                    <td className="py-3 pl-4">ICP 许可证 + 算法/大模型登记 + 上游审核</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          {/* Section 5: Real-Time Audit Log Table */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--text-primary)]">
                05. 调用与越权审计日志
              </h2>
              <span className="text-xs text-[var(--text-muted)] font-mono-num">
                最近 {state.auditLogs.length} 条记录
              </span>
            </div>

            <div className="overflow-x-auto border-t border-b border-[var(--border-hairline)]">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[var(--text-muted)]">
                    <th className="py-2.5 pr-4 font-medium">时间</th>
                    <th className="py-2.5 px-3 font-medium">结果</th>
                    <th className="py-2.5 px-3 font-medium">目标 AI（主人）</th>
                    <th className="py-2.5 px-3 font-medium">触发人 · 会话</th>
                    <th className="py-2.5 px-3 font-medium">详情</th>
                    <th className="py-2.5 pl-3 font-medium text-right">消耗估算</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {state.auditLogs.map((log) => {
                    const meta = OUTCOME_META[log.outcome];
                    return (
                      <tr key={log.id} className="hover:bg-[var(--surface-list)]/60">
                        <td className="py-2.5 pr-4 font-mono-num text-[var(--text-muted)] whitespace-nowrap">
                          {new Date(log.timestamp).toLocaleTimeString('zh-CN', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                            hour12: false,
                          })}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap font-medium" style={{ color: meta.color }}>
                          <span className="inline-flex items-center gap-1">
                            {log.outcome === 'allowed' ? (
                              <ShieldCheck className="w-3.5 h-3.5" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            )}
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text-primary)] whitespace-nowrap">
                          {log.companionName}
                          <span className="text-[var(--text-muted)]">（{log.ownerName}）</span>
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text-secondary)] whitespace-nowrap">
                          {log.triggeredBy} · {log.conversationTitle}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--text-secondary)]">{log.detail}</td>
                        <td className="py-2.5 pl-3 text-right font-mono-num text-[var(--text-muted)] whitespace-nowrap">
                          {log.tokens ? `${log.tokens} tok · ¥${(log.estimatedRmb || 0).toFixed(5)}` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>

      {notice && (
        <div className="fixed bottom-18 md:bottom-6 left-1/2 -translate-x-1/2 px-4 py-2 rounded-xl bg-[var(--surface-elevated)] border border-[var(--border-strong)] text-xs text-[var(--text-primary)] shadow-xl z-50">
          {notice}
        </div>
      )}
    </div>
  );
}
