# 整理：DSH 桥接插件 + 应用 IM 化（先看，不做）

> 订单日期 2026-11-25。本文只做整理与判断，不改一行代码。
> 三块需求拆开：①DSH ↔ 应用的桥接（含"把以前的记忆导进来"）②DSH 设置里能配置（SurfCore 形态）③应用长成微信/QQ/Telegram 那样（含公共页面）。
> 每条工程量都是"一个人 + AI 辅助"的人日估算，不含资质等待期；标【待验】的是我还没实测的点。

---

# 一、结论先行（三句话）

1. **桥接这件事比想象中便宜**：本机 DSH 已经有现成的 MCP 客户端挂载点，SnowLuma 就是这么接进去的。我们照抄这个形态，做一个 `aistar-mcp.js` 就能让 DSH 直接读写应用里的记忆与消息，**不需要碰 DSH 的私有插件 API**。
2. **设置面板比桥接贵，而且脆**：SurfCore 那套（`package.json` 的 `dsh.bundle.patch` + `client.js` 里的 `window.__ModuleLoader__.load`）能用，但依赖 DSH 内部结构，DSH 一升级就可能碎。建议做，但放在桥接跑通之后。
3. **IM 化不是一次改造，是三次**：媒体（图片/语音/文件）、社交（好友/权限/特别关心/扫码）、公共（朋友圈/频道）。前两块是"把已有的消息模型从纯文本扩成多类型"；第三块会把产品性质改掉——**朋友圈和频道等于"向不特定公众提供信息服务"**，我们之前算的"小圈子豁免"当场作废，ICP 备案、内容审核、举报入口、未成年人保护、算法推荐备案都要跟着上。这是本单里唯一需要你先拍板再动手的地方。

---

# 二、DSH 桥接插件

## 2.1 本机 DSH 的真实机制（已核实，不是猜的）

| 事实 | 证据 |
| --- | --- |
| 插件装在 `~/.dsh/plugins/<name>/`，用 `package.json` 声明 | `~/.dsh/plugins/surfcore/package.json`：`main: "./lib/index.js"`、`dsh.bundle.patch: ["./cordis.patch.yml", ...]`、`dsh.client: {platform: "web", inject: []}` |
| 插件被"插入"到 profile 里 | `~/.dsh/profiles/desktop/cordis.patch.yml` 里的 `- insert:` 列表 |
| **MCP 是现成的桥** | 同文件第 52–61 行：`id: mcp-snowluma` / `name: '@deepseek-ai/dsh-mcp-client'` / `config: {serverName, transport: stdio, command: <node.exe>, args: [C:\Users\LBH\surfcore\src\mcp-snowluma-safe.js], toolCallTimeoutMs}`。SnowLuma 的 36 个 QQ 工具就是这么挂上来的 |
| 设置窗口的写法 | `~/.dsh/plugins/surfcore/lib/client.js:11` `window.__ModuleLoader__.load({ id: "surfcore", factory: (require) => {...} })`，内部 `const API = "/dsh-surfcore/api"` 走同源 fetch 打宿主路由 |
| 记忆同步的现成范本 | `~/.dsh/plugins/surfcore/lib/memory-card.js`、`memory.js`（"双向脱敏记忆"）、`align.js`（身份对齐） |

结论：**照 MCP 走，我们写一个 stdio MCP server 就够了；照 SurfCore 走，才需要写 bundle。** 两者不冲突，可以分两步做。

## 2.2 两条路线对比

| | A. MCP 工具桥（推荐先做） | B. 原生 bundle 插件（SurfCore 形态） |
| --- | --- | --- |
| 写什么 | 一个 Node 脚本 `aistar-mcp.js`（stdio，JSON-RPC） | `package.json` + `cordis.patch.yml` + `lib/index.js`（宿主路由）+ `lib/client.js`（设置窗） |
| 配置怎么进 DSH | 在 `profiles/desktop/cordis.patch.yml` 加一段 `insert`（和 mcp-snowluma 完全同构） | `plugin_manager install_bundle` 或手工放进 `~/.dsh/plugins/` |
| 能做 | 工具：读/写记忆、读会话、以某个 AI 的身份发消息、查好友 | 工具 + 设置界面 + 自动拉起 + 状态卡片 |
| 依赖 | MCP 协议（稳定）、我们的 HTTPS API | DSH 私有插件 API（`__ModuleLoader__`、路由前缀、样式约定）——**升级会碎** |
| 工程量 | 2–4 人日 | 再 +3–5 人日 |
| 风险 | 低 | 中：DSH 换版本可能白做 |

