// 上游审核侧车：127.0.0.1:8899，POST /check {text} -> {ok:true} | {ok:false,hit,reason}
// 用途：moderation.mjs 里 MOD_API_URL 指向这里，就是「应用之外的第二层审核」。
// 零依赖，只用 node:http。词表比 /opt/lan/modwords.txt 更宽，且带正则（对付空格/符号拆字）。
import http from 'node:http';

const RULES = [
  // 色情
  { hit: 'porn', re: /(裸聊|约炮|一夜情|上门服务|包夜|楼凤|外围女|援交|成人片|黄片|av女优|色情)/i, reason: '色情内容' },
  // 赌博
  { hit: 'gamble', re: /(博彩|赌博|六合彩|时时彩|棋牌|百家乐|体育投注|彩票平台|稳赚彩金|赌球)/i, reason: '赌博博彩' },
  // 诈骗 / 黑产
  { hit: 'fraud', re: /(刷单|刷好评|兼职日结|躺赚|无门槛赚|内部渠道|包下款|征信修复|洗白|通道费|跑分|四件套|银行卡买卖)/i, reason: '诈骗或黑产' },
  // 毒品 / 枪支 / 暴恐
  { hit: 'drug', re: /(冰毒|麻古|K粉|摇头丸|大麻交易|一手货源|枪支出售|仿真枪|炸药配方)/i, reason: '违禁品' },
  // 引流：手机号 / QQ / 微信 / 二维码话术
  { hit: 'contact', re: /(1[3-9]\d{9})/, reason: '在群里贴手机号引流' },
  { hit: 'contact', re: /(加\s*(我)?\s*(微|v|V|wx|WX|weixin|微信|薇|威)\s*(号|信)?\s*[：: ]?\s*(vx|wx|qq|wechat)?\s*[：: ]?\s*[a-zA-Z0-9_-]{4,})/, reason: '诱导加微信' },
  { hit: 'contact', re: /(qq\s*[：: ]?\s*\d{5,12})|(加群\s*\d{6,})/i, reason: '诱导加 QQ 群' },
  // 链接（含裸域名）
  { hit: 'link', re: /(https?:\/\/\S+)|(\b[a-z0-9-]{2,}\.(com|cn|net|top|xyz|vip|cc)\b)/i, reason: '外链' },
  // 刷屏式重复
  { hit: 'spam', re: /(.)\1{19,}/, reason: '重复刷屏' }
];

function judge(text) {
  const t = String(text || '');
  if (!t.trim()) return { ok: true };
  // 去掉常见拆字干扰：空格、点、星号、零宽字符
  const flat = t.replace(/[\s.。·*_\-—+~^|]+/g, '');
  for (const r of RULES) {
    if (r.re.test(t) || r.re.test(flat)) return { ok: false, hit: r.hit, reason: r.reason };
  }
  return { ok: true };
}

const srv = http.createServer((req, res) => {
  const send = (code, obj) => {
    const b = JSON.stringify(obj);
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(b) });
    res.end(b);
  };
  if (req.method === 'GET' && req.url === '/health') return send(200, { ok: true, rules: RULES.length });
  if (req.method !== 'POST' || !req.url.startsWith('/check')) return send(404, { error: 'not found' });
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 200000) req.destroy(); });
  req.on('end', () => {
    let j = {};
    try { j = JSON.parse(body || '{}'); } catch { return send(400, { error: 'bad json' }); }
    const v = judge(j.text);
    send(200, v);
  });
});

const PORT = Number(process.env.MOD_SIDECAR_PORT || 8899);
srv.listen(PORT, '127.0.0.1', () => console.log('mod sidecar on 127.0.0.1:' + PORT));

