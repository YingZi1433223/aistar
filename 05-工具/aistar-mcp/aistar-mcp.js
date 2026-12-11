#!/usr/bin/env node
'use strict';
// AI星球 MCP 桥（stdio）—— 让 dsh 里能读写 AI星球的记忆、看会话、发消息
// 协议：JSON-RPC 2.0，每行一条消息（MCP stdio transport）
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const http = require('http');

const HOME = process.env.USERPROFILE || process.env.HOME || os.homedir();
const DIR = path.join(HOME, '.dsh', 'aistar');
const CFG = path.join(DIR, 'config.json');
const DEFAULT_BASE = 'https://<your-server>:80';
const DEFAULT_CA = 'C:/Users/LBH/Documents/deepseek AI/AI星球/07-分发/aistar.pem';

function loadCfg() { try { return JSON.parse(fs.readFileSync(CFG, 'utf8')); } catch (e) { return {}; } }
function saveCfg(c) {
  fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(CFG, JSON.stringify(c, null, 2) + '\n', { mode: 0o600 });
}
function base() { return process.env.AISTAR_BASE || loadCfg().base || DEFAULT_BASE; }
function caPath() { return process.env.AISTAR_CA || loadCfg().ca || DEFAULT_CA; }
function token() { return process.env.AISTAR_TOKEN || loadCfg().token || ''; }

