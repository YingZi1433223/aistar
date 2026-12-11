// 审核钩子：本地词表 + 可选上游审核 API。没有配置上游时只挡本地词表，覆盖有限，这是已知缺口。
import { readFileSync, statSync } from 'node:fs';

const WORDS = String(process.env.MOD_WORDS || '').split(',').map((s) => s.trim()).filter(Boolean);
const WORDS_FILE = process.env.MOD_WORDS_FILE || '/opt/lan/modwords.txt';
const API = process.env.MOD_API_URL || '';
const MKEY = process.env.MOD_API_KEY || '';

// 词表放文件里，改完不用重启：按 mtime 热加载
let fileWords = [];
let stamp = 0;
function words() {
  try {
    const st = statSync(WORDS_FILE);
    if (st.mtimeMs !== stamp) {
      stamp = st.mtimeMs;
      fileWords = readFileSync(WORDS_FILE, 'utf8').split(/[\n,，]/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
    }
  } catch {}
  return WORDS.concat(fileWords);
}

export const modEnabled = () => process.env.MODERATION !== 'off';

export async function checkText(text) {
  if (!modEnabled()) return { ok: true };
  const t = String(text || '');
  if (!t.trim()) return { ok: true };
  for (const w of words()) if (w && t.includes(w)) return { ok: false, hit: 'local' };
  if (API) {
    try {
      const r = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(MKEY ? { authorization: 'Bearer ' + MKEY } : {}) },
        body: JSON.stringify({ text: t }),
        signal: AbortSignal.timeout(4000)
      });
      const j = await r.json();
      // 三种回法都认：{ok:false}（本项目侧车）、{flagged|risky|block:true}（常见厂商 SDK）、HTTP 非 2xx
      if (j && j.ok === false) return { ok: false, hit: 'remote:' + (j.hit || 'flagged'), reason: String(j.reason || '').slice(0, 80) };
      const flagged = !!(j && (j.flagged || j.risky || j.block));
      if (flagged) return { ok: false, hit: 'remote:flagged', reason: String((j && (j.reason || j.label)) || '').slice(0, 80) };
      if (r.status >= 400) return { ok: true, degraded: true, status: r.status };
      return { ok: true };
    } catch (e) {
      // 上游挂了不能把消息一起挡死：放行但标记 degraded，由调用方记日志
      return { ok: true, degraded: true, error: String(e && e.message || e).slice(0, 80) };
    }
  }
  return { ok: true };
}