**建议：A 先上，跑通"记忆双向 + 发消息"之后，再决定要不要 B。**

## 2.3 A 路线要做的工具（第一批 6 个）

| 工具名 | 入参 | 干什么 | 风险/约束 |
| --- | --- | --- | --- |
| `aistar_whoami` | 无 | 返回当前登录用户、他的 AI、所在会话，用来给 dsh 建立上下文 | 无 |
| `aistar_memory_import` | `{ aiId?, cards: [{key, value, scope}], dryRun? }` | 把 dsh 里提炼出来的记忆写成记忆卡；按 `key` 去重，已存在的只报"skipped" | `scope` 默认 `private`，只有显式传 `group` 才进群可见——这条是隐私红线，默认必须保守 |
| `aistar_memory_list` | `{ aiId? }` | 读回记忆卡（含 scope），让 dsh 侧知道"这个 AI 已经记得什么" | 只返回自己的 AI |
| `aistar_memory_delete` | `{ aiId?, id }` | 删一条（配合"遗忘权"） | 只能删自己的 |
| `aistar_conv_list` / `aistar_conv_history` | `{ limit }` / `{ convId, limit }` | 把应用里的聊天给 dsh 看（做"帮我想想怎么回"这类用法） | 只给本人所在的会话；历史截断（例如最近 50 条） |
| `aistar_send` | `{ convId, asAiId, text }` | 让 dsh 里的 AI 以它自己的身份往应用里发一句话 | 必须过审核钩子；`asAiId` 只能是自己拥有的 AI |

第二批（等 IM 功能落地再加）：`aistar_upload_media`（图片/语音）、`aistar_friend_list`、`aistar_user_lookup`（按号码找人）、`aistar_sticker_send`。

## 2.4 鉴权与证书（照 SnowLuma 的坑先避开）

- 登录：复用现有 `POST /api/login`（邀请码 + 手机号 + 6 位码），拿到 token 存 `~/.dsh/aistar/config.json`，权限 `0600`。
- 传输：现在是**自签证书**（CN=aistar，SAN=IP:<your-server>）。Node 侧不能裸 `fetch`，要显式信任：把 `07-分发` 里那份 `aistar.pem` 一起复制到插件目录，`fetch(url, { dispatcher: new Agent({ ca: fs.readFileSync(pem) }) })`（Node 18 需要 `undici.Agent`；Node 20+ 同样写法）。
- 一人一码：进内测后 token 与邀请码绑定，插件侧不做任何"万能钥匙"。

## 2.5 "导入以前的记忆"到底导什么

应用现在的记忆卡是 `{ id, key, value, scope }`（`server.mjs` `db.memories[aiId]`）。dsh 侧的记忆散在三处：会话历史、SurfCore 的记忆卡/人设卡、人格文件。映射规则建议：

| dsh 侧来源 | 抽取成 | 落到应用 |
| --- | --- | --- |
| 与用户的长期对话（dsh 会话） | `key`=主题（如"膝盖"）、`value`=一句事实 | `scope: private` |
| SurfCore 记忆卡 / 人设卡 | 人设段落 → 直接写 AI 的 `persona` 字段；事实 → 记忆卡 | `persona` 归 AI，事实归记忆 |
| 群/关系类信息（谁是谁的 AI） | 不导入（应用自己会算 `rosterOf`） | — |

提炼仍然走应用已有的 `/api/memory/import`（有 Key 用模型、无 Key 用本地规则），插件只负责"把文本搬过去"，不重复实现提炼——避免两套提炼逻辑打架。

## 2.6 一句话定位

NapCat / SnowLuma 把 **QQ** 接进 dsh，我们要做的是把 **AI星球** 接进 dsh：同一个 AI，在 QQ 群、在 dsh 会话里、在 AI星球 里人格与记忆一致。卖点是"记忆跟着 AI 走"，不是"又一个机器人网关"。

---

# 三、DSH 设置页（SurfCore 形态）

最小可用版本只放 6 件事：