function call(methodName, pathName, body) {
  return new Promise(function (resolve, reject) {
    var u = new URL(base() + pathName);
    var isHttps = u.protocol === 'https:';
    var lib = isHttps ? https : http;
    var payload = body ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    var headers = { accept: 'application/json' };
    if (payload) { headers['content-type'] = 'application/json'; headers['content-length'] = payload.length; }
    var t = token();
    if (t) headers.authorization = 'Bearer ' + t;
    var opts = {
      method: methodName, hostname: u.hostname, port: u.port || (isHttps ? 443 : 80),
      path: u.pathname + u.search, headers: headers, timeout: 30000
    };
    if (isHttps) {
      try { opts.ca = fs.readFileSync(caPath()); } catch (e) { opts.rejectUnauthorized = false; }
      opts.agent = false;
    }
    var req = lib.request(opts, function (res) {
      var chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        var raw = Buffer.concat(chunks).toString('utf8');
        var data = {};
        try { data = raw ? JSON.parse(raw) : {}; } catch (e) { data = { raw: raw }; }
        if (res.statusCode >= 400) {
          var err = new Error((data && data.error) || ('HTTP ' + res.statusCode));
          err.status = res.statusCode;
          return reject(err);
        }
        resolve(data);
      });
    });
    req.on('timeout', function () { req.destroy(new Error('请求超时（30 秒）')); });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function state() { return await call('GET', '/api/state'); }

function myAiId(st, want) {
  var mine = Object.keys(st.ais || {}).filter(function (id) { return st.ais[id].ownerId === st.me.id; });
  if (!mine.length) throw new Error('这个账号还没有 AI');
  if (want && mine.indexOf(want) >= 0) return want;
  if (want) throw new Error('aiId ' + want + ' 不是你拥有的 AI；你有：' + mine.join(', '));
  return st.me.aiId && mine.indexOf(st.me.aiId) >= 0 ? st.me.aiId : mine[0];
}

var TOOLS = [
  {
    name: 'aistar_login',
    description: '登录 AI星球（内测需要邀请码）。成功后 token 存在 ~/.dsh/aistar/config.json，之后所有工具都复用它。',
    inputSchema: {
      type: 'object',
      properties: {
        phone: { type: 'string', description: '手机号，11 位' },
        code: { type: 'string', description: '验证码 6 位（演示环境任意 6 位）' },
        invite: { type: 'string', description: '邀请码，内测必填，例如 lan-2026' }
      },
      required: ['phone', 'code']
    }
  },
  {
    name: 'aistar_whoami',
    description: '看我在 AI星球 里是谁：我的 AI、我参与的会话、记忆条数。用来确认登录状态和拿 aiId / convId。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'aistar_conv_list',
    description: '列出我在 AI星球 的会话（群和私聊），带最后一条消息、成员数、AI 数。',
    inputSchema: { type: 'object', properties: { limit: { type: 'number', description: '最多几条，默认 20' } } }
  },
  {
    name: 'aistar_conv_history',
    description: '读某个会话最近的对话（默认 30 条）。用来把 dsh 这边的上下文对齐到那边。',
    inputSchema: {
      type: 'object',
      properties: { convId: { type: 'string' }, limit: { type: 'number' } },
      required: ['convId']
    }
  },
  {
    name: 'aistar_memory_list',
    description: '列出我的 AI 记得的事（记忆卡：key / value / scope）。scope=private 只在私聊用，group 才进群。',
    inputSchema: { type: 'object', properties: { aiId: { type: 'string' } } }
  },
  {
    name: 'aistar_memory_import',
    description: '把一段对话文本提炼成记忆卡并写入 AI星球。默认 scope=private（只在私聊可见）。save=false 时只返回提炼结果不写入。',
    inputSchema: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '对话原文，至少 20 字，最多 45000 字' },
        aiId: { type: 'string' },
        scope: { type: 'string', enum: ['private', 'group'], description: '默认 private' },
        save: { type: 'boolean', description: '默认 true' }
      },
      required: ['text']
    }
  },
  {
    name: 'aistar_memory_delete',
    description: '删掉一条记忆卡（遗忘权：真删）。memId 从 aistar_memory_list 拿。',
    inputSchema: {
      type: 'object',
      properties: { memId: { type: 'string' }, aiId: { type: 'string' } },
      required: ['memId']
    }
  },
  {
    name: 'aistar_setup',
    description: '一次把桥接配好：可选改服务器地址与证书路径，然后用手机号+验证码+邀请码登录，并把账号信息写进 ~/.dsh/aistar/config.json。不带 phone/code 时只保存地址。',
    inputSchema: {
      type: 'object',
      properties: {
        base: { type: 'string', description: '服务器地址，默认 https://<your-server>:80；本地调试可传 http://127.0.0.1:8787' },
        ca: { type: 'string', description: '自签证书 PEM 路径；留空用 07-分发/aistar.pem' },
        phone: { type: 'string', description: '手机号 11 位' },
        code: { type: 'string', description: '验证码 6 位（演示环境任意 6 位）' },
        invite: { type: 'string', description: '邀请码，内测必填，例如 lan-2026' }
      }
    }
  },
  {
    name: 'aistar_send',
    description: '以我本人的身份往某个会话说一句话（会触发对方 AI 回复）。不是以 AI 的身份发言。',
    inputSchema: {
      type: 'object',
      properties: { convId: { type: 'string' }, text: { type: 'string' } },
      required: ['convId', 'text']
    }
  },
  {
    name: 'aistar_wallet',
    description: '看我的钱包：余额（单位就是元）、会员到期、画一张多少钱、官方 Key 是否就绪、最近订单与流水。',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'aistar_draw',
    description: '让 AI 在某个会话里画一张图（花余额，会员半价），画完直接发到那个会话。',
    inputSchema: {
      type: 'object',
      properties: { convId: { type: 'string' }, prompt: { type: 'string', description: '画面描述，中文即可' } },
      required: ['convId', 'prompt']
    }
  },
  {
    name: 'aistar_cards',
    description: '看官方角色卡商店：不给 id 列全部（名字/身份/标签），给 id 看完整档案（设定、故事、背面）。',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: '卡 id，例如 k_lan' } } }
  },
  {
    name: 'aistar_card_install',
    description: '把一张官方卡装到我的 AI 上（改它的名字/设定/开场白；记忆与 Key 不动）。',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string' }, aiId: { type: 'string', description: '装给哪个 AI，默认我唯一的那个' } },
      required: ['id']
    }
  }
];

