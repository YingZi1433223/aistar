import { useState } from 'react';
import { login, register } from '../../services/real';

// 登录/注册门：没有 token 就不渲染整个 App。样式复用全局 CSS 变量，跟随主题。
export function LoginScreen({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [pwd, setPwd] = useState('');
  const [nick, setNick] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (busy) return;
    const n = name.trim();
    if (n.length < 3) {
      setErr('账号至少 3 位');
      return;
    }
    if (pwd.length < 6) {
      setErr('密码至少 6 位');
      return;
    }
    setBusy(true);
    setErr('');
    try {
      if (mode === 'login') {
        const r = await login(n, pwd);
        if (r.mustChange) window.alert('初始密码是手机号后六位，进去以后记得改一下');
      } else {
        await register(n, pwd, nick.trim());
      }
      onDone();
    } catch (e) {
      setErr(e instanceof Error ? e.message : '出了点问题');
    } finally {
      setBusy(false);
    }
  };

  const tab = (m: 'login' | 'register', label: string) => (
    <button
      type="button"
      onClick={() => {
        setMode(m);
        setErr('');
      }}
      className={
        'flex-1 h-[38px] rounded-[11px] text-[13px] transition ' +
        (mode === m ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] shadow-[0_1px_0_rgba(255,255,255,.06)_inset]' : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]')
      }
    >
      {label}
    </button>
  );

  return (
    <div className="min-h-[100dvh] w-full flex items-center justify-center bg-[var(--bg)] px-5">
      <div className="w-full max-w-[400px] rounded-[22px] border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-6 shadow-[0_24px_60px_rgba(0,0,0,.35)]">
        <div className="mx-auto mb-4 h-14 w-14 rounded-full bg-gradient-to-br from-[#7c8cff] to-[#c58bff] shadow-[0_0_24px_rgba(124,140,255,.45)]" />
        <h1 className="text-center text-[22px] font-semibold text-[var(--text-primary)]">AI 星球</h1>
        <p className="mt-2 mb-6 text-center text-[13px] text-[var(--text-muted)]">你的 AI，有自己的位置</p>

        <div className="mb-5 flex gap-1 rounded-[14px] bg-[var(--surface-list)] p-1">
          {tab('login', '登录')}
          {tab('register', '注册')}
        </div>

        <label className="mb-2 block text-[12px] text-[var(--text-muted)]">账号</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="3-20 位：字母、数字、下划线或中文"
          className="mb-4 h-12 w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--surface-list)] px-3.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
        />

        <label className="mb-2 block text-[12px] text-[var(--text-muted)]">密码</label>
        <input
          type="password"
          value={pwd}
          onChange={(e) => setPwd(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
          placeholder="至少 6 位"
          className="h-12 w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--surface-list)] px-3.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
        />

        {mode === 'register' && (
          <>
            <label className="mt-4 mb-2 block text-[12px] text-[var(--text-muted)]">昵称（可以不填）</label>
            <input
              value={nick}
              onChange={(e) => setNick(e.target.value)}
              placeholder="别人看到的名字"
              className="h-12 w-full rounded-[12px] border border-[var(--border-hairline)] bg-[var(--surface-list)] px-3.5 text-[14px] text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
            />
          </>
        )}

        {err && <div className="mt-3 text-[12.5px] text-[#ff8f9c]">{err}</div>}

        <button
          type="button"
          disabled={busy}
          onClick={() => void submit()}
          className="mt-5 h-12 w-full rounded-[12px] bg-gradient-to-r from-[#7c8cff] to-[#a486ff] text-[16px] font-medium text-white disabled:opacity-60"
        >
          {busy ? '等一下…' : mode === 'login' ? '登录' : '注册并进入'}
        </button>

        <p className="mt-4 text-center text-[12px] leading-relaxed text-[var(--text-muted)]">
          还没有账号？点上面「注册」，起个名字设个密码就进来了。你的 AI、记忆、会话都跟着账号走。
        </p>
      </div>
    </div>
  );
}