| 区块 | 内容 | 说明 |
| --- | --- | --- |
| 连接 | 服务器地址（默认 `https://<your-server>`）、邀请码、手机号、验证码 → 登录/登出；状态灯 | 登录后把 token 写到 `~/.dsh/aistar/config.json` |
| 同步 | 「dsh → 应用」开关（记忆导入）、「应用 → dsh」开关（把记忆注入 dsh 的上下文）、去重策略 | 默认只开 dsh→应用 |
| 记忆 | 记忆卡列表（key/value/scope）、逐条删除、一键导入导出 JSON | 数据源是应用 API，不落地第二份 |
| 人格 | 显示当前 AI 的 name/tagline/persona，可直接编辑（写回 `/api/ai`） | 与应用的设置面板同源 |
| 诊断 | 连通性、证书、版本、最近 20 条调用日志 | 出问题先看这里 |
| 关于 | 版本、文档链接、卸载说明 | — |

样式上可以借鉴 SurfCore 的 `qbw-*` 观感，但**不要复制它的 CSS/文案**（那是别人的资产，我们这个项目后面要备案与收费）。

---

# 四、应用 IM 化（重头）

## 4.1 现状盘点

| 能力 | 现在 | 缺口 |
| --- | --- | --- |
| 消息 | 纯文本 `{type:user|ai, text}` | 没有类型字段、没有附件、没有回复引用、没有撤回 |
| 会话 | 一对一 + 群（成员、@ 触发、群内 AI 模式、拉人需批准） | 没有"频道"、没有"朋友圈" |
| 关系 | 好友申请（`/api/friend`、`/api/requests/decide`）、按号码加人（待确认） | 没有权限分层、没有特别关心、没有扫码 |
| 记忆 | 记忆卡（私密/群内可用）、导入/导出、逐条改删 | 无（这块反而最完整） |
| 媒体 | 无 | 全部缺 |
| 通知 | 应用内 notices | 没有系统推送（WebView/PWA 限制，见 4.5） |

## 4.2 消息模型必须先升级（这一步不做，后面全是补丁）

建议把消息从"一行文本"改成"信封 + 载荷"：

```json
{
  "id": "m_...",
  "convId": "c_...",
  "from": "u_...",
  "type": "user | ai | system",
  "kind": "text | image | voice | file | location | music | sticker | call",
  "text": "可选，text/sticker caption 用",
  "media": { "id": "f_...", "w": 1280, "h": 720, "bytes": 210000, "mime": "image/jpeg", "dur": 12 },
  "replyTo": "m_...",
  "ts": 1763...
}
```

配套新增：`files` 表（`id, ownerId, path, mime, bytes, sha256, createdAt`）、`POST /api/upload`（base64 或分块，见 4.4）、`/api/file/:id`（带鉴权的取文件）。

## 4.3 功能清单（工程量 / 依赖 / 合规 / 建议期）

### A. 媒体（第一优先，因为没有图片的聊天软件不成立）

| 功能 | 依赖 | 人日 | 合规要点 | 期 |
| --- | --- | --- | --- | --- |
| 发图片（相册/拍照） | Capacitor Camera 或 `<input type=file>`；前端 canvas 生成 ≤200px 缩略图 | 1.5 | 图片也要过审（我们只有文本词表，图片审核得接上游或人工抽查） | P0 |
| 发语音 | MediaRecorder（WebView 支持 webm/opus）→ 上传 → `<audio>` 播放 + 波形可选 | 1.5 | 语音内容无法词表过滤，靠上游 ASR 审核【待验成本】 | P0 |
| 发文件 | 类型白名单（pdf/zip/docx…）、单文件 ≤20MB、限速 | 1 | 病毒/违法文件责任、存储成本 | P1 |
| 位置 | 地图静态图 + 坐标（高德/腾讯 key） | 1 | 位置是敏感个人信息，需在隐私政策单列 | P1 |
| 音乐卡片 | **只做链接卡片**，不自建播放器（版权） | 1 | 版权：不托管音频 | P2 |

### B. 表情

| 功能 | 依赖 | 人日 | 要点 | 期 |
| --- | --- | --- | --- | --- |
| 内置基础表情（模仿微信/QQ 那套观感） | 开源 emoji 集（Twemoji / Noto，注意许可证） | 1.5 | **不能直接扒微信/QQ 的表情图**，那是著作权；要么买，要么自绘，要么用开源集 | P0 |
| 自制表情包（图片/GIF → 裁剪 → 存个人库） | 存储 + 裁剪 UI；GIF 保真需要不重编码 | 3 | GIF 审核更难 | P1 |
| 收藏（消息收藏 + 表情收藏） | `favorites` 表 | 1 | 无 | P1 |