function fmtTs(ts) { var d = new Date(ts); var p = function (n) { return String(n).padStart(2, '0'); }; return (d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }
function yuan(n) { return '¥' + Number(n || 0).toFixed(2); }
function dayText(ts) { var d = new Date(Number(ts) || 0); return (d.getMonth() + 1) + '月' + d.getDate() + '日'; }

var HANDLERS = {
  aistar_setup: async function (a) {
    var c = loadCfg();
    if (a.base) c.base = String(a.base).replace(/\/+$/, '');
    if (a.ca) c.ca = String(a.ca);
    if (a.base || a.ca) saveCfg(c);
    if (!a.phone || !a.code) {
      if (!a.base && !a.ca) throw new Error('要么给 base/ca 改地址，要么给 phone/code 登录');
      return '地址已保存：' + base() + '\n证书：' + caPath() + '\n要登录再调一次，带上 phone 和 code';
    }
    var r = await call('POST', '/api/login', { phone: a.phone, code: a.code, invite: a.invite || '' });
    var cc = loadCfg();
    cc.token = r.token; cc.phone = a.phone; cc.uid = r.userId; cc.aiId = r.aiId || cc.aiId;
    cc.base = cc.base || base(); cc.ca = cc.ca || caPath();
    saveCfg(cc);
    var st = await state();
    var mine = Object.keys(st.ais || {}).filter(function (id) { return st.ais[id].ownerId === st.me.id; });
    var convs = (st.convs || []).filter(function (x) { return x.members.indexOf(st.me.id) >= 0; });
    return '已连上 ' + base() + '\n我是 ' + st.me.name + '（' + st.me.phone + '）uid ' + st.me.id +
      '\n我的 AI：' + (mine.length ? mine.map(function (id) { return st.ais[id].name + ' [' + id + ']'; }).join('、') : '无') +
      '\n会话 ' + convs.length + ' 个\n配置：' + CFG;
  },
  aistar_login: async function (a) {
    if (!a.phone || !a.code) throw new Error('要 phone 和 code');
    var r = await call('POST', '/api/login', { phone: a.phone, code: a.code, invite: a.invite || '' });
    var c = loadCfg();
    c.token = r.token; c.phone = a.phone; c.uid = r.userId; c.aiId = r.aiId || c.aiId;
    c.base = c.base || base(); c.ca = c.ca || caPath();
    saveCfg(c);
    return '登录成功：' + (r.name || a.phone) + '（uid ' + r.userId + '）\n配置已写到 ' + CFG;
  },
  aistar_whoami: async function () {
    var st = await state();
    var mine = Object.keys(st.ais || {}).filter(function (id) { return st.ais[id].ownerId === st.me.id; });
    var convs = (st.convs || []).filter(function (c) { return c.members.indexOf(st.me.id) >= 0; });
    var out = [];
    out.push('我是：' + st.me.name + '（' + st.me.phone + '）');
    out.push('我的 AI：' + (mine.length ? mine.map(function (id) {
      var ai = st.ais[id];
      var n = ((st.memories && st.memories[id]) || []).length;
      return ai.name + ' [' + id + '] 记忆 ' + n + ' 条' + (ai.hasKey ? ' · 已配 Key' : ' · 演示模式');
    }).join('；') : '无'));
    out.push('会话 ' + convs.length + ' 个' + (convs.length ? '：' + convs.map(function (c) { return c.title + ' [' + c.id + ']'; }).join('、') : ''));
    return out.join('\n');
  },
  aistar_conv_list: async function (a) {
    var st = await state();
    var limit = a.limit || 20;
    var convs = (st.convs || []).filter(function (c) { return c.members.indexOf(st.me.id) >= 0; });
    if (!convs.length) return '还没有会话';
    var lines = convs.slice(0, limit).map(function (c) {
      var msgs = (st.msgs && st.msgs[c.id]) || [];
      var last = msgs[msgs.length - 1];
      var ais = c.members.filter(function (m) { return st.ais[m]; }).length;
      var who = last ? (st.ais[last.from] ? st.ais[last.from].name : ((st.users[last.from] || {}).name || '某人')) : '';
      return '· ' + c.title + ' [' + c.id + '] ' + (c.type === 'group' ? '群' : '私聊') + ' · ' + c.members.length + ' 人 · ' + ais + ' AI' +
        (last ? '\n    最后一条 ' + fmtTs(last.ts) + ' ' + who + '：' + String(last.text || '').slice(0, 60) : '');
    });
    return '共 ' + convs.length + ' 个会话：\n' + lines.join('\n');
  },
  aistar_conv_history: async function (a) {
    if (!a.convId) throw new Error('要 convId');
    var st = await state();
    var msgs = ((st.msgs || {})[a.convId] || []);
    if (!msgs.length) return '这个会话还没有消息（或 convId 不对）';
    var limit = a.limit || 30;
    return msgs.slice(-limit).map(function (m) {
      var who = st.ais[m.from]
        ? (st.ais[m.from].name + '（AI·' + ((st.users[st.ais[m.from].ownerId] || {}).name || '?') + '的）')
        : ((st.users[m.from] || {}).name || '某人');
      return fmtTs(m.ts) + ' ' + who + '：' + String(m.text || '');
    }).join('\n');
  },
  aistar_memory_list: async function (a) {
    var st = await state();
    var id = myAiId(st, a.aiId);
    var list = (st.memories || {})[id] || [];
    if (!list.length) return '这个 AI 还没有记忆卡';
    return '「' + st.ais[id].name + '」记得 ' + list.length + ' 件：\n' + list.map(function (m) {
      return '· [' + m.id + '] ' + m.key + '：' + m.value + (m.scope === 'group' ? '（群可用）' : '（私密）');
    }).join('\n');
  },
  aistar_memory_import: async function (a) {
    var st = await state();
    var id = myAiId(st, a.aiId);
    var scope = a.scope === 'group' ? 'group' : 'private';
    var text = String(a.text || '');
    if (text.trim().length < 20) throw new Error('内容太短，至少 20 字');
    var r = await call('POST', '/api/memory/import', { aiId: id, text: text });
    var cards = r.cards || [];
    if (!cards.length) return '没有提炼出新记忆（另有 ' + (r.skipped || 0) + ' 条它已经记得了）';
    var head = '提炼出 ' + cards.length + ' 条（来源：' + (r.source === 'model' ? '模型' : '本地规则') +
      (r.skipped ? '，另有 ' + r.skipped + ' 条已存在' : '') + '）：\n' +
      cards.map(function (c) { return '· ' + c.key + '：' + c.value; }).join('\n');
    if (a.save === false) return head + '\n（save=false，未写入）';
    var ok = 0; var fail = [];
    for (var i = 0; i < cards.length; i++) {
      try {
        await call('POST', '/api/memory', { aiId: id, key: cards[i].key, value: cards[i].value, scope: scope });
        ok++;
      } catch (e) { fail.push(cards[i].key + '(' + e.message + ')'); }
    }
    return head + '\n已写入 ' + ok + ' 条，scope=' + scope + (fail.length ? '；失败：' + fail.join('、') : '');
  },
  aistar_memory_delete: async function (a) {
    if (!a.memId) throw new Error('要 memId');
    var st = await state();
    var id = myAiId(st, a.aiId);
    var r = await call('POST', '/api/memory/delete', { aiId: id, memId: a.memId });
    return '删掉了，剩下 ' + ((r.memories || []).length) + ' 条';
  },
  aistar_send: async function (a) {
    if (!a.convId || !a.text) throw new Error('要 convId 和 text');
    var r = await call('POST', '/api/send', { convId: a.convId, text: a.text });
    var st = await state();
    var name = function (id) { return st.ais[id] ? st.ais[id].name : ((st.users[id] || {}).name || '某人'); };
    var replies = (r.replies || []).map(function (m) { return name(m.from) + '：' + m.text; });
    return '已发出。' + (replies.length ? '\n' + replies.join('\n') : '（这个会话里没有 AI 被触发）');
  },
  aistar_wallet: async function () {
    var w = await call('GET', '/api/wallet');
    var out = [];
    var mem = w.member ? ('会员 · 到 ' + dayText(w.member.until) + ' 为止') : '还不是会员';
    out.push('余额 ' + yuan(w.wallet.credits) + '（' + mem + '）');
    var drawLine = '画一张 ' + yuan(w.draw.price);
    if (!w.draw.ready) drawLine += '（绘图 Key 还没配，现在画不了）';
    else if (w.member) drawLine += '（会员半价）';
    out.push(drawLine);
    out.push('官方 Key：' + (w.official.ready ? ('就绪 · ' + w.official.model) : '没配，AI 只能用各自的 Key'));
    if (w.plans && w.plans.length) out.push('套餐：' + w.plans.map(function (p) { return p.name + ' ' + yuan(p.price) + ' / ' + p.days + ' 天（赠 ' + yuan(p.credits) + '）'; }).join('；'));
    var planName = function (id) { var hit = (w.plans || []).filter(function (x) { return x.id === id; })[0]; return hit ? hit.name : id; };
    var orders = (w.orders || []).slice(0, 4);
    if (orders.length) out.push('最近订单：\n' + orders.map(function (o) { return '· ' + fmtTs(o.createdAt) + ' ' + planName(o.planId) + ' ' + yuan(o.amount) + ' ' + o.status; }).join('\n'));
    var ledger = (w.ledger || []).slice(0, 6);
    if (ledger.length) out.push('最近流水：\n' + ledger.map(function (l) { return '· ' + fmtTs(l.ts) + ' ' + l.note + ' ' + (Number(l.amount) > 0 ? '+' : '') + yuan(l.amount); }).join('\n'));
    return out.join('\n');
  },
  aistar_draw: async function (a) {
    if (!a.convId || !a.prompt) throw new Error('要 convId 和 prompt');
    var r = await call('POST', '/api/draw', { convId: a.convId, prompt: a.prompt });
    return '画好了：花了 ' + yuan(r.price) + '，余额 ' + yuan(r.credits) + '，已发到 ' + a.convId;
  },
  aistar_cards: async function (a) {
    if (a.id) {
      var one = await call('GET', '/api/cards?id=' + encodeURIComponent(a.id));
      var c = one.card || one;
      var lines = [c.name + '（' + (c.en || '') + '）· ' + (c.role || '')];
      if (c.age) lines.push('年龄：' + c.age);
      if (c.height) lines.push('身高：' + c.height);
      if (c.tags && c.tags.length) lines.push('标签：' + c.tags.join(' · '));
      if (c.tagline) lines.push('一句话：' + c.tagline);
      if (c.persona) lines.push('设定：' + c.persona);
      if (c.story) lines.push('故事：' + c.story);
      if (c.flip) lines.push('背面：' + c.flip);
      return lines.join('\n');
    }
    var r = await call('GET', '/api/cards');
    var list = r.cards || [];
    if (!list.length) return '商店里现在没有卡';
    return '官方卡 ' + list.length + ' 张：\n' + list.map(function (x) { return '· ' + x.name + '（' + x.id + '）' + (x.role ? ' · ' + x.role : '') + (x.tags && x.tags.length ? '｜' + x.tags.join('/') : ''); }).join('\n') + '\n看档案传 id，装用 aistar_card_install。';
  },
  aistar_card_install: async function (a) {
    if (!a.id) throw new Error('要卡 id（用 aistar_cards 查）');
    var r = await call('POST', '/api/cards/install', { id: a.id, aiId: a.aiId || '' });
    var ai = r.ai || {};
    return '装好了：' + (ai.name || a.id) + ' · ' + (ai.tagline || '') + '\n' + (r.note || '');
  }
};

function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }

