import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { api, isReal } from '../../services/real';

interface WalletPayload {
  wallet: { credits: number; spent: number };
  member: { tier: string; until: number } | null;
  plans: Array<{ id: string; name: string; price: number; days: number; credits: number }>;
  orders: Array<{ id: string; planId: string; amount: number; status: string; createdAt: number; payMode: string; hasQr: boolean }>;
  draw: { ready: boolean; price: number };
  pay: { online: boolean };
  freeCredits: number;
  ledger: Array<{ id: string; kind: string; amount: number; note: string; ts: number }>;
}

const planName = (id: string) => (id === 'pro_year' ? '年卡' : id === 'pro_month' ? '月卡' : id);

function day(ts: number) {
  const d = new Date(ts);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

export function WalletModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [data, setData] = useState<WalletPayload | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const [code, setCode] = useState('');
  const [order, setOrder] = useState<{ id: string; amount: number; note: string; qr?: string } | null>(null);

  const load = useCallback(async () => {
    if (!isReal()) return;
    try {
      setData(await api<WalletPayload>('/api/wallet'));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '拿不到钱包');
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setMsg('');
    setOrder(null);
    void load();
  }, [open, load]);

  if (!open) return null;

  const buy = async (planId: string) => {
    setBusy(planId);
    setMsg('');
    try {
      const r = await api<{ order: { id: string; amount: number }; qr: string; note: string }>('/api/order', { planId });
      setOrder({ id: r.order.id, amount: r.order.amount, note: r.note, qr: r.qr || '' });
      setMsg(r.note);
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '下单失败');
    } finally {
      setBusy('');
    }
  };

  const iPaid = async () => {
    if (!order) return;
    setBusy('paid');
    try {
      await api('/api/order/claim', { orderId: order.id });
      const r = await api<{ paid: boolean; note: string }>('/api/order/check', { orderId: order.id });
      setMsg(r.note || (r.paid ? '到账了' : '还没到账'));
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '查单失败');
    } finally {
      setBusy('');
    }
  };

  const redeem = async () => {
    if (!code.trim()) return setMsg('先填兑换码');
    setBusy('redeem');
    try {
      const r = await api<{ note: string }>('/api/redeem', { code: code.trim() });
      setMsg(r.note || '兑换成功');
      setCode('');
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : '兑换失败');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-5" onClick={onClose}>
      <div
        className="w-full max-w-md max-h-[82vh] overflow-y-auto rounded-2xl bg-[var(--surface)] border border-[var(--border-hairline)] p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="text-sm font-semibold text-[var(--text-primary)]">额度与会员</div>
          <button type="button" onClick={onClose} className="text-[var(--text-muted)] hover:text-[var(--text-primary)]">
            <X size={16} />
          </button>
        </div>

        {!isReal() && (
          <div className="text-xs text-[var(--text-muted)]">演示模式：登录后才有真钱包。</div>
        )}

        {data && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="p-3 rounded-xl bg-[var(--surface-list)] border border-[var(--border-hairline)]">
                <div className="text-[11px] text-[var(--text-muted)]">余额</div>
                <div className="text-lg font-semibold text-[var(--text-primary)] font-mono-num">¥{data.wallet.credits.toFixed(2)}</div>
              </div>
              <div className="p-3 rounded-xl bg-[var(--surface-list)] border border-[var(--border-hairline)]">
                <div className="text-[11px] text-[var(--text-muted)]">会员</div>
                <div className="text-sm font-semibold text-[var(--text-primary)]">
                  {data.member ? planName(data.member.tier === 'pro' ? 'pro_month' : data.member.tier) + ' · 到 ' + day(data.member.until) : '未开通'}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] text-[var(--text-muted)]">买套餐（会员半价画图、额度按 token 扣）</div>
              <div className="grid grid-cols-2 gap-2">
                {data.plans.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={busy === p.id}
                    onClick={() => void buy(p.id)}
                    className="p-3 rounded-xl text-left bg-[var(--surface-elevated)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] disabled:opacity-50"
                  >
                    <div className="text-sm font-semibold text-[var(--text-primary)]">{p.name}</div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      ¥{p.price} · {p.days} 天
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {order && (
              <div className="p-3 rounded-xl bg-[var(--surface-list)] border border-[var(--border-hairline)] space-y-2">
                <div className="text-[11px] text-[var(--text-muted)]">
                  订单 {order.id} · ¥{order.amount}
                </div>
                {order.qr ? (
                  <img src={order.qr} alt="支付二维码" className="w-40 h-40 rounded-lg bg-white p-1 mx-auto" />
                ) : null}
                <button
                  type="button"
                  disabled={busy === 'paid'}
                  onClick={() => void iPaid()}
                  className="w-full h-9 rounded-lg text-xs font-medium bg-[var(--accent)] text-white disabled:opacity-50"
                >
                  我付好了
                </button>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-[11px] text-[var(--text-muted)]">兑换码</div>
              <div className="flex items-center gap-2">
                <input
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  placeholder="lan-xxxxxx"
                  className="flex-1 h-9 px-3 rounded-lg bg-[var(--surface-list)] border border-[var(--border-hairline)] text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  disabled={busy === 'redeem'}
                  onClick={() => void redeem()}
                  className="h-9 px-3 rounded-lg text-xs font-medium bg-[var(--surface-elevated)] border border-[var(--border-hairline)] text-[var(--text-primary)] disabled:opacity-50"
                >
                  兑换
                </button>
              </div>
            </div>

            {data.ledger.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] text-[var(--text-muted)]">最近流水</div>
                {data.ledger.slice(0, 6).map((l) => (
                  <div key={l.id} className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                    <span className="truncate">{l.note || l.kind}</span>
                    <span className="font-mono-num shrink-0 ml-2">{l.amount > 0 ? '+' : ''}{l.amount.toFixed(2)}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="text-[11px] text-[var(--text-muted)] leading-relaxed">
              {data.pay.online
                ? '在线支付已接：扫码后点「我付好了」会自动查单。'
                : '支付通道还没接通：用兑换码，或让管理员确认订单。'}
              {data.draw.ready ? ' 画图按 ¥' + data.draw.price.toFixed(2) + '/张 扣。' : ' 画图还没配 Key。'}
            </div>
          </>
        )}

        {msg && <div className="text-[11px] text-[var(--accent)]">{msg}</div>}
      </div>
    </div>
  );
}