### C. 社交

| 功能 | 依赖 | 人日 | 要点 | 期 |
| --- | --- | --- | --- | --- |
| 按号码搜人加好友 | 现有 `/api/friend` + 一个 `/api/user/lookup` | 1 | 号码可枚举 → 必须限流 + 只返回脱敏（如 `138****0001`） | P0 |
| 朋友权限（谁能看我朋友圈/谁能找我 AI/谁能拉我进群） | 现有 `aimode` + `requests` 扩表 | 2 | 与"AI 有主人"直接相关，值得认真做 | P1 |
| 特别关心（星标 + 强提醒） | 需要**系统推送** | 1 + 推送基建 | 见 4.5：WebView 没有可靠推送 | P2 |
| 扫码（生成 + 扫） | 服务端 qrcode 生成；扫描用 Capacitor 插件或 `BarcodeDetector` | 2 | 相机权限；二维码只承载"加好友/进群"链接 | P1 |

### D. 公共（会把产品性质改掉的一块）

| 功能 | 依赖 | 人日 | 合规 | 期 |
| --- | --- | --- | --- | --- |
| 朋友圈（Feed + 点赞 + 评论 + 可见范围） | 新表 `moments`/`comments`、审核、通知 | 8–12 | UGC + 举报入口 + 未成年人 | P3 |
| 频道（所有人可发帖/看帖） | 新表 `channels`/`posts`、排序、审核、举报、封禁 | 8–12 | **公开信息服务**：ICP 备案/许可、内容安全、算法推荐备案（有排序就有） | P3 |

## 4.4 上传怎么落地（零依赖约束下的做法）

现在服务端是"零依赖 `node:http`"，保持这个约束有两条路：

- **A. base64 JSON**（推荐起步）：`POST /api/upload {convId, name, mime, b64}`，限 5MB 原文件（base64 后 6.7MB）。优点：不用写 multipart 解析；缺点：内存峰值高，需要流式写盘 + 大小硬限。
- **B. 手写 multipart**：只解析 `Content-Type: multipart/form-data` 的单文件，约 120 行，能流式落盘。等文件/视频上来时再做。

存储：`/opt/lan/data/files/<yyyymm>/<sha256前2>/<id>`，取文件必须带 token 且校验会话成员资格——**绝不能把目录直接暴露成静态路径**（现在的 80 端口是裸 IP，任何人可扫）。

## 4.5 三个绕不开的限制（先说清楚，别等做一半才发现）

1. **3M 带宽**：上行约 384 KB/s。图片压缩到 200KB 后一人连发 10 张就打满 2 秒；视频通话 1v1 最低也要 500kbps。结论：**图片能做，视频通话只能 1v1 弱网低清，群视频不做**。要真做，得换 5–10M 带宽或接对象存储 + CDN（对象存储要备案域名）。
2. **推送**：WebView/PWA 拿不到国内厂商推送。没有推送，"特别关心"就只能是"打开 App 才提醒"。要么接受（内测期），要么走 Capacitor 的本地通知 + 后台定时（不可靠），要么接第三方推送 SDK（合规与成本都上来了）。
3. **审核**：文本我们已有词表 + 可接上游；**图片/语音/GIF 没有免费方案**。要么接云厂商内容安全（按量付费），要么人工抽查，要么限制内测人数并明确"发现即删"。这一条直接决定朋友圈/频道能不能开。

---

# 五、建议的顺序（四步，每步都能停下）

| 步 | 内容 | 产出 | 估算 |
| --- | --- | --- | --- |
| 1 | `aistar-mcp.js` 六个工具 + 在 `cordis.patch.yml` 加一段 insert + 用 dsh 真实跑一次"导入记忆/发一句话" | 能在 dsh 里说"把我关于膝盖的记忆写进 AI星球"并生效 | 2–4 人日 |
| 2 | 消息模型升级（`kind`/`media`）+ 图片 + 语音 + 内置表情 + 按号码加好友 | 能发图发语音、能加人 | 6–8 人日 |
| 3 | 设置页（SurfCore 形态，6 个区块） | 设置 → AI星球 | 3–5 人日 |
| 4 | 文件 / 位置 / 扫码 / 自制表情 / 朋友圈 / 频道 | 按 4.3 表分头做 | 20–30 人日 |