async function onMessage(msg) {
  if (!msg || msg.jsonrpc !== '2.0') return;
  var id = msg.id;
  var method = msg.method;
  if (method === 'initialize') {
    return send({ jsonrpc: '2.0', id: id, result: {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'aistar-mcp', version: '0.1.0' }
    } });
  }
  if (method === 'notifications/initialized' || method === 'initialized') return;
  if (method === 'ping') return send({ jsonrpc: '2.0', id: id, result: {} });
  if (method === 'tools/list') return send({ jsonrpc: '2.0', id: id, result: { tools: TOOLS } });
  if (method === 'tools/call') {
    var name = msg.params && msg.params.name;
    var args = (msg.params && msg.params.arguments) || {};
    var fn = HANDLERS[name];
    if (!fn) return send({ jsonrpc: '2.0', id: id, error: { code: -32602, message: '没有这个工具：' + name } });
    try {
      var text = await fn(args);
      return send({ jsonrpc: '2.0', id: id, result: { content: [{ type: 'text', text: String(text) }] } });
    } catch (e) {
      var m2 = (e && e.message) || String(e);
      if (e && e.status === 401) m2 = '没有登录或 token 失效，先跑 aistar_login。原始信息：' + m2;
      return send({ jsonrpc: '2.0', id: id, result: { content: [{ type: 'text', text: '出错了：' + m2 }], isError: true } });
    }
  }
  if (id !== undefined && id !== null) send({ jsonrpc: '2.0', id: id, error: { code: -32601, message: '不支持的方法：' + method } });
}

var buf = '';
var queue = Promise.resolve();
process.stdin.setEncoding('utf8');
process.stdin.on('data', function (chunk) {
  buf += chunk;
  var idx;
  while ((idx = buf.indexOf('\n')) >= 0) {
    var line = buf.slice(0, idx).trim();
    buf = buf.slice(idx + 1);
    if (!line) continue;
    var parsed;
    try { parsed = JSON.parse(line); } catch (e) { continue; }
    (function (m) {
      queue = queue.then(function () {
        return onMessage(m).catch(function (e) {
          send({ jsonrpc: '2.0', id: m && m.id, error: { code: -32603, message: String((e && e.message) || e) } });
        });
      });
    })(parsed);
  }
});
process.stdin.on('end', function () { queue.then(function () { process.exit(0); }); });