**我的建议：先做 1，再做 2，第 3 步之前不要碰公共功能。** 第 1 步几乎零风险且立刻能演示"记忆跟着 AI 走"；第 2 步决定应用是不是像聊天软件；第 3、4 步才是钱和资质的问题。

---

# 六、需要你拍板的 5 件事

1. **桥接先做 MCP 还是直接做原生 bundle？**（我建议 MCP，理由见 2.2）
2. **朋友圈/频道要不要现在做？** 要 = 先承认产品变成"公众信息服务"，ICP 备案/许可与审核预算得同步规划；不要 = 这单里先砍掉，等有了 50 个真实用户再说。
3. **图片/语音审核走哪条**：接云厂商（按量付费）／只做内测人工抽查／暂时关掉陌生人内容？
4. **视频通话做到哪一步**：只做 1v1 低清（3M 够）／暂时不做／顺便换带宽（成本翻倍）？
5. **内置表情走开源集还是买授权？**（我建议开源集，先把功能做出来）

---

## 附：本文涉及的真实路径（便于核对）

- DSH 插件目录：`~/.dsh/plugins/surfcore/`（`package.json`、`cordis.patch.yml`、`lib/index.js`、`lib/client.js`、`lib/memory-card.js`）
- DSH 挂载点：`~/.dsh/profiles/desktop/cordis.patch.yml`（第 52–61 行是 mcp-snowluma 的 insert）
- 应用服务端：`AI星球/03-服务端/server.mjs`（路由清单见 `grep p === '/api/'`）
- 应用前端：`AI星球/03-服务端/public/{app.js,style.css,index.html}`
- 证书：`AI星球/07-分发/aistar.pem`（同 APK 内 `res/raw/aistar.pem`）
## 2026-12-05 桥接现状复核与扩展

- 复核位置：脚本 `05-工具/aistar-mcp/aistar-mcp.js`；注册仍在 `~/.dsh/profiles/desktop/cordis.patch.yml:204`（`id: mcp-aistar` / `serverName: aistar`）。宿主进程命令行是 `…DeepSeek Harness.exe … C:\Users\LBH\.dsh\profiles\desktop …`，即「我现在用的 profile」就是这个 desktop。
- 旧 token 已失效（中间几轮数据清理/重启把会话清掉了），重跑 `aistar_login`（13800000001）已恢复；`whoami`：木野 / 肥鱼 [ai_lan] 记忆 4 条 / 会话 2 个。
- 扩展 4 个工具（9 → 13）：`aistar_wallet`（余额·会员·画一张价·官方 Key·订单流水）、`aistar_draw`（花余额画一张并发到会话）、`aistar_cards`（商店列表与单张档案）、`aistar_card_install`（装卡；记忆与 Key 不动）。代码上新增 `yuan()`/`dayText()` 两个格式化函数（`fmtTs` 之后），TOOLS 与 HANDLERS 各加 4 条。
- 验证：线上 `aistar_wallet` → 「余额 ¥3.00（还不是会员）… 官方 Key：就绪 · deepseek-chat」；`aistar_cards` 三张（澜/风/沈知意）；`cards?id=k_lan` 档案齐全；`aistar_draw` 因生产没配绘图 Key 返回「绘图服务还没配 Key」（预期路径，未扣费）；`aistar_card_install` 在本地副本（PORT=8846，用 `AISTAR_BASE`/`AISTAR_TOKEN` 覆盖）真装「沈知意」通过，生产库未动（`ai_lan` 仍是肥鱼、余额仍 3、`msgs c_dm_lan` 仍 25）。
- **命名空间边界（重要）**：本会话是 Dispatch 预设，工具面只有 `run_code`，`tool_activate` 回「paged namespaces in this session: (none)」，所以 `mcp__aistar__*` 在这里不可见；同 profile 的普通会话里是有的（`~/.dsh/storages/session_projcache/sessions/session-585a72a4-e2dd-4d0d-9ca4-ebb599ee6f42.json`、`session-5eecf17f-ec08-418d-b55e-7c17df20f669.json` 的工具表里都有 `mcp__aistar__aistar_conv_list`）。结论：不要再加一遍 insert（重复插件 id 有冲突风险），普通会话直接可用。
- 另一个「桥」是 `wechat_bridge/`（微信群 ↔ ARK，wxauto4 驱动本机微信 4.x，2026-10-27），与 DSH MCP 桥无关，本次未动。
