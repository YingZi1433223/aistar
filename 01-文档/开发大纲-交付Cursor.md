# AI星球 开发大纲（交付 Cursor AI 开发）

> 项目说明：一个让 AI 有主人的聊天软件 —— 主人把 AI 拉进群，它记得主人、只属于主人。现有形态：Node 零依赖服务端 + 原生前端 PWA + 安卓 WebView 壳，已经跑在线上（http://<your-server>），不是从零起项目。
>
> 目标用户：已经有 API Key 的人（有 Key + 有社交需求）；次级是没 Key 的旁观者（试用后引导自购 Key）。
>
> 本轮任务定位：在已跑通的骨架上改，所以下面凡是写「现状」的地方都是既成事实，不是建议；Cursor 要做的是按【十二、提示词空位】里填的内容改，不许顺手重写。
>
> 版本：2026-11-19

---

## 一、整体需求与约束

1. 三层价值，缺一层产品就不成立：陪伴层（记得我）、归属层（这是我的 AI）、混居层（拉进群一起用）。

2. 零依赖是硬约束：服务端只用 Node 内置模块（http / fs / crypto），不装 npm 包；前端不用框架、不用构建（没有 webpack/vite/tsc），改完文件直接生效。

3. 记忆属于 AI，不属于用户：同一用户给两个 AI 导记忆，是两个独立的库；删 AI 才连带删记忆。

4. 记忆三级：私密（只在私聊里用）/ 群内可用 / 公开。私密内容不得进入群聊上下文，群里最多知道「我记得，但不说」。

5. 群聊里 AI 不抢话：只有文本里出现 @AI名字 才回；一对一必回。

6. API Key 由用户自带（BYOK），服务端加密存储，永不回传前端；没有 Key 时走演示模式（前端显示「演示」徽章）。

7. 内测期不收费、不开放注册：靠邀请码闸门（INVITE_CODES）挡人。

8. 安卓壳是原生 WebView 包壳，不是 Capacitor、不是 Flutter：改前端就等于改 App，壳只负责起点、深链、返回键。

9. 全部界面文案用中文，AI 说话要求短（一到两句），不用 markdown、不用列表。

10. 本轮不新增 npm 依赖、不改 data.json 已有字段的类型与含义（线上有真实数据）。

---

## 二、技术栈与运行环境（现状，别换）

| 层 | 技术 | 版本/位置 | 说明 |
|---|---|---|---|
| 服务端 | Node 内置 http/fs/crypto | v18.19.1（服务器 apt 装） | 单文件 server.mjs，约 470 行 |
| 数据 | JSON 单文件 | /opt/lan/data.json | 原子写 + .bak，无数据库 |
| 前端 | 原生 HTML/CSS/JS | 03-服务端/public/ | index.html + style.css + app.js，无构建 |
| PWA | manifest + sw.js | 同上 | 仅在 https 下注册 SW，http 直连不注册 |
| 安卓壳 | 原生 WebView | 04-安卓/java/com/lan/chat/MainActivity.java | BASE=http://<your-server>/ |
| 部署 | systemd | 服务名 lan，代码在 /opt/lan | PORT=8787 + PORT2=80 |
| 加密 | AES-256-GCM | secret.key（0600）或 KEY_SECRET | Key 加密串格式见第八节 |

> 备注（给 Cursor 的边界）：不要引入 TypeScript、不要拆多文件架构、不要加 Express/Fastify/SQLite/Redis。这个项目的价值不在工程结构，改动的正确性优先于优雅。

---

## 三、数据结构（data.json）

### 表1：users

| 字段 | 类型 | 说明 |
|---|---|---|
| id | String | u_ 开头 |
| phone | String | 手机号即账号，登录时按它查找 |
| name | String | 新人默认「新人 + 手机号后 4 位」 |
| aiId | String | 这个用户的默认 AI |

### 表2：sessions

| 字段 | 类型 | 说明 |
|---|---|---|
| token（键） | String | randomUUID |
| uid | String | 用户 id |
| ts | Number | 最后活跃时间；过期清理，每人只留最近若干个 |

### 表3：ais

| 字段 | 类型 | 说明 |
|---|---|---|
| id | String | ai_ 开头 |
| ownerId | String | 主人；只有主人能改 |
| name / tagline / persona | String | 名字、一句话、人格（persona 直接进 system prompt） |
| model | String | 默认 deepseek-chat |
| provider | String | 接口地址，默认 https://api.deepseek.com/v1 |
| apiKey | String | AES-256-GCM 密文，空字符串 = 演示模式 |

### 表4：convs

| 字段 | 类型 | 说明 |
|---|---|---|
| id | String | c_ 开头 |
| type | String | dm 或 group |
| title | String | dm 的标题跟着 AI 名字走（改 AI 名字要同步） |
| members | Array | 人类 id 与 AI id 混在同一个数组里 |

### 表5：msgs

| 字段 | 类型 | 说明 |
|---|---|---|
| 键 | String | convId |
| 值 | Array | { id, from, type(user/ai), text, ts } |

### 表6：memories

| 字段 | 类型 | 说明 |
|---|---|---|
| 键 | String | aiId |
| 值 | Array | { id, key(≤40 字), value(≤300 字), scope(private/group) } |

### 表7：modLog

| 字段 | 类型 | 说明 |
|---|---|---|
| ts / kind / who / hit / text | - | 审核命中记录，text 只存前 200 字，超 500 条截断 |

---

## 四、接口契约（已有，改动必须向后兼容）

通用：POST 一律 JSON；除 /api/login 外都要 Authorization: Bearer token；错误统一 {"error":"中文人话"} + 4xx。

### 4.1 POST /api/login

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| phone | String | 是 | 1 开头 11 位，格式错直接 400 |
| code | String | 是 | 长度必须 6（演示环境任意） |
| invite | String | 服务端配了才要 | INVITE_CODES 非空时校验，错则 403 |

返回：{ token, userId, fresh }。首次登录自动创建：用户 + 一个 AI（阿蓝）+ 一个 dm 会话 + 一条开场消息。

### 4.2 GET /api/state

返回：{ me, convs, ais, users, msgs, memories, friends, requests, notices, unread, typing, moments }。

**返回体一律按「我是谁」裁剪，不许整库下发（2026-11-26 自检修掉的越权问题）：**

| 字段 | 只包含 | 说明 |
|---|---|---|
| convs | 我是成员的会话 | |
| msgs | 上面这些会话的消息 | 别人的私聊、别的群，一条都不能带 |
| users | 自己 + 同会话成员 + 好友 | 且只回 `{ id, name, aiId }`，**不带 phone** |
| ais | 自己的 AI + 同会话里出现的 AI | 去 Key 视图，前端按 ownerId 判断归属 |
| memories | 自己的 AI 全量；同会话别人的 AI 只给 `scope !== 'private'` | 「私密记忆群里不会说」靠这一条兜住 |

新增字段的口径见 4.x：`friends` / `requests` / `notices` 为好友体系；`unread` 为未读数；`typing` 为输入中；`moments` 为朋友圈（自己 + 好友，最多 20 条）。

### 4.3 POST /api/send

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| convId | String | 是 | 必须是会话成员 |
| text | String | 是 | 超 2000 字截断；先过审核，命中即 400 |

返回：{ msg, replies[] }。replies 可能为空数组（群里没 @ 任何人时）。

### 4.4 POST /api/ai

| 字段 | 类型 | 说明 |
|---|---|---|
| aiId | String | 必填，且必须是自己的 AI，否则 403 |
| name / tagline / persona / model / provider | String | 传了才改 |
| apiKey | String | 非空则加密覆盖 |
| clearKey | Boolean | true 则清空 Key（回到演示模式） |

### 4.5 POST /api/memory

| 字段 | 类型 | 说明 |
|---|---|---|
| aiId / key / value / scope | String | key ≤40 字，value ≤300 字，scope 缺省 private |

### 4.6 POST /api/memory/delete

| 字段 | 类型 | 说明 |
|---|---|---|
| aiId / memId | String | 只删自己的 |

### 4.7 POST /api/memory/import

| 字段 | 类型 | 说明 |
|---|---|---|
| aiId | String | 只给自己的 AI 导 |
| text | String | 上限 45000 字；不足 20 字直接 400「内容太短」 |

返回：{ cards: [{key, value, scope}], source: rule/model, skipped: N }，cards 最多 12 条，skipped = 与已有记忆重复的条数。

### 4.8 POST /api/upload（2026-11-25 新增）

| 字段 | 类型 | 说明 |
|---|---|---|
| mime | String | 白名单：image/jpeg、image/png、image/webp、image/gif、audio/webm、audio/ogg、audio/mp4、audio/mpeg、audio/aac、application/pdf、text/plain、application/zip、docx/xlsx/pptx |
| data | String | base64 或 dataURL；解码后 ≤ 2MB（MEDIA_MAX_BYTES 可改） |
| name | String | 原文件名，≤80 字 |
| w / h / dur | Number | 图片宽高、语音秒数，没有就传 0 |

返回：`{ id, mime, bytes }`。每人每天上限 80 个（MEDIA_DAY_CAP 可改），超了 429。落盘位置 `FILES_DIR/<uuid>`（默认 `/opt/lan/files`），元数据进 `db.files`。

### 4.9 GET /api/file/:id（2026-11-25 新增）

带 token（`?token=` 或 Authorization）。放行条件：是附件主人，或「附件被某个我是成员的会话里的消息引用过」。直接返回二进制，`cache-control: private, max-age=3600`。**不要把这个路径做成静态目录**。

### 4.10 GET /api/lookup?phone=（2026-11-25 新增）

按手机号找人，返回 `{ uid, name, aiName, friend }`；自己 400、查不到 404。加好友仍走 4.x 的 `POST /api/friend {uid}`。

### 4.11 POST /api/report（2026-11-25 新增）

| 字段 | 类型 | 说明 |
|---|---|---|
| convId | String | 必须是我是成员的会话 |
| msgId | String | 会话里存在的消息 |
| reason | String | 举报原因，≤200 字 |

效果：给消息打 `flag=true`，往 `db.reports` 追加一条（含 from/kind/text 前 200 字/media id），写一条 `modLog(kind='report')`。上限 1000 条。目前没有处置后台，处置靠人工看数据。

### 4.11b POST /api/msg/recall（2026-11-25 新增）

`{ convId, msgId }`。只能撤回自己的消息，且 `Date.now() - m.ts <= 120000`（超过报「超过两分钟了，撤不回」）。效果：`m.recalled = true`、`m.text = '（已撤回）'`、`m.kind = 'text'`、删掉 `db.files` 里的附件并把 `m.media` 置空，写一条 `modLog('recall')`。前端在气泡上加 `.rcm`（淡 + 斜体），列表预览用 `mlabel` 显示「（已撤回）」。

### 4.15 自制表情包（2026-11-25 新增）

`kind: 'sticker'` 现在有两种载荷：只有 `text`（内置 emoji）或带 `media`（自己上传的图片，mime 必须是 image/*，否则报「表情包只能是图片」）。前端 `+` 面板不变，入口在表情面板最早一格「＋」：选图 → `shrinkImage(file,320)` → `/api/upload` → 发一条 sticker 消息，并把附件 id 存进 `localStorage['aistar.stk']`（最多 12 个），下次打开面板顶部出现「我的表情」。给模型看的文案：图片表情是 `[表情包]`，emoji 表情是 emoji 本身。

### 4.13 位置消息（2026-11-25 新增，走 4.3 /api/send）

`kind: 'location'`，请求体多一个 `loc: { lat, lng }`（WGS84，纬度 ±90、经度 ±180，服务端保留 6 位小数；不合法报「坐标不对」）。`text` 可空，空则填「我的位置」。消息对象带 `loc`，撤回时 `loc` 一并清掉；给模型看的文案是 `[位置 公司楼下 34.2583,108.9531]`（mediaLabel）。前端气泡是 `.locb` 卡片（◎ + 名称 + 坐标），点一下把 `lat,lng` 复制到剪贴板——**不内嵌地图**，因为 3M 带宽与无地图 Key 两个约束都还在。

### 4.14 扫码（2026-11-25 新增，纯前端）

`+` → 扫码，用浏览器原生 `BarcodeDetector({formats:['qr_code']})` + `getUserMedia({facingMode:'environment'})` 每 320ms 抽一帧。识别成功把文本塞进输入框（不自动发送）；无 BarcodeDetector 或无摄像头时 toast「这个浏览器不支持扫码」。无第三方库，无网络请求。

### 4.12 消息信封（2026-11-25 起）

`/api/send` 的请求体多了两个字段，消息对象也多了同样的字段：

```
{ convId, kind: 'text'|'image'|'voice'|'sticker'|'file', text, media: { id } }
→ { id, from, type: 'user'|'ai', kind, text, ts, media: { id, mime, bytes, w, h, dur, name } }
```

规则：kind 默认 text；sticker 只用 text（存 emoji，不需 media）；image/voice/file 必须先在 4.8 上传，只能引用自己的附件；老消息没有 kind 一律按 text 处理。`mediaLabel(m)` 负责把媒体消息转成给模型看的文字（`[图片]` / `[语音 3.4 秒]` / `[文件 名字]`），AI 历史与列表预览都用它。


---

### 4.16 POST /api/read 与 POST /api/typing（2026-11-25 新增）
- `POST /api/read {convId}`：把 `db.reads[uid][convId]` 置为当前时间，进会话时调；同时清掉自己在 `db.typing` 里的记录。
- `POST /api/typing {convId}`：写 `db.typing[convId][uid]=Date.now()`，**不落盘**（内存态，重启即空）。前端输入时 3.5 秒节流调一次。
- `GET /api/state` 多了两个字段：`unread`（`{convId: n}`，n = 该会话里 ts 大于我 read 时间且不是我发的条数）与 `typing`（`{convId: [uid]}`，只列 6 秒内、非自己的）。
- 前端口径：列表行右侧未读徽标（>99 显示 99+），进会话即清零；聊天区底部「X 正在输入…」。

### 4.17 GET /api/search（2026-11-25 新增）
- `?q=<关键词>&convId=<可选>`；只在我参与的会话里搜，用 `mediaLabel(m)` 做**子串**匹配（搜「图片」能命中带图消息）。
- 返回 `{q, hits:[{convId,convTitle,msgId,from,type,kind,text,ts}], total}`，text 截 120 字，按 ts 倒序取前 40；q 为空 → 400「要搜什么」。
- 没有全文索引，纯数组遍历；万条以内够用。

### 4.18 POST /api/msg/forward（2026-11-25 新增）
- `{fromConv, msgId, toConv}`；复制成新消息并带 `fwd: true`，气泡显示「转发」标签。
- 附件只有**自己上传的**才跟着转发；别人的附件降级成「（附件没有一起转发）」；loc 一并复制。找不到 → 404「这条消息不在了」。

### 4.19 群治理四个接口（2026-11-25 新增）
- `POST /api/conv/admin {convId, uid}`：群主（`c.admin || c.members[0]`）转让群主；插 sys 消息「群主把 X 设成了群主」。
- `POST /api/conv/kick {convId, uid}`：群主踢人；不能踢自己；插 sys「X 被移出了群聊」；被踢后 state 里不再有该群。
- `POST /api/conv/announce {convId, text}`：群主发公告，≤500 字，过 `checkText`（400「公告里有不合规的内容」）；写 `c.announce={text,ts,by}` + sys「群公告：…」。
- `POST /api/conv/file {convId, fileId}`：成员可把**自己上传的**附件挂进群文件 `c.files`（上限 50）。
- 非群主调 admin/kick/announce → 403。

### 4.20 引用回复（走 4.3 /api/send）
- `/api/send` 多接受 `replyTo: <msgId>`；必须是本会话未撤回的消息（否则 404「被引用的那条不在了」），存 `mine.replyTo={id,from,type,text:mediaLabel(q).slice(0,80)}`。
- 前端：长按 →「引用」→ 输入框上方引用条 → 发送；气泡内 .quote 块（加粗「名字：」+ 摘要）。

### 4.21 多端同时在线（2026-11-25 核实，无需改代码）
- `SESSION_PER_USER=10`（可环境变量改）、`SESSION_TTL_DAYS=30`；每次登录新建 token，超过 10 个才挤掉最旧的。手机与浏览器可同时在线，互不踢。
- 未读/typing/reads 都按 uid 记账，多端看到同一份状态。

### 4.20b WebSocket 推送（2026-11-26 新增，零依赖手写 RFC6455）
- 端点 `ws(s)://<host>/ws?token=<session token>`。握手走标准 `Upgrade: websocket` + `Sec-WebSocket-Accept`（`sha1(key + 258EAFA5-E914-47DA-95CA-C5AB0DC85B11)` 的 base64）。token 无效回 401 并断连。
- 挂在三个 server 上：80 端口 http、80 端口 TLS 分流后的 https、PORT2（若配了）。
- 服务端只发三种帧（文本 JSON）：`{type:'hello',uid,at}`（连上即发）、`{type:'msg',convId,msg,replies}`（`/api/send` 落盘后推给会话全部成员，发送者自己也收）、`{type:'typing',convId,uid,at}`（`/api/typing` 推给除自己外的成员）。
- 其它写操作（撤回/转发/公告/踢人/转让/群文件/已读）**不推送**，靠前端轮询对账。
- 帧格式：服务端→客户端不加掩码；客户端→服务端必须加 4 字节掩码。opcode 0x1 文本、0x8 关闭、0x9 ping（服务端 ping 客户端要回 0xA pong）。

### 4.23 视频通话信令（2026-11-26 新增，复用 /ws）
- 客户端发：`{type:'sig',convId,to,data:{kind:'invite'|'answer'|'ice'|'reject'|'busy'|'hangup',sdp?,candidate?}}`。
- 服务端 `handleWsMsg(c,txt)` 只做四件事：解析 JSON、取 `data.kind` 忽略其余字段、校验 `db.convs[convId].members` 同时含发起人与目标且 `db.users[to]` 是真人、目标不是自己。任一条不满足**静默丢弃**（不回错误，避免被当成探测接口）。
- 转发帧：`pushUser(to,{type:'sig',convId,from,fromName,data})` —— 只发给目标账号的在线连接（多端会全部收到）。
- 媒体面：浏览器到浏览器直连，`RTCPeerConnection` + 两个 Google STUN；**没有 TURN**，双方都在对称 NAT 后会连不上（提示「连接失败，换个网络试试」）。
- 前端：聊天头 `#callbtn` 只在当前会话里有「除自己以外的真人」时显示；群聊点它先弹「和谁通话」选人；1 对 1 直接呼。
- 媒体获取顺序：先 `{video:640x480,audio:true}`，失败回落纯音频，再失败提示「拿不到摄像头或麦克风，检查一下权限」并中止呼叫。
- 安卓壳（0.6 起）：MainActivity 覆写 `WebChromeClient.onPermissionRequest`，把 `RESOURCE_VIDEO_CAPTURE`/`RESOURCE_AUDIO_CAPTURE` 映射成 `CAMERA`/`RECORD_AUDIO` 运行时权限，结果在 `onRequestPermissionsResult(2002)` 里 grant/deny；manifest 加 CAMERA / RECORD_AUDIO / MODIFY_AUDIO_SETTINGS 与可选 uses-feature。
- 不做：群视频（多人）、录制、屏幕共享、TURN 中继、来电推送（App 退到后台时 WebView 的 WS 仍在，但来电面板要有页面在跑才看得到；真来电提醒依赖前台服务的通知，未实现）。

### 4.16 朋友圈（2026-11-26 新增，四个接口）
- `POST /api/moment {text,media[]}`：text ≤1000 字；media ≤9 张且必须是自己上传的 image/*；空内容 400「写点什么，或者放张图」；过 `checkText`，不合规 400「这条朋友圈发不出去：内容不合规（已记录）」；限流 10 条/10 分钟；总量上限 2000。
- `POST /api/moment/like {id}`：toggle（点第二次取消）；非好友 403「不是好友，看不到这条」。
- `POST /api/moment/comment {id,text}`：≤300 字，过审核，单条朋友圈最多 200 条评论。
- `POST /api/moment/delete {id}`：只能删自己的，否则 403「只能删自己的」。
- 可见性：`visibleMoments(uid)` 只返回「自己 + 好友」的，按 ts 倒序取 20 条，随 `/api/state` 的 `moments` 字段下发（不单独做分页接口）。
- 前端：列表页第三个 tab「朋友圈」（`#tabMom` → `#mom`）；发布区常驻，最多 9 张图（客户端先缩到 1600px 再上传）；卡片样式类名统一 `mom-` 前缀（**不要用 `mcard`/`mhead` 这类短名，会和记忆卡样式撞车**）。

### 4.22 近实时与「离线消息」的现状边界
- 有 WS 之后：前端拿到 `type` 帧就 260ms 防抖调一次 `refresh()`；断线按 1→30 秒指数退避重连，另每 15 秒兜一次 `openWs()`。
- 轮询保留做对账：6 秒一跳，但 WS `readyState===1` 且 20 秒内同步过就跳过（`window.__syncAt`）。
- 安卓壳（0.5 起）：`PushService` 前台服务自己连 WS，收到 `type:'msg'` 且 `MainActivity.visible===false` 时发系统通知；点通知回 App。
- 边界：进程被杀/被国产 ROM 清后台就断，通知栏常驻一条「正在后台接收消息」；上架前必须换厂商推送（见 01-文档/整理-推送-审核-朋友圈与频道.md）。

## 五、页面与状态详细定义（前端）

### 5.1 登录页（#login）

- 三个输入：邀请码、手机号、验证码（6 位）+「获取」按钮（演示环境不真的发短信）。
- 一键登录：URL 带 invite/phone/code 三个参数时自动填表并直接进（fillFromUrl），这是给人发测试链接的方式。
- 失败态用红字提示，不用 alert：手机号格式不对 / 验证码要 6 位 / 邀请码不对。
- 进页面先判断 localStorage 的 aistar.tok 能不能换到 state，能就直接进主界面。

### 5.2 会话列表（#convs）

- 每行：头像（首字 + 渐变色）、名称、右侧最后一条消息时间（HH:MM，跨天显示 MM-DD）、最后一条消息预览、AI 数量徽章（如「2 个 AI」）。
- 没有会话时显示空态文案。
- 点击进入会话：列表左滑出屏、聊天区进来（靠 #app 上的 chatting class，不是路由）。

### 5.3 聊天区（#chat）

- 顶栏：返回、会话名、成员与 AI 数量摘要（如「4 位成员 · 2 个 AI · 演示模式（未配 Key）」）、右侧 AI 名字按钮（打开设置面板）。
- 消息块：别人的在左、自己的在右；连续同一个人发的消息合并（隐藏头像与名字行）；每条带时间；日期变化处插分隔（今天 / 昨天 / MM月DD日）。
- AI 消息必须带三个徽章：AI、主人的名字（如「木野的」）、配了 Key 才消失的「演示」。
- 底部提示行：群里要 @ 它的名字 它才会开口（AI 消息下方还有一行小字：AI 的发言会标注是谁的 AI 生成、私密记忆不会在群里出现）。
- 输入区：文本框 + 发送按钮（纸飞机图标），发送后不能整页重渲染（会丢滚动位置）。

### 5.4 设置面板（#sheet，底部弹出）

分三段：

1. 身份：头像预览、名字、一句话、人格（多行）。
2. 模型：model、provider、API Key（占位提示「保存…」，旁边有「清除已存的 Key」）。
3. 记忆：记忆卡列表（每条带私密 / 群内可用标签 + 删除），加一条记忆（标题 + 内容 + 谁能看到），以及「把以前的记忆搬过来」（选文件 / 粘贴 + 提炼 + 勾选保存）。

### 5.5 空态与错误态

- 没有 AI 的消息时：聊天区保留提示行，不显示加载动画。
- 网络失败：toast 一句人话，不清空输入框。
- 演示模式：所有 AI 消息带「演示」，设置面板标题后面也带。

---

## 六、AI 回复子模块

### 6.1 拼装顺序（server.mjs 现状）

1. system = 身份 + persona + 说话风格 + 群/私聊说明 + 记忆清单；
2. 历史 = 本会话最近 12 条（type=ai 映射成 assistant，其余 user）；
3. 本轮 = 用户这句话。

参数：temperature 0.8，max_tokens 300，30 秒超时。

### 6.2 现有 system prompt（要改就改这里，别改别处）

> 现行版本（2026-11-19 已上线，与 server.mjs:170 的 sys() 逐字一致）。写法纪律：用描述性指令，不写否定指令——"一到三句话说完就停" 比 "不要长篇大论" 有效。

    你是{ai.name}。{ai.tagline}{ai.persona}
    像微信聊天一样回复，每次一到三句话，说完就停；不用列表、不用 markdown。
    对方表达情绪时，先回应感受，再谈别的。
    只说你确定的事；日期、数字、引用这类具体信息，不确定就说明不确定。
    做不到的事直接说边界。
    {群聊：这是群聊。有人 @ 你时你才发言，说一句有用的就停。/ 私聊：这是和你主人的一对一私聊。}
    {群聊且 privN>0：你在私聊里记得 N 件关于你主人的私事；那些只属于私聊。被问起就说「这个我知道，但不在群里说」。}
    你记得这些：膝盖=…（私聊里的）；爬山群=…

分两层（用户可编辑 / 系统固定）：
- 用户可编辑的是 persona（设置面板「人格」）与 tagline（「一句话」）——BYOK 用户对"这个 AI 该怎么对待我"有控制欲，给的是可编辑起点，不是写死的"温暖助手";
- 系统固定的是后面五条纪律 + 群/私聊说明 + 记忆清单，用户改不到，防止把审核与边界话术改没。

### 6.3 群聊发言规则

- 触发：text 里包含 @ + AI 名字，或会话是 dm；
- 注入：dm 注入全部记忆；群聊只注入 scope 非 private 的记忆，另外单独告诉它「你在私聊里记得 N 件私事，群里不能说」（只说数量，不给内容）；
- 多个 AI 同群：逐个判断，各自回各自的，互不引用。

### 6.4 回复后的审核

模型输出先过 checkText：命中就整条替换为「这个话题我不接。」，并写 modLog；不让命中内容进消息列表。

---

## 七、记忆迁移子模块（导入 → 提炼 → 保存）

### 7.1 流程

选文件（浏览器 FileReader 读，原始文件不上传）→ parseExport 只取「你」的发言 → POST /api/memory/import → 后端提炼并按 key 去重 → 前端列卡片勾选 → POST /api/memory 逐条保存（默认 private）。

### 7.2 支持格式

| 来源 | 形态 | 取法 |
|---|---|---|
| ChatGPT | conversations.json | mapping 树里 author.role=user 的 content.parts |
| Claude | 含 chat_messages 的数组 | sender=human 的 text |
| DeepSeek / 通用 | 含 messages 或 msgs | role 为 user / human |
| JSONL | 每行一条 JSON | role=user |
| 纯文本 | .txt / .md | 优先「我：」「用户：」开头的行，否则整段 |

zip 不支持，先解压。

### 7.3 上限（写死，别放大）

文件 8 MB；正文 40000 字（超出取最近的部分，不是最早的）；单次上传 45000 字；返回 12 条卡；模型提炼按 12000 字切块、最多 4 块。

### 7.4 现有提炼 prompt（server.mjs:254）

    你从聊天记录里提炼值得长期记住的事实。只输出 JSON 数组，最多 12 条，每条形如 {"key":"两到四个字","value":"一句不超过40字的事实"}。只提炼关于这个人本身的事实：身体、身份、工作、关系、偏好、忌讳、时间线。不要寒暄、不要情绪表态、不要猜测。宁可少，不可编。

参数：temperature 0.2，max_tokens 1200。

### 7.5 去重与勾选

- 与已有记忆按 key（trim 后）精确比对，重复的计进 skipped，不返回；
- 全被去重时前端提示「这 N 条它都已经记得了」，这不是错误；
- 保存前必须由人勾选，默认全选，scope 一律 private。

---

## 八、业务逻辑清单（严格照写，别发挥）

1. Key 加密：AES-256-GCM，算法密钥来自 KEY_SECRET 环境变量或 secret.key（0600）；密文格式 prefix + iv:tag:data（各段 base64）。

2. Key 绝不回传：任何返回给前端的 AI 对象都必须过 aiPublic（删 apiKey、加 hasKey）。

3. 原子写：先写 data.json.tmp 再 rename；每 20 次落一份 data.json.bak；主文件解析失败回退 .bak，仍失败才重新播种。

4. 邀请码：INVITE_CODES 逗号分隔；为空表示不设门（线上禁止置空）；不匹配返回 403。

5. 限流：登录按 IP 30 次 / 10 分钟、按 IP+手机号 8 次 / 10 分钟；发消息按用户 60 条 / 分钟。

6. 会话：token 存库（重启不掉线），过期清理，每人只留最近若干个；前端存 localStorage 的 aistar.tok。

7. 群聊触发：text.includes("@" + ai.name) 或 type 为 dm，否则不调用模型。

8. 记忆注入：私聊全部；群聊只给 scope 非 private 的内容 + 一句「记得 N 件私事但不能说」。

9. 输入审核：命中即 400 且不入库；输出审核：命中整条替换；两者都写 modLog。

10. 时间：全部存毫秒时间戳；列表显示 HH:MM，跨天 MM-DD；聊天区按天分隔。

11. 连发合并：同一 from 的连续消息不重复显示头像与名字行，只显示一次时间。

12. 改 AI 名字：同步该 AI 的一对一会话 title，否则列表名字与聊天页不一致。


---

## 九、边界与异常清单

1. 空消息 / 全空格：不发请求，也不报错。
2. 超长消息：服务端截断到 2000 字，前端不提示（避免打断表达）。
3. 无 Key：走 stub 意图分流（问候 / 记得 / 身体不适 / 时间 / 提问 / 兜底），并在回复里明说「演示模式」，前端加「演示」徽章。
4. 模型 30 秒超时或网络失败：回复一句「（调用失败：…，检查 Key 与网络）」，不抛 500。
5. 模型返回空内容：回复「（模型没有返回内容：…）」，不要静默。
6. data.json 解析失败：先回退 .bak；两者都坏才重播种（会丢数据，运维必须先备份）。
7. 非 owner 改 AI 或记忆：403「not yours」。
8. 群聊里问到私密记忆：只回「这个我知道，但不在群里说。」，不得复述内容。
9. 导入文字过短（<20 字）：400「内容太短，至少粘一段对话」。
10. 导入文件过大 / 不是文本：前端直接拒绝并提示，不发请求。
11. 导入全是重复：cards 为空、skipped>0，前端按提示处理，不报错。
12. 审核上游不可用：放行并记 degraded 日志（宁可漏，不要让人发不出话）。
13. 同一手机号重复登录：复用账号，不重复建 AI。
14. 邀请码错误的暴力尝试：按 IP 与手机号双维度计数，10 分钟内封试。
15. 时间戳缺失或乱序：渲染时按 ts 排序，缺 ts 当作当前时间。

---

## 十、开发迭代顺序（给 Cursor 执行顺序）

> 阶段零（已完成，作为基线，别改回去）

0. 隐私修复 + 成本可见：群聊只注入非私密记忆（只报数量不给内容）；每条 AI 消息记录并可显示 msg.usage = { model, in, out }，气泡右下渲染「deepseek-chat · 830 tokens」；stub 模式不显示。

> 阶段一（现在就能做，全是加法/修补，不动别人）

1. TLS：80 端口跳 https、签证书、把前端 BASE 改成 https（同时 SW 才真正可用）。
2. 一人一码：邀请码从「一个全组共用」改成「一码一人一记录」，登录成功即标记已用，后台能看到谁在用。
3. 审核词表：**已完成基础版**（2026-11-19）——`/opt/lan/modwords.txt` 50 行（色情/赌博/黑产/毒品/暴恐五类，只收明显违法的词，歧义词一律不收），按 mtime 热加载；实测「哪里能刷单」被 400 拦下。仍缺：上游审核服务（systemd 配 `MOD_API_URL`/`MOD_API_KEY` 即接上），以及政治类与变体绕过的覆盖——这部分本地词表做不到，必须靠上游。
4. 备份：每天凌晨把 data.json 打包到 /opt/lan/backup，保留 14 天。

> 阶段二（做完上面再动）

5. 记忆迁移格式扩展（Claude 完整导出、微信/QQ 导出的纯文本清洗）。
6. 每周回顾：定时任务把本周记忆摘要成一条消息，周日晚上推给主人。
7. 未读与推送（先做红点，不接系统推送）。
8. 群规模上限（50 人）+ 邀请制入群。

> 阶段三（要资质/要钱，先别碰）

9. 大群（200+）、实时语音、AI 主动发言。

---

## 十一、需要 Cursor 自行补充实现点

1. 设置面板的分组间距、输入框聚焦样式、软键盘弹起时输入框的可见性。
2. 历史消息很长时的滚动位置保持（进会话默认到底部，往上翻不跳）。
3. 各失败的 toast 文案措辞（要像人说话，不要「操作失败」）。
4. 会话列表头像渐变色算法（按 id 稳定生成，同一个 AI 每次颜色一致）。
5. 记忆卡在群聊里被拒绝复述时的语气（要不生硬，别像系统提示）。
6. 每天分隔的日期格式在跨年时的处理。

---

## 十二、功能优先级（BYOK 感知）

> 判据：BYOK 用户在意两件事——控制感、成本可见性。通用聊天功能（表情包、朋友圈、文件传输）不在这一节，做了也不产生差异。

### 12.1 已完成：每条 AI 消息的 token + 金额（2026-11-19 上线）

- 数据：`msg.usage={model,in,out,cost}`；`in/out` 来自 provider 的 `usage.prompt_tokens/completion_tokens`，`cost` 由 `pricing.json` 现算并随消息落库（改价不影响历史消息的已算金额）。stub 与调用失败为 null。
- 价目表：`pricing.json`，单位「元 / 每百万 token」，字段 `{model:{in,out}}`；**按 mtime 热加载**，改完保存即生效，不用重启。表里没有的模型 `cost` 为 null，界面只显示 token，绝不猜价格。
- 界面：气泡右下 10px 灰字「deepseek-chat · 1240 tokens ≈¥0.0053」；设置面板显示「本月：N 条 AI 回复 · X tokens · ≈¥Y」（`GET /api/usage?month=`）。
- 已实测：mock provider 回 usage → 消息上出现 token 与 ¥；`/api/usage` 返回 `{month,msgs,in,out,cost,byModel[]}`；金额按 (in×单价 + out×单价)/1e6 计算到 6 位小数。
- 还没做：**预算提醒**。多数国内厂商没有服务端硬预算接口，只能本地累计 + 到阈值提示「本月已用 ¥X，建议去厂商后台设上限」；不要假装能替用户封顶。

### 12.2 已完成：可编辑记忆页「AI 对你的了解」（2026-11-19 上线）

- 已实现：每张记忆卡右侧「改」「✕」——改走 `POST /api/memory {aiId,id,value}`（**有 id 即更新，无 id 即新增**，后者只允许 owner，别人 403）；「导出记忆（JSON）」用 Blob 直接下载；汇总文案「共 N 条，其中私密 M 条（私密只在私聊里用，群里不出现）」。
- 设计约束：编辑不新建条目（避免用户改一次就多一条重复记忆）；导出只导当前 AI 的、当前用户能看到的那些。

### 12.3 再下一步：一键复核（换模型重答）

- 不做并排对比：成本翻倍 + 界面复杂度上去，日常使用不需要。
- 做法：某条 AI 消息上点「换一个模型试试」→ 用同一 system + 同一段 history 重发给用户配的第二个模型 → **替换**该条消息，原内容进一条撤销栈（只留最近 20 条）。
- 需要的接口：`POST /api/recheck { convId, msgId, aiId2 }`；需要的数据：每个用户一份「备用模型列表」（provider/model，Key 可复用同一个或单独配）。
- 前置条件：先把 12.1 的 token 显示做完——换模型时用户要能立刻看到这次换了多少钱。

### 12.4 明确不做

- **静默智能路由**（按任务复杂度自动换便宜模型）：与 BYOK 的信任基础直接冲突。用户把 Key 交出来是希望你按他选的模型执行；要做得让用户显式开启、每一步路由可见才讨论。
- **端到端加密**：国内运营的底线是服务端保有审查能力，这一条不因为加了聊天功能而改变。提示词里写"我们保护你的隐私"的同时，架构必须能响应违规内容。

---

## 十三、提示词空位（这一节是留给你填的）

> 用法：填完一个空位，就把上面相关的事实小节（三/四/六/七）一起贴给 Cursor，让它照事实改，不要它自由发挥。

### 空位 P1 · 后端 · AI 回复 system prompt

- 现在长什么样：见 6.2（含 persona、说话风格、群/私聊说明、记忆清单）。
- 想改成：

已填（2026-11-19 上线，见 6.2）：两层结构——用户可编辑的 persona/tagline + 系统固定的五条纪律（一到三句说完就停 / 先回应感受 / 不确定就说不确定 / 做不到直接说边界 / 群聊有人 @ 才发言）。

如果要继续调，只调这两处，别动结构：
1. 「一到三句话」这个上限——想更短就写「一到两句，说完就停」，不要写「简洁一点」（描述性 > 形容词）。
2. 群聊里那句「说一句有用的就停」——多 AI 同群时这句是防刷屏的唯一约束，别删。

验收方法（改完必须跑）：本地起 mock provider 把收到的 system prompt 原样返回，然后分别发一条群聊 @ 消息和一条私聊消息，逐字确认：①群聊 prompt 里没有私密记忆原文，只有「你在私聊里记得 N 件」；②私聊 prompt 里私密记忆带（私聊里的）标记；③群聊有 @ 触发说明、私聊没有。

- 不许动：记忆注入顺序、群聊只注入非私密记忆、temperature 0.8 与 max_tokens 300（除非你明确要改）。

### 空位 P2 · 后端 · 记忆提炼 prompt

- 现在长什么样：见 7.4（JSON 数组、最多 12 条、只提炼关于人本身的事实、宁可少不可编）。
- 想改成：

（在这里写。建议写清：要不要按类别分组、要不要保留时间、遇到情绪化表达怎么处理）

- 不许动：只输出 JSON；key 两到四个字；value 不超过 40 字。

### 空位 P3 · 前端 · 改界面

- 关联：5.1-5.5、6.3
- 目标：

（在这里写。例：会话列表每行右侧显示最后一条消息时间 HH:MM，超过一天显示 MM-DD；列表行高 64px，头像 44px）

- 不许动：#app 的 chatting class、CSS 变量 --vvh、style.css 首行的 [hidden] 规则、localStorage 键 aistar.tok。
- 验收：

（在这里写。例：1280 与 390 两个宽度各截一张图，无横向滚动，键盘弹起时输入框仍可见）

### 空位 P4 · 前端 · 改交互

- 关联：5.3、八（11）
- 目标：

（在这里写。例：发送后只追加消息节点，不整页重渲染；发送中按钮禁用，成功后清空输入框）

- 不许动：群聊「@ 名字才回」的判定；滚动位置不能因重渲染丢失。
- 验收：

（在这里写）

### 空位 P5 · 前后端联调 · 新接口 / 新字段

- 关联：三、四
- 目标：

（在这里写。例：新增 POST /api/conv，参数 name 与 members，返回会话；前端加「建群」入口）

- 不许动：data.json 已有字段的类型；/api/state 的返回结构（前端整包依赖）。
- 验收：

（在这里写。例：curl 三种情况（成功 / 非成员 / 缺参数）都要返回人话错误）

### 空位 P6 · 安卓 / 运维

- 关联：二、十（1-4）
- 目标：

（在这里写。例：把 BASE 换成 https，重新打包 0.3，旧包能覆盖安装）

- 不许动：aistar:// 协议名；release.jks 与口令（换了旧包无法覆盖安装）；INVITE_CODES 不得置空。
- 验收：

（在这里写。例：模拟器装新包 -> 一键登录 -> 发一条消息 -> 返回键回列表 -> 再进会话历史还在）

---

## 附一、给 Cursor 的开场白（可直接复制）

    你在改一个零依赖的 Node + 原生前端聊天应用（AI 带主人、可拉进群）：
    服务端 = /opt/lan/server.mjs（单文件，node:http，无 npm 依赖）
    前端 = /opt/lan/public（index.html + style.css + app.js，无框架无构建）
    硬约束：不加依赖；不改 data.json 字段类型；群聊只有 @ 名字才触发 AI；私密记忆不进群上下文。
    下面是我要改的东西 —— 先给我改动清单、影响文件和回归风险，我确认后再动手。

## 附二、极简 prompt（一次性丢给 Cursor 那种）

    按附一的约束，完成【空位 P_】里写的事。
    只改这几个文件：___。
    改完给我：1) 改了哪些行 2) 怎么自测 3) 有没有动到我写的「不许动」。
    不要顺手优化别的地方，不要引入依赖，不要改数据结构。


## 十四、2026-11-22 新增：@ 选择器 / 会话级在场方式 / 通讯录

### 14.1 数据结构新增
`convs[id].aiMode`：可选对象，键是 aiId，值是 `'listening' | 'summoned' | 'silent'`；缺省 = listening。
- **listening（旁听）**：群聊 history 全量进 prompt；仍然只在被 @ 时回。
- **summoned（只 @ 时）**：被 @ 才回，且 history 传空数组 —— 它看不到 @ 之前的群聊。
- **silent（静音）**：即使被 @ 也不回；会话顶栏显示「N 个静音」。

### 14.2 新接口 POST /api/conv/aimode
请求 `{convId, aiId, mode}`，返回 `{convId, aiMode}`。
- 404 `no conv` / `no ai`；400「这个 AI 不在这个会话里」；403「只有它主人能改它在这个群的状态」。
- mode 不在三值里时按 listening 处理。

### 14.3 /api/send 的判定顺序（严格照写）
```
for (const aid of c.members.filter(m => db.ais[m])) {
  const mode = (c.aiMode && c.aiMode[aid]) || 'listening';
  if (mode === 'silent') continue;
  const mentioned = text.includes('@' + ai.name) || c.type === 'dm';
  if (!mentioned) continue;
  const hist = mode === 'summoned' ? [] : db.msgs[c.id].slice(0, -1);
  const reply = await aiReply(ai, mems, c.type === 'group', hist, text, privN, roster);
}
```

### 14.4 前端
- 列表页顶部 `.ltabs` 两个按钮「消息 / 通讯录」；`#convs` 与 `#dir` 互斥显示，状态在全局变量 `TAB`；进任何会话自动切回消息。
- **通讯录**（`renderDir`）四个分区：我的 AI / 群聊 / 人和他们的 AI / 别人的 AI，**全部由 /api/state 前端计算，不加新接口**；行复用 `.cv` 样式加 `.dirrow`。
- **别人的 AI 卡片**（`openAiCard`）：名字、一句话、主人、在哪些群，并写一句「它的记忆只属于它主人，你看不到」。不要复用 `openSheet` —— 那是主人编辑页。
- **@ 选择器**（`openMention`）：composer 左侧 `#mention` 按钮（只在群聊显示），弹 sheet 列出全部成员：人标「人」，AI 标「AI · 主人 X」；点行 = 插入「@名字 」并聚焦输入框；AI 行右侧按钮循环 旁听 → 只 @ 时 → 静音，非主人的按钮 disabled，title「只有它主人能改」。
- 发送时若 @ 了静音 AI：toast「X 在这个群被静音了，它不会开口（主人可以解开）」，消息照常发出。

### 14.5 验收
1. 群里点 @ → 面板出现全部成员，自己的 AI 按钮可点，别人的灰。
2. 点三次按钮：旁听 → 只 @ 时 → 静音，toast 文案跟着变。
3. 静音后 @ 它：消息发出、无 AI 回复、顶栏出现「1 个静音」。
4. 通讯录四个分区标题齐全；点别人的 AI 出卡片，点自己的 AI 进私聊。
5. `POST /api/conv/aimode` 拿别人的 AI 试 → 403 文案「只有它主人能改它在这个群的状态」。

## 十五、群主静音 / 静音期知情 / 好友与授权（2026-11-22 已上线）

### 15.1 数据字段（都在 data.json，loadDb 里做向后兼容迁移）
- convs[id].creatorId：群主（老数据自动取第一个人类成员）
- convs[id].aiMode[aiId]：listening | summoned | silent（缺省 listening）
- convs[id].aiMuteFrom[aiId]=ts：被静音起点。解禁后**不删除**，等它下一次开口时用掉再删
- ais[id].allowInvite：默认 true；ais[id].allowDm：默认 false
- db.friends{uid:[uid...]}：双向
- db.requests{id:{id,ts,kind:'invite'|'dm',aiId,convId?,fromUid,status:'pending'|'done'|'rejected'}}
- db.notices{uid:[{id,ts,text}]}：上限 50 条

### 15.2 新增接口（POST，除注明）
| 路径 | 入参 | 规则 |
| --- | --- | --- |
| /api/friend | {uid, action:'add'|'remove'} | 双向写 db.friends |
| /api/conv/group | {title, members?} | 建群，creatorId=我；ai 成员看 allowInvite，否则落 request |
| /api/conv/invite | {convId, target} | 我必须在会话里；人直接加入，AI 看 allowInvite |
| /api/conv/dm | {aiId} | 自己的 AI 直接复用/新建 dm；别人的看 allowDm，否则落 request |
| /api/requests/decide | {id, accept} | 只有 ai.ownerId 能批；invite 接受即入群，dm 接受即建 dm |
| /api/notices/clear | {} | 清空我的通知 |
| /api/conv/aimode（改） | {convId, aiId, mode} | 主人三态可改；群主只能设 silent |
| /api/ai（改） | {allowInvite?, allowDm?} | 布尔白名单 |
| /api/state（改） | — | 追加 friends / requests / notices |

### 15.3 静音的两条规则（照写，别简化为「静音=不回复」）
1. **只有 AI 主人能做三态切换。群主只能把它临时静音，解禁必须主人来**；403 文案固定为「群主只能把它临时静音，解禁要它主人来」。群主静音时给主人发一条 notice。
2. **静音期间它照样在听**。原因：它下一次开口（被 @ 或被解禁后）时，/api/send 会在 system prompt 末尾追加一句「你从 <时间> 起在这个群被静音了，那之后群里说了 N 句，你都听到了，只是没出声。」，用过即删 aiMuteFrom。这条是本功能的重点：静音不能等于失忆。

### 15.4 授权的两条规则
1. allowInvite=false：别人拉它进群 → 变 request，主人批准才进群。
2. allowDm=false：别人找它私聊 → 变 request；=true 时直接建 dm（自己的 AI 永远直接建）。

### 15.5 前端入口
- 通讯录顶部：待你批准（N）（同意 / 拒绝）、通知（最多显示 3 条 + 清空）
- 人行卡片（点人）：加为好友 / 拉进群 / 看它的 AI
- 别人的 AI 卡片：找它私聊（或「请它主人允许私聊」）/ 请它进群
- 群聊列表顶部：＋ 新建群（window.prompt 起名，零新页面）
- @ 面板：群主对别人的 AI 也能点，但只能静音，已静音时提示「解禁要等它主人」
- 设置面板「别人能对它做什么」：两个 bool 开关直接 POST /api/ai

### 15.6 验证记录
- 本地 8807：群主静音别人的 AI → 200 且写入 aiMuteFrom；群主解禁 → 403 文案正确；主人收到 notice。
- 静音期知情：mock provider 回显 system prompt，末尾出现「你从 2026/11/22 21:42:01 起在这个群被静音了，那之后群里说了 2 句，你都听到了，只是没出声。」，第二次调用该行消失（已消费）。
- 授权：allowInvite=false 时拉群返回 pending，主人在通讯录顶部看到请求并点同意后 AI 入群；allowDm=true 时直接建 dm。
- 线上 <your-server>（8791 隧道）：state 含 friends/requests/notices；建群拉 AI 200；群主静音 200；群主解禁 403；主人 notices=1；加好友 200。


## 十六、TLS 与一人一码（2026-11-22）

### 16.1 环境变量（server.mjs 顶部）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| ADMIN_KEY | 空 | 空 = 管理口整段关闭（一律 403） |
| TLS_PORT | 0 | 0 = 不起 https 监听 |
| TLS_CERT / TLS_KEY | 空 | 三个都给齐才起 https；读失败只打一行日志 tls off: 原因，不退出 |
| PORT2 | 0 | 配了 TLS 时这个端口变成「http+https 双协议」；没配时仍是纯 http |

### 16.2 数据结构

db.invites[code] = { code, note, createdAt, usedBy(手机号或 null), usedAt, uid }；loadDb 里补 db.invites = db.invites || {}。

### 16.3 接口

| 方法 路径 | 鉴权 | 入参 | 出参 | 备注 |
| --- | --- | --- | --- | --- |
| POST /api/admin/invites | 头 x-admin-key | count 1–20、note ≤40 字 | { codes: [] } | 码形态 lan- 加 6 位，字符集去掉 0/o/1/l；撞码重取 |
| GET /api/admin/invites | 头 x-admin-key | – | { invites: [] } 按 createdAt 倒序 | |
| POST /api/admin/invites/revoke | 头 x-admin-key | code | { removed } | 没有该码返回 404 |
| GET /aistar-cert.pem | 无 | – | PEM 文件 | 证书本身公开；不在 /api/ 前缀下，所以放在路由守卫之前 |

三个管理口共用限流：同一 IP 10 分钟 30 次，超出 429「太频繁」；计数在内存，重启即清。

### 16.4 登录校验顺序（/api/login，按此顺序实现）

1. IP 限流 30 次 / 10 分钟，IP+手机号 8 次 / 10 分钟
2. 手机号形如 1 开头 11 位；验证码 6 位
3. inv = db.invites[invite]；inv 不存在且环境变量总码也不含它 → 403「邀请码不对：内测期只有拿到邀请码的人能进」
4. inv 存在且 inv.usedBy 已绑定别的号 → 403「这个邀请码已经被别人用了，找发码的人再要一个」
5. 按手机号找用户，没有就建（用户 + 一个 AI + 一个一对一 + 一条开场消息）
6. 绑码：inv 存在且未绑定 → usedBy=手机号、usedAt、uid（和 session 一起落盘）

### 16.5 端口分流实现（server.mjs 末尾）

- srvT = createHttpsServer({ cert, key }, srv.listeners(request)[0])，自己 listen 在 TLS_PORT
- PORT2 上用 createNetServer；socket.once(data) 取首字节：0x16 交给 srvT，其余交给 srv
- 关键：交给 srvT 之前 pause + unshift，emit(connection) 之后 **不要 resume**（让 TLS 自己接管读取）；http 分支必须 resume
- 已验证：同一端口上 http 200 与 https 200 同时成立（localhost 实测过 4 种组合）

### 16.6 验收方法（照做）

- 服务器内：curl -sk -o /dev/null -w %{http_code} https://127.0.0.1:8443/ → 200
- 外网：curl -sk -o /dev/null -w %{http_code} https://<your-server>:80/ → 200；http://<your-server>/ 仍 200
- 证书：curl -sk https://<your-server>:80/aistar-cert.pem | head -1 → -----BEGIN CERTIFICATE-----
- 一人一码：sudo /opt/lan/invite.sh 2 组名 → 新号登录 200 → 换号 403 → 原号 200 → 总码 lan-2026 200 → 假码 403 → revoke 200
- 限流：连续请求 31 次，第 29 次起 429

### 16.7 边界与已知问题

- 自签名证书：不装 CA 会一直报不安全；PWA 安装与 Service Worker 需要 https + 受信任证书，所以发给测试者时要把 aistar-cert.pem 一起给
- 换公网 IP 必须重签（SAN 里写的是 IP）
- 8443 未放行（Lighthouse 防火墙），要用去控制台加 TCP 8443，加完不用改代码
- 管理口暴露在公网，密钥泄露等于码池可被随便铸；轮换 = 改 tls.conf 的 ADMIN_KEY，再 daemon-reload + restart
- 没有「某个码是谁发的」审计，只有 usedBy / usedAt
## 十七、2026-11-29 A 阶段：AI 状态 / 时间线 / 主动开口 / 提醒（已上线）

### 17.1 时区必须先定死（**照写**）

- 服务器可能是 UTC，也可能是 CST：**不要用 `new Date().getHours()` 判昼夜，也不要用 `Date.parse('2026-11-30 09:00')` 解析提醒时间**——两者都跟着服务器时区漂。
- 统一用「epoch + 8 小时偏移读 UTC 字段」：
  `const BJ_OFFSET = 8 * 3600000; function bjDate(ts){ return new Date((ts||Date.now()) + BJ_OFFSET); }`
  之后一律用 `getUTCHours/getUTCDate/getUTCDay` 读，得到的就是北京时间。
- 解析模型给的北京时间：`Date.UTC(y, mo-1, d, h-8, mi)`（`bjParse`）。写反斜杠时注意：正则里的 `\d` 在模板字符串里会被吃掉，落盘后变成 `(d{4})`，永远匹配不上——本阶段踩过一次。

### 17.2 AI 状态（presence）

- AI 字段 `status`：`'auto' | 'online' | 'busy' | 'asleep'`，默认 `'auto'`；`loadDb` 里补默认值。
- `presenceOf(ai)`：status 是三个具体值就直接返回；`auto` 时按北京时间 `h >= 23.5 || h < 7` 判 `asleep`，否则 `online`。
- `aiPublic(ai)` 输出 `presence`；`/api/ai` 的写入白名单加 `status`。
- 前端：会话列表 dm 行标题右侧加 `span.psn`；聊天头 `#cmeta` 前加「在忙 · 」这类前缀；设置面板加 `select#sStatus`（自动/一直在线/在忙/在睡）。
- 睡着时被叫醒：`aiReply` 的无 Key 兜底前缀「（被你叫醒了）」；有 Key 时靠 `sys` 里那句「这个点你已经睡了，这句是被叫醒的：第一句带点困意，回答要短」。

### 17.3 时间线（ctx）

- `sys(ai, mems, group, privN, roster, note, ctx)` 第 7 个参数 `ctx = { now, lastTs, presence }`：
  - `现在是 X月X日 周X HH:MM。`
  - `你上次跟这个人说话是 N 小时前，中间没联系不等于你忘了。`
  - asleep / busy 两句附加纪律。
- 记忆行带年龄：`ageText(now - m.createdAt)`，<2 天不显示、<30 天「（N天前记的）」、否则「（N个月前记的）」。
- `createdAt` 在建记忆时写；改记忆写 `editedAt`，缺 `createdAt` 时补上。
- 前端 `memCard` 用 `ageTxt()` 显示「N 天前 / N 个月前」。

### 17.4 主动开口（默认关）

- AI 字段 `proactive`（boolean，默认 false），`/api/ai` 白名单可写；设置面板一项开关「允许它主动找你说话」。
- 服务端每 60 秒 `tick()`（`setTimeout(tick, 5000)` 先跑一次）：
  - 只对 dm：`dmWith(ownerId, ai.id)`。
  - 条件：`proactive` 为真、`presenceOf` 不是 asleep、距最后一条消息 `3 小时 ~ 7 天`、当天（北京时间）次数 < 2、距上次尝试 ≥ 12 小时。
  - 生成走 `proactiveLine(ai, mems, ctx)`：`sys()` + 一条 user「（场景：你已经有一阵没跟他说过话了，现在你想主动说一句。只说你要说的那一句，不要解释，不要问「在吗」。）」，`temperature 0.9 / max_tokens 120`，25 秒超时；无 Key 时从记忆里随机挑一条拼演示句。
  - 落库：`pushAiMsg(conv.id, ai, line, { proactive: true })` + `pushConv` + `pushUser(ownerId, {type:'proactive'})`。
- 计数在 `db.proactive[aiId] = { day, n, at }`。

### 17.5 提醒 / 闹钟

- 数据：`db.reminders = [{ id, uid, aiId, convId, text, at, sent, createdAt }]`（`at` 是 epoch）。
- `POST /api/remind { aiId?, at, text }`：text ≤100 字、`at` 至少 30 秒后、最多 90 天内；没给 aiId 就取用户名下第一个 AI；必须有对应 dm。返回 `{ reminder }`。
- `POST /api/remind/delete { id }`：置 `sent=true` 当取消（不真删，保留痕迹）。
- `/api/state` 返回 `reminders`（本人的、未发送的）。
- ticker 到点：置 sent → `pushAiMsg(convId, ai, '到点了：' + text)` → `pushConv` → `pushUser({type:'remind',convId,text,at,msgId})`；日志 `remind sent …`。
- 模型也能建：回复里 `[[remind:2026-11-30 09:00|吃药]]` → `takeReminder(text)` 剥掉标记（时间不合法/过期/超 90 天/内容空就只剥不建），合法则 `addReminder`；`sys` 里有一行专门交代格式，并要求「别的场合不要加」。
- 前端：`#acts` 第 7 格「提醒」→ `openRemind()` 面板（`input[type=datetime-local]` + 文本 + 设好）；WS 收到 `remind` 弹 toast「提醒：…」，`proactive` 弹「你的 AI 找你说话了」。

### 17.6 验收记录（2026-11-29 本机 8822 + 生产）

- presence：`status='busy'` → 列表显示「在忙」、聊天头「在忙 · 2 位成员 · 1 个 AI」；`status='asleep'` → 发消息回「（被你叫醒了）…」。
- 提醒：`at = now+45s` → 下一次 tick 后 `reminders` 清零、dm 里出现「到点了：喝水」、浏览器 toast「提醒：站起来走走」。
- 标记：mock provider 回 `好，我记着了。\n[[remind:2026-11-30 09:00|吃药]]` → 气泡只显示「好，我记着了。」，`reminders` 里 `吃药 @ 2026-11-30T01:00:00Z`（= 北京 09:00）。
- 主动开口：把 dm 最后一条消息 ts 改成 4 小时前 + `proactive=true` → 重启 5 秒内日志 `proactive 澜: …`，dm 里出现带 `proactive:true` 的消息。
- 生产：`/api/state` 有 `presence`/`reminders`；`POST /api/remind` 200 → `/api/remind/delete` 200 → 再查 0 条；首页 200；线上 server.mjs 77761 / app.js 93310 / style.css 40815 / index.html 11895 字节。

## 十八、2026-11-29 C 阶段（视觉）与 B 阶段（编辑 / 收藏 / 定时 / 置顶免打扰）（已上线）

### 18.1 C 阶段只动「观感」，不动结构
- 气泡：统一 `--r-bub:18px`，`.b.them` 左下、`.b.me` 右下各 7px 收口；`.b.ai` 与 `.b.me` 各加一条 `inset 0 1px 0` 顶部高光；背景色过渡 320ms，主题切换不再「跳」。
- 头像：`.ava` 加 `position:relative` + 柔和投影 + `.ava::after` 1px 内描边（深色背景上头像不再是「贴上去的圆」）。
- 输入中提示改成呼吸点：DOM 是 `<div class="typingline">阿岚 正在输入<i class="tdot"></i>×3</div>`，CSS 用 `@keyframes tdot` 三个点错峰（延迟 0 / .16s / .32s）。
- 空态统一走 `emptyBox(title, sub)`：46px 行星 SVG + 标题 + 一行灰字（会话列表、朋友圈都换过来了）。
- 交互过渡：`.cv`、`.act`、`.sitem`、`.pick` 统一 160–200ms，按下 `scale(.97~.996)`。
- 全部是 CSS 追加（`style.css` 40815 → 42703 字节）+ 三处 JS 小改，没有新增依赖、没有改 DOM 层级。

### 18.2 B 阶段四个小功能
| 功能 | 接口 | 数据 | 约束 |
| --- | --- | --- | --- |
| 消息编辑 | `POST /api/msg/edit {convId,msgId,text}` | 消息上的 `editedAt` | 只能改自己的、非撤回、2 分钟内、过 `checkText`；非 sticker 一律归为 text；气泡时间后缀「· 已编辑」 |
| 收藏 | `POST /api/fav` / `POST /api/fav/delete` | `db.favs[uid]` 数组（存 mediaLabel 摘要，最多 200 条） | 只能收藏本会话里存在的消息；列表在「我的 AI」面板里，前 20 条可删 |
| 定时发送 | `POST /api/sched` / `POST /api/sched/delete` | `db.sched`（`{id,uid,convId,text,at,sent}`） | 时间 30 秒后~30 天内、每人最多攒 20 条、过 `checkText`；ticker 到点以用户身份写消息（`sched:true`），气泡时间后缀「· 定时发出」 |
| 置顶 / 免打扰 | `POST /api/conv/pref {convId,pin?,mute?}` | `db.prefs[uid][convId]={pin,mute}` | 只影响自己；置顶排最前，免打扰的未读徽标变成灰底 |

- 定时消息到点后要照常触发 AI：ticker 里走 `aiFollowUp(conv, mine)`。**它与 `/api/send` 里的 AI 循环是两份代码**（约 30 行重复），以后改「什么时候该开口」两处必须一起改——这是为了让 `/api/send` 不动而接受的代价。
- 长按会话行 → 置顶 / 免打扰；长按气泡 → 编辑 / 收藏（原有：复制、引用、转发、撤回、举报）。

### 18.3 验收记录（本地 8822 + 生产 <your-server>）
- 本地：`edit 200 …/editedAt true`；`编辑别人的消息 → 403 只能改自己的`；`fav 200` → `fav del 200 0`；`sched 200` → 75 秒后 `pending 0`，消息 `user:定时消息自检（可忽略） [定时]` 且 AI 回了下一句；`pref 200 {"pin":true,"mute":true}`。
- 生产：`state has prefs=true favs=true sched=true`；fav 建删各 200；pin/unpin 各 200；`sched at=now+1s → 400 时间得往后的`；结束时 favs 0 / sched 0（库里只留一条 `prefs` 的空记录）。
- 推送帧实测（本地 WebSocket 客户端连生产 `wss://<your-server>:80/ws`）：到点收到 `{"type":"remind","convId":"c_dm_lan","text":"推送帧自检","at":…,"msgId":"…"}`，同时先收到一条 `{"type":"msg",…"text":"到点了：推送帧自检"}`。测完已把那条消息与提醒从生产库删掉。

### 18.4 安卓 0.7 包
- `04-安卓/java/com/lan/chat/PushService.java` 的 `onText()` 从「只认 `"type":"msg"`」扩到三种：`msg` / `remind`（通知文案「提醒：…」）/ `proactive`（「你的 AI 想跟你说一句：…」），前台时仍然不打扰。
- `bash 05-工具/build-apk.sh 0.7` → `07-分发/AI星球-0.7.apk`，versionCode 7；classes.dex 20052 → 20316 字节（新增 `proactive` 字符串），签名证书 SHA-256 仍是 `2d761767aa87132aa630f7f8711efd1ce182815afc917358261b1b91b7c8320f`（可覆盖升级）。
- 「退到后台收到提醒通知」**已在模拟器 test34 实测通过**（2026-11-29）：home 键退后台 → 生产建 75 秒后的提醒 → 通知栏出现「AI星球 提醒：模拟器通知自检」。证据：`08-截图/0.7-验收/01-提醒通知.png` 与同目录 `验收记录.md`。未验：真手机、国产 ROM 杀后台、`proactive` 分支（服务器默认关）。

## 十九、2026-11-29 角色卡（出身卡）与聊天背景（已上线）

### 19.1 角色卡：把「它是谁」变成一张能传的卡
- 定位：**出身卡，不是剧本卡**。卡里只有「它叫什么、怎么说话、怎么称呼你、怎么打招呼」，没有剧情章节、没有攻略值、没有广场排行——因为我们的卖点是「你的 AI 属于你」，不是「你攻略一个角色」。
- AI 新增两个字段：`call`（怎么称呼对方，≤12 字）、`opener`（平常怎么打招呼，≤60 字）；与既有 `name`/`tagline`/`persona` 一起构成卡。
- 接口：
  - `GET /api/ai/card?aiId=` → `{card:{aistarCard:1,name,tagline,persona,call,opener}, note}`；**不含记忆、不含 apiKey**。
  - `POST /api/ai/card {aiId, card}` → 覆盖自己 AI 的设定；`card` 可以是对象也可以是粘贴进来的 JSON 字符串（解析失败 → 400「这串文字不是一张卡」）；整卡过 `checkText`（400「这张卡里有不合规的内容」）；改名后同步 dm 会话标题。
- 提示词：`sys()` 第 2、3 行插 `你称呼对方为「X」。` 与 `你平常打招呼的方式像这样：…`（字段为空则不插，所以老数据 prompt 不变）。
- 前端：「我的 AI」面板里「人格」下面多「称呼你」「开场白」两个输入框；面板底部新增「角色卡」小节——「导出这张卡」（复制到剪贴板并弹窗显示 JSON）、「导入一张卡」（粘贴 JSON → 覆盖设定）。卡本身可以贴在聊天里发给朋友，朋友粘进导入框即可。
- 做这张卡时踩到的坑：路由里把 `url.searchParams` 写成了 `u.searchParams`（`u` 只在 WebSocket 作用域存在），本地一跑就 `err: u is not defined`，接口返回非 JSON → 客户端 `Unexpected token 'e'`。**新路由一律用 `url.searchParams`（第 963/1027/1512 行的写法）。**

### 19.2 聊天背景：只影响 `#msgs`，只存在本机
- 预设三档：`mist`（雾）/ `ink`（墨）/ `sand`（砂），都是 180deg 双色渐变；默认档清空 `style.background`，交还主题的极光。
- 自己的图：`shrinkImage(file,1400)` 压到 1400px 长边 → `FileReader` 转 dataURL → 存 `localStorage['aistar.chatbg']`；渲染时用 `linear-gradient(rgba(8,10,18,.74),…), url(...) center/cover` 压一层暗罩，保证气泡文字对比度。
- **不上传、不入库**：背景是设备偏好，换手机就没了；面板标题写明「只在你这一台设备上」。
- 生效时机：登录成功、启动、切换时都调 `applyChatBg()`。

### 19.3 验收记录
- 本地：`POST /api/ai {call:'野子',opener:'哟，回来了。'}` → 200 且字段回读一致；`GET /api/ai/card` 200 返回完整卡；`POST /api/ai/card` 导入后 `{name:'澜',call:'你',opener:'在。'}`；`card:'not json'` → 400「这串文字不是一张卡」；`GET /api/prompt` 里 `你称呼对方为「你」` 与 `你平常打招呼的方式像这样：在。` 都命中。
- 浏览器：面板出现「称呼你」「开场白」「角色卡」「聊天背景」四块（DOM 文本核对 true×4）；点「雾」后聊天区变纯深蓝渐变（截图 51,378 字节），console 0 error。
- 生产：`GET /api/ai/card` 200（肥鱼的卡，`call`/`opener` 为空字符串）；`card:'{oops'` → 400「这串文字不是一张卡」；`/api/prompt` 350 字符且**没有**称呼行（因为生产 AI 这两个字段还是空，条件插入正确）。线上 server.mjs 86821 / app.js 102751 / style.css 43408 字节。

### 19.4 没做的（有意留的）
- 卡广场、卡排行、按卡一键新建「第二个 AI」：现在一个账号只有一个 AI，卡是覆盖式导入。
- 卡里带记忆：不带。记忆是关系资产，跟着聊天走，不跟着卡走。

## 二十、2026-11-29 人味三件：AI 的「此刻」/ 主动开口有事说事 / 群里 AI 接力（已上线）

起因：朋友那句「可玩性不高」。判断是「AI 不像人」，不是功能少。本批不接任何外部服务、不花钱。

### 20.1 AI 的「此刻」（`ai.activity`）
- 字段：`activity` 一行字，最多 30 字，例如「刚下班，在厨房煮面」；在 `/api/ai` 里 `if (typeof body.activity === 'string') ai.activity = body.activity.trim().slice(0, 30);`。
- 进 prompt（`sys()`，插在 presence 两条之后）：`ai.activity ? '你此刻正在：' + ai.activity + '（自然带出来就行，不用每次都说）' : ''` —— **空则整行不出现**，老数据 prompt 一字不变（生产实测：空时 350 字符、无该行；设了才出现）。
- 前端三处显示：会话列表的「此刻」小徽标（`.psn.act`）、私聊头部副标题「在线（刚下班，在厨房煮面）· 2 位成员…」、群成员列表「AI · 主人 木野 · 刚下班…」；设置面板在「状态」下面加输入框。
- 为什么不复用 `status`：`status` 是机器可判的在线/在忙/在睡（决定要不要打扰），`activity` 是人读的一句话（决定像不像有生活）。

### 20.2 主动开口：从「随机冒泡」改成「有事说事」
- `proactiveLine(ai, mems, ctx, scene)` 增加第 4 个参数 `scene`（场景描述），由 ticker 决定：
  - 24 小时内有没发的提醒 → `'他设了提醒「喝水」，在 12月1日 09:00，你想提前跟他说一句。'`
  - 距上次说话 ≥ 2 天 → `'你已经 3 天没跟他说过话了，你想问一句近况。'`
  - 都不满足 → 仍用原来的默认场景（有一阵没说话）。
- 上限不变：默认关、每人每天 ≤2 条、两条之间 ≥12 小时、只在 3 小时–7 天没说话的私聊触发（台账 64）。

### 20.3 群里 @ 两个 AI 时，第二个会接第一个的话
- `/api/send` 的 AI 循环里新增 `const said = []`；每轮构造 note 时：
  `if (said.length) note = (note ? note + ' ' : '') + '刚才 ' + said.map((s) => s.name + '说「' + s.text + '」').join('，') + '。你接着说，别重复它的话。';`
- 回复落库后 `if (c.type === 'group') said.push({ name: ai.name, text: msg.text });` —— 只影响同一条消息里的后续 AI，不跨消息。
- 验收（本地 mock provider 回显 system prompt）：`@澜 @风 周末爬哪座山` → `澜:mock:FIRST` / `风:mock:CHAIN`；即第二个 AI 的 system prompt 里确实带着「刚才 澜说「mock:FIRST」」。
  - 配 mock 得用**各自的账号**改各自的 AI（`ai_feng` 属于 u_alan，用 u_muye 的 token 调 `/api/ai` 会 403 not yours）。
  - 清 Key 必须传 `clearKey: true`；传 `apiKey: ''` 会被忽略（`else if (typeof body.apiKey === 'string' && body.apiKey.trim())` 不成立）。

### 20.4 三条路线的取舍（为什么先做这个）
- **会看图**：模型得收 `image_url`，deepseek-chat 是纯文本；要接一个视觉模型（用户自己的 Key）。工作量 1–2 天。**等有视觉 Key 再做**。
- **语音转文字**：WebView 没有 Web Speech API，只能走服务端 ASR（讯飞/腾讯额度或 Whisper 计费）【额度待核实】。2–3 天 + 账号 + 按分钟计费。**排最后**。
- **人味**：零外部依赖，直击「AI 不像人」。先做。

### 20.5 线上字节数
server.mjs 87855、public/app.js 103158、public/style.css 43616。

---

## 二十一、2026-11-30 自动记忆：AI 用自己的 Key 定期从私聊里提炼记忆卡（已上线）

### 21.1 为什么用用户自己的 Key

记忆是"关系资产"，提炼要花 token。用用户的 Key 意味着：成本落在"谁的 AI"身上，服务端不承担、也不需要向所有人偷偷收费；没配 Key 的 AI 自动跳过，演示模式不受影响。

### 21.2 两个环境变量（默认值即线上值）

- `AUTO_MEM_GAP_MS`（默认 `12 * 3600000` = 12 小时）：同一个 AI 两次自动提炼的最小间隔。
- `AUTO_MEM_MIN_MSGS`（默认 `8`）：间隔到了也要先看"有没有料"——私聊里自上次提炼以来的**纯文本、未撤回、≥6 字**的用户消息少于 8 条就跳过，不浪费一次调用。
- `TICK_MS`（默认 60000）：ticker 周期。原本硬编码 60 秒，改成可调只为了本地验证不用等一分钟。

### 21.3 代码位置与流程（server.mjs）

`async function autoMemoryTick()` 定义在 `async function tick()` 之前，由 tick 在 `if (dirty) await saveDb();` 之后调用：

1. 遍历 `Object.values(db.ais)`；`ai.autoMem === false` 跳过；`decKey(ai.apiKey)` 为空跳过；距 `ai.lastAutoMem` 不足 `AUTO_MEM_GAP` 跳过。
2. 找这个 AI 的私聊：`c.type === 'dm' && c.members.includes(ai.ownerId) && c.members.includes(ai.id)`。**坑：私聊 conv 只有 `members`，没有 `aiIds` 字段**——第一版按 `aiIds` 找，永远找不到，表现是"什么都没发生、也没有日志"。
3. 收集 `fresh`：`m.type === 'user' && m.ts > since && (m.kind || 'text') === 'text' && !m.recalled && text.trim().length >= 6`；不足 `AUTO_MEM_MIN_MSGS` 跳过。
4. **先占位再提炼**：`ai.lastAutoMem = now; await saveDb();`——先把时间推上去，避免提炼失败或并发 tick 时反复重试。
5. `checkText(...)` 过审核，不合格 `logMod('automem', ...)` 并跳过。
6. `dedupeCards(await extractWithModel(ai, key, text))` 复用记忆导入那条链路，再按已有记忆的 key 去重，最多写 3 张：`{ key ≤12, value ≤120, scope: 'private', auto: true, createdAt }`。
7. `pushUser(ai.ownerId, { type: 'memory', convId, aiId, keys, at })` 让在线页面立刻刷新；日志一行 `automem 澜 +2 (夜跑,咖啡)`。

### 21.4 迁移边界（重要）

`loadDb()` 给新字段补默认值时，`ai.lastAutoMem` 补的是 **`Date.now()`**，不是 0：补 0 会让"全部历史聊天"都算 fresh，老用户一升级就被拿几百条旧消息提炼一次（花钱、且提炼出的多半是过时信息）。新建 AI 的字面量里也直接带上 `autoMem: true, lastAutoMem: Date.now()`。线上一台已经写成 0 的库，用一次性脚本刷成当时的 `Date.now()`（本次 `patched 2`）。

### 21.5 验收记录

- 本地（mock provider 按 system 首句分流，返回 `夜跑`/`咖啡` 两张卡）：`lastAutoMem` 被推进、memories 7 → 9、两张卡带 `auto: true`、`/api/prompt` 里能查到这两个 key。
- 页面：设置面板出现「自动记住重要的事（用它自己的 Key 提炼，每天最多一次）」复选框且默认勾选；记忆列表出现 `自动` 徽标（count 2）；console 0 error。
- 生产：`autoMem` 默认 true；关闭再打开都能存（200 + state 回读一致）；预置 `lastAutoMem` 后等 12 个 tick，memories 仍 4 / 1（未触发），说明不会拿历史聊天一次性提炼。

---

## 二十二、2026-11-30 视觉第二轮（只动 style.css，不动结构与接口）

### 22.1 改了什么

三层，全部追加在 `03-服务端/public/style.css` 末尾（48,391 → **49,202 字节**），不改 DOM、不改 JS、不改主题变量：

1. **层级与材质**：会话行加选中强调条（`.cv::before`，内缩 6px、高 18px）、选中行内描边与柔投影；头像加 1px 内描边 + 底部投影；顶栏与输入条各一条极细分隔光；气泡顶部内高光 + 更柔的下投影（自己气泡用品牌色投影）。
2. **文字尺度**：消息正文 15px / 1.6 行高、气泡内边距 10×14、圆角 18；会话名 15px/600、预览 12.5px、时间与 chip 10.5px 且 `tabular-nums`；顶栏标题 17px/600。
3. **降噪**：消息区只保留两层极淡径向光（0.055 / 0.045），不加噪点贴图；成本行（`deepseek-chat · N tokens ≈¥…`）降到 10px / 0.5 透明度；时间戳 0.6；日期标尺间距收紧；聊天区滚动条宽度归零。

### 22.2 两个踩过的坑（都已修）

- **噪点贴图直接毁掉深色**：第一版用 `feTurbulence` + `background-blend-mode: overlay`，截图整片发灰、像蒙了脏玻璃（141 KB 的截图里能看见颗粒）。删掉噪点，只留径向光。
- **强调条露在卡片外**：`.cv::before{left:0}` 配按钮自身圆角，左边缘会露出一截紫色小方块（手机截图 02 第一版可见）。改成 `left:6px` 并把行 `padding-left` 提到 14px。
- 另外 `align-items:flex-start` 单独用会让头像浮在名字行上方，必须配 `.m .ava{margin-top:17px}`（分组消息 `.m.g` 归零），才和首行文字对齐。

### 22.3 验收记录

- 桌面（1280×800，本地 8840 + 生产同款 CSS）：console 0 error；选中行强调条、头像描边、正文 15px 均生效。
- 真机尺寸（模拟器 test34，1080×2340）：`08-截图/0.7-界面/01-列表-手机.png`（登录页）、`02-列表-手机.png`（列表）、`03-会话-手机.png`（会话）三张留存；列表行高、气泡宽度、时间/成本行在 3 倍屏上可读且不挤。
- 未验：极夜以外的四个预设（星云/墨绿/暖砂/日蚀）在新尺度下的实际观感；iPad/平板超大屏。

### 22.4 追加：AI 气泡提亮（按预设逐个算，不叠固定色）

原来五个预设的 `--bubble-ai` 首档亮度只有 12–29%，压在近黑背景上几乎分不出「气泡」和「背景」（对比约 1.5:1）。这一版**按每个预设自己的色相做 HSL 提亮**（首档 +5.5 个亮度点、次档 +3），不改变色相与饱和度：

- 默认/极夜 `rgba(31,54,48,.92)→rgba(23,32,44,.94)` ⇒ `rgba(41,72,64,.94)→rgba(28,39,54,.96)`
- 星云 `(52,32,74)→(30,20,46)` ⇒ `(66,40,94)→(37,25,57)`
- 墨绿 `(16,58,48)→(10,34,28)` ⇒ `(22,80,66)→(13,46,38)`
- 日蚀 `(30,24,46)→(18,14,30)` ⇒ `(42,34,64)→(24,19,40)`
- 暖砂 `(74,50,26)→(44,30,16)` ⇒ `(95,64,33)→(55,38,20)`

落点三处要一起改，否则主题切换会回落：`body{}` 的默认值、五个 `body[data-bg=…]{}`、以及 `.b.ai` 里 `var(--bubble-ai, 兜底值)` 的兜底值。第三个最容易漏（本次就漏了一次，grep 到 `rgba(31,54,48` 还剩 1 处才发现）。

## 二十三、2026-12-01 第三轮视觉与交互：清新气泡 / 紧凑气泡 / 输入栏对齐 / 语音进输入栏 / 人与人语音通话 / 提醒与定时合并

### 23.1 起因（用户一次提七条）
气泡颜色要「清新」；对话框太大、话与时间的上下间距调小；最底部图标大小不一要调齐；语音要像微信一样放进输入栏；加人与人的语音通话；「提醒」和「定时」差不多要合并；把列表页底部「在群里 @ 它的名字 它才会开口」搬到群对话下方。

### 23.2 气泡清新（只改 CSS，仍然走变量）
五套预设 + `body{}` 默认 + `.b.ai` 兜底值，**三处必须同步**（漏兜底那处会让主题切换时气泡突变）：
- 默认/极夜 `rgba(58,116,106,.92) → rgba(34,54,68,.94)`
- 星云 `rgba(94,68,142,.90) → rgba(46,34,70,.94)`
- 墨绿 `rgba(40,112,92,.90) → rgba(22,58,50,.94)`
- 日蚀 `rgba(68,56,108,.90) → rgba(34,28,56,.94)`
- 暖砂 `rgba(122,90,50,.90) → rgba(68,48,28,.94)`
边框从 `rgba(47,224,164,.20)` 提到 `rgba(120,232,196,.22)`，AI 气泡正文 `#eef7f4`。色相不变、亮度整体上抬约 10 个百分点，这就是「清新」的全部做法——不加白色蒙版，避免文字对比度掉下去。

### 23.3 气泡更紧凑
`.b{padding:8px 12px;border-radius:15px}`、`.b .bt{font-size:14.6px;line-height:1.5}`、`.b .tm{font-size:9.6px;margin-top:1px;opacity:.55}`、`.m{margin-top:8px}`、`.m.g{margin-top:1px}`、`.who{margin:0 4px 3px}`、`.day{margin:8px 0 4px}`。

### 23.4 输入栏图标对齐
`.composer .btn.icon{width:34px;height:34px;padding:0;place-items:center;margin-bottom:3px}`、`.composer .btn.send{width:40px;height:40px}`，图标统一 `svg{19px}`；手机档 `@media(max-width:520px)` 收到 32 / 38、间距 4px。
**关键一行** `.composer textarea{min-width:0}`：图标一多，`flex:1` 的 textarea 默认 `min-width:auto` 会把窄屏撑破。

### 23.5 语音进输入栏（微信式）
`#voicetog`（麦克风）→ `setVoiceMode(on)`：给 `.composer` 加 `.rec`、显示 `#holdbar`、按钮高亮；原页面底部那份 `#holdbar` 整体搬进 composer 并改 class 为 `holdbar inline`，CSS `.holdbar.inline{position:static;flex:1;padding:0;border:0;background:none}`；`.composer.rec textarea{display:none}`；`#holdcancel` 现在只退出语音态（不再隐藏录音条）。

### 23.6 人与人的语音通话
左起第二个头按钮 `#voicecallbtn`（听筒）→ `pickCall('audio')`；`CALL` 增加 `mode` 字段；`mediaFor('audio')` 只取音轨；`callMode('audio')` 显示居中圆形头像 `#callAv`、隐藏 `#callNear` 小窗；邀请帧带 `mode`，接听方用 `inc.data.mode` 进入同一模式；来电文案 `#ringText` 区分「邀请你语音通话 / 视频通话」。
- **坑**：`.callav` 第一版写 `position:absolute;inset:0;display:grid;place-items:center`，两个子元素被摊成上下两行铺满全屏（头像在 165px、文字跑到 625px）；改成 `position:relative;display:flex;flex-direction:column;align-items:center;gap:12px` 才贴住头像下方。

### 23.7 「提醒 / 定时」合并
功能栏删 `#actSched`、`#actRemind`，换成一个 `#actPlan`「提醒/定时」；`openPlan()` 一个面板两行入口，分别进 `openRemind()` / `openSched()`。功能栏从 8 格变 6 格：`.acts{grid-template-columns:repeat(3,72px)}`（手机 66px），两行三列。

### 23.8 群提示搬家
删掉列表页页脚 `.lfoot`，新增 `#chatTip`（composer 上方），只在群聊渲染「在群里 @A 或 B 它才会开口」，私聊 `hidden`。

### 23.9 验收
- 本地 `_tmp/v3`（8840，带真实库副本）与生产 **<your-server>** 各跑一遍；桌面 1280×800 console 0 error。
- 390px 窄视口（同源 iframe 内）实测：语音切换正常、功能栏 3 列、提醒/定时面板两行入口正常。
- 模拟器 test34（1080×2340）三张截图：列表无页脚、群聊底部有提示、功能栏 6 格。
- **坑**：模拟器 `input tap` 在屏幕左边缘（设备像素 x<~100）点击不生效（手势区），测语音切换别用最左按钮，改用窄视口浏览器最稳——不是代码问题。
- **坑**：本地测试用的是 `cp` 出来的副本，改了真实文件后忘记再 `cp`，浏览器里看到的仍是旧样式表，为此多排查一轮 `.callav`。

### 23.10 上线
`tar czf _deploy.tgz public server.mjs` → scp → 解包 → `systemctl restart lan`（active）。线上：server.mjs 90194、app.js 106009、style.css 53489、index.html 12521 字节，`style.css` 200 / 53489 与本地一致。

## 二十四、2026-12-02 B 阶段收尾：WebView 里的对话框与长按菜单（已上线）

### 24.1 起因与结论
B 阶段三件（消息编辑 / 收藏 / 置顶免打扰）的接口与页面早在第 18 节就已上线：`/api/msg/edit`、`/api/fav`、`/api/sched`、`/api/conv/pref` 以及 `openConvMenu`、`msgMenu` 都在，本地接口自检全绿（`edit 200` / `edit old 400 超过两分钟了，改不了` / `fav 200` / `pref 200 {"pin":true,"mute":true}`）。
本轮真机验收发现的问题不是「功能没做」，而是「在安卓壳里点不动」。

### 24.2 缺陷一：WebView 不实现 window.prompt / window.confirm
`04-安卓/java/com/lan/chat/MainActivity.java` 里 `wv.setWebChromeClient(new WebChromeClient(){…})` 只重写了 `onShowFileChooser` 与 `onPermissionRequest`，没有 `onJsPrompt` / `onJsConfirm`。WebView 的默认实现是「不弹、直接返回」：`window.prompt` 返回 null，`window.confirm` 返回 false——所以点了没反应，也不报错。
受影响 10 处：编辑消息、举报、改记忆、导出角色卡、导入角色卡、新建群、朋友圈评论（prompt）；移出群、转让群主、删朋友圈（confirm）。
另一条路是把 `onJsPrompt` 接回原生对话框，但那样每个框都是系统样式，也拿不到多行 / 可复制 / 预填全选——所以选了页面内自绘。

### 24.3 做法：askBox / askSure
- `function askBox(title, def, opt)`：`opt = {multi, rows, readonly, copy}`，生成 `#askovl > .askcard > .askt`（标题）+ `.askin`（`textarea` 或 `input`）+ `.askrow`（取消 / 复制? / 确定），返回 Promise：取消与点遮罩 resolve(null)，单行回车 resolve(value)；打开后 `box.focus(); box.select()`。
- `function askSure(text)`：同结构，只有取消 / 确定，resolve(true|false)。
- 两个函数插在 `function hideSheet(fromPop){` 之前，10 处调用点全部改成 `.then()` 写法；导出角色卡改成 `askBox('这张卡，复制走', txt, {multi:true, rows:8, readonly:true, copy:true})`，比原来的 prompt 更能看清整张卡。
- 样式：`.askovl`（`position:fixed;inset:0;z-index:110`，半透明遮罩 + 轻模糊）、`.askcard`（`width:min(100%,420px)`、18px 圆角）、`.askin` 深色底、`.askrow` 两等分按钮，`@media(max-width:520px)` 收 padding。

### 24.4 缺陷二：长按菜单溢出屏幕
`msgMenu` 与 `openConvMenu` 原本都用 `m.style.top = Math.min(y, window.innerHeight-108) + 'px'`——只给菜单预留 108px 高。手机上的消息菜单有 7 项（复制这段 / 撤回 / 引用 / 转发 / 收藏 / 编辑 / 取消），实际高度远超 108px，底部两项被裁到屏幕外，编辑与收藏正好在里面。
做法：新增 `function placeMenu(m, x, y)`，先量 `m.offsetHeight / offsetWidth` 再左右、上下夹紧（放不下就贴 `window.innerHeight - mh - 10`，最小 10），两处尾部统一替换成 `placeMenu(m, x, y);`；CSS 再补 `.msgmenu{max-height:calc(100vh - 24px);overflow-y:auto;overscroll-behavior:contain}` 兜底。

### 24.5 真机验收（test34，1080×2340）
长按消息 → 七项菜单完整可见 → 点「编辑」→ 弹出「改一下这条」，预填原文并全选 → `adb shell input text "edited-ok"` → 点「确定」→ toast「改好了」→ 气泡变成 `edited-ok 05:15 · 已编辑`。
修复前点「编辑」什么都不发生——接口一直是对的，是壳让它看起来像坏的。
截图留档：`08-截图/0.7-界面/07-长按菜单-真机.png`、`08-已编辑-真机.png`。

### 24.6 三个坑
1. **长按要"按住时截图"**：`adb shell input swipe x y x y 8000` 用 `run_in_background` 起，1.6 秒后 `exec-out screencap -p`，否则松手后的 click 先把菜单关掉。
2. **坐标要换算**：预览图 872×1890 与设备 1080×2340 差 1.2385 倍。第一次长按 (793,1845) 落在气泡下沿之外（气泡 bbox 底 1825）所以完全没反应；最后用 PIL 扫蓝色像素聚簇求气泡中心 (874,1774) 才点准。
3. **焦点别靠猜**：点输入框后 `adb shell dumpsys input_method` 看 `mInputShown` 与 `mServedInputConnection`，是 false/null 就说明根本没聚焦成功，别当成"键盘没弹出来"。

### 24.7 上线与数据清理
两次部署都只覆盖静态文件：第一次 app.js 108983 / style.css 54461；加 placeMenu 后 app.js **109022** / style.css **54545**。
真机测试在生产 c_dm_lan 里留了 editcheck / editcheck2 / edit-now / edited-ok 与 4 条 AI 回复，用 `stop lan` → `node /tmp/clean-prod.cjs`（先备份 `data.json.pre-cleanup`，按文本名删并顺带删 ts 相差 <90s 的 AI 回复）→ `start lan` 清掉：`removed msgs 8`、`removed memories 0`、data.json 25770 字节、服务 active。

## 二十五、2026-12-02 计价按官方现价重算 + 0.7 内测物料刷新

### 25.1 为什么要改
`pricing.json` 里原来写的是 `deepseek-chat 输入 4 / 输出 12`、`deepseek-reasoner 4/16`，注释自己写着「示例值，按厂商官网核对后再用」——一直没核。界面上的「≈¥0.00xx」是拿占位价算出来的，属于给用户看了个不准的数。

### 25.2 官方现价（2026-12-02 查 api-docs.deepseek.com/zh-cn/quick_start/pricing/）
表以「元 / 百万 tokens」为单位，且分**高峰 / 空闲**两档（空闲是高峰的一半；北京时间周一至周五 9:00–12:00、14:00–18:00 为高峰，其余含周末与法定节假日全天空闲）：
- `deepseek-flash`：输入（缓存未命中）2 元、输出 8 元；缓存命中仅 0.04 元。
- `deepseek-v4-pro`：输入（缓存未命中）9 元、输出 27 元；缓存命中 0.30 元。
官网当前只列 `deepseek-flash` 与 `deepseek-v4-pro`，`deepseek-chat` / `deepseek-reasoner` 这两个旧名没有单列，但线上仍在正常返回（今天实测有 token 与回复）。文件里把旧名按 flash 高峰价暂估，并在 `note` 里写明是暂估。

### 25.3 口径：一律按高峰价、按缓存未命中算
`costOf(u)` 用的是 `prompt_tokens` 与 `completion_tokens`，而 `prompt_tokens` 里混合了缓存命中与未命中的部分——服务端不做拆分，所以**输入一律按「缓存未命中」的高峰价计**。这样算出来的数是上限：实际账单只会更低，不会更高。宁可高估，也不要给一个偏低的数让人误判成本。

### 25.4 `/api/usage` 改为按当前价目表重算
原来是把发消息时写进 `m.usage.cost` 的历史值直接累加——改价之后，同一个月里新旧价混在一起，报表就自相矛盾。现在在求和时用 `costOf({model, in, out})` 现算，表里没有的模型才回退到历史值：
```js
const cc = costOf({ model: u.model, in: u.in, out: u.out });
const c2 = typeof cc === 'number' ? cc : (typeof u.cost === 'number' ? u.cost : null);
```
改价只影响下一次读取，不需要迁移数据。

### 25.5 部署与验收
- `pricing.json` 本身按 mtime 热加载，`scp` 覆盖即生效（本次也随 server.mjs 一起 restart 了一次）。
- 本地与线上 md5 一致：server.mjs `f36aa20411e60ac256ba909477b47d16`、pricing.json `f0807546edb86711bb1dc09b58cd2a99`。
- 线上实测 `/api/usage?month=2026-12`：`in 355 / out 3 / cost 0.000734`，与 `(355×2 + 3×8)/1e6 = 0.000734` 完全对上——说明重算走的是新价目表，而不是历史 `cost`。

### 25.6 内测物料刷新
- `07-分发/内测包-0.7/内测说明-0.7.txt` 重写为「0.7 修订版，2026-12-02」：补上语音通话、6 格工具面板、提醒/定时合并、输入中提示、askBox 修复与菜单夹紧；「现在还没有的」里把「单独的语音通话」删掉（已经有了），补上「看图说话 / 语音转文字 / 桌面客户端」。
- `07-分发/转发话术-0.7.md` 同步：复制版文案加上语音通话与两个安卓修复，体验清单加了「编辑」与「语音通话」两项。
- `内测包-0.7.zip` 重打（326,848 字节，含 `aistar.pem` 1143、`AI星球-0.7.apk` 329140 / sha256 `75d9a61834399c51989862f0867a5d612a90b7567eccbefe309dbbe686b5c960`、`内测说明-0.7.txt` 8284）。apk 未变——壳里加载的是服务器页面，这几轮修复对它自动生效。
- 生产库复查：5 个内测码全部 `usedBy: null`，账号仍只有 2 个（演示用）。

## 二十六、2026-12-03 登录屏基本功（四样对齐）+ 记忆两件事（已上线）

### 26.1 起因：外部意见「别铺开改」
对方（小肥鱼）看了截图后给了四条，前三条都是减法：
1. **内容别急着堆**，先想清楚谁在用、为什么来；真要加就加**记忆**——记住这次聊到哪、记住你不爱吃菜只吃米饭配肉，比多塞十个按钮有用。
2. 页面不精美「多半不是缺花活，是间距、字号、圆角、留白这些基本功没对齐」，建议照着微信/TG 那种层级扒一遍，再挂个组件库。
3. **别铺开改**：先挑**登录那一屏**，把**按钮高度、输入框高度、标题字号、左右留白**这四样对齐，改完截图给他看；一屏立住，剩下几屏照着抄。
4. 记忆别一上来做大：先存「最近二十条聊天记录 + 一份你的档案」，每轮塞给模型就够，别急着上向量库。

所以本轮只做：**登录屏四样对齐**（纯 CSS）+ **记忆窗口 20 条** + **档案措辞**，不加任何新功能。

### 26.2 四样对齐（before → after，390px 宽实测 box）
| 项 | 改前 | 改后 |
| --- | --- | --- |
| 页面左右留白 `.login` | 18 | **16** |
| 卡片内边距 `.card` | 28 / 22 / 22，radius 26，max-width 392 | **24 四周，radius 22，max-width 400** |
| 输入框高度 `.fld input` | padding 12/14 → ≈48.5 | **height 48，padding 0 14，radius 12** |
| 「获取」按钮 `#sendcode` | 跟着行高走 | **height 48，padding 0 16，radius 12** |
| 主按钮 `.btn.lg` | padding 14 + 16px 字 → ≈49 | **height 48，padding 0 16，radius 12，16px 字** |
| 标题 `h1` | 22，但上下距 0/12 | **22 / 行高 1.3 / 下距 8** |
| 副标题 `.sub` | 13.5，下距 22 | **13 / 1.5 / 下距 24** |
| 字段间距 `.fld` | 14（标签下距 7） | **16（标签下距 8）** |

追加在 `public/style.css` 末尾（只追加、不改旧选择器，回滚只需删这一段）：

```css
.login{padding:20px 16px calc(24px + var(--safe-b))}
.login .card{max-width:400px;padding:24px;border-radius:22px}
.planet{width:88px;height:88px;margin:0 auto 16px}
.login h1{font-size:22px;line-height:1.3;margin:0 0 8px}
.login .sub{font-size:13px;line-height:1.5;margin:0 0 24px}
.fld{margin-bottom:16px}.fld>span{font-size:12px;letter-spacing:.3px;margin-bottom:8px}
.fld input{height:48px;padding:0 14px;border-radius:12px}
.fld .row{gap:12px}.fld .row #sendcode{height:48px;padding:0 16px;border-radius:12px;flex:0 0 auto;font-size:14px}
.btn.lg{height:48px;padding:0 16px;border-radius:12px;font-size:16px}
.lerr{margin:0 0 12px}.login .hint{margin-top:16px;font-size:12px;line-height:1.6}
@media (max-height:680px){.login{padding-top:12px}.login .card{padding:20px}}
```

**8pt 网格**：16 / 24 / 48 / 22，四个数就是这一屏的全部尺子。剩下的屏照这套值抄，不再逐屏调参。

### 26.3 记忆两件事
- **窗口 12 → 20 条**：`server.mjs:484` `.concat(history.slice(-12).map(…))` 改成 `slice(-20)`。多 8 条换来「记得这次聊到哪」，代价是每轮 token 略增（这一段是纯文本，模型侧 300 token 输出上限不变）。
- **「档案」措辞**：`server.mjs:462` 的首句由 `'你记得这些：'` 改为 `'关于这个人你记得这些（算是你的档案，聊到再提，别一次全倒出来）：'`。数据来源不变，仍是 `db.memories` 的 key=value（带 `ageText` 年龄、`scope==='private'` 标注），**不上向量库**。
- 为什么不上向量库：一屏私聊的记忆条目是十几个，`sys()` 里全量注入就够；引入向量库要加 embedding Key、加一遍召回链路，收益要等到单会话记忆上百条才出现。

### 26.4 不采纳「挂组件库」的理由
现有 UI 是**五套主题（极夜/星云/墨绿/日蚀/暖砂）+ 全内联 SVG + 手写 CSS 变量**，气泡、强调条、动效都挂在 `var(--…)` 上。换组件库等于重写全部样式与 DOM 结构，和本轮「只对齐基本功」的减法目标相反。**先用手写 CSS 把网格立住**，真需要组件时再按屏替换。

### 26.5 验收记录
- 度量：`public/_probe2.html`（把真实登录 markup 放进 `#w{width:390px}`，`<link rel="stylesheet" href="/style.css">`），`browser_snapshot` 直接读 box —— 卡 `x=16 w=358`、内容 `x=41`（页 16 + 卡 24 + 边框 1）、`#invite/#phone/#code` 均 **48**、`#sendcode` 62×48、`#dologin` 308×48、`h1` 高 29（22×1.3）。
- 踩坑：390px 的 `<iframe src="/">` **内容不进 browser_snapshot**，只能截图、量不到 box —— 要量尺寸必须用同文档的 standalone probe。
- 生产：`style.css` 55460 字节（本地与线上一致）、`server.mjs` 90380 字节、`systemctl is-active lan`=active；`/api/prompt?convId=c_dm_lan&aiId=ai_lan` 返回 408 字符且含「算是你的档案」；首页 200、console 0 error。
- 截图：`08-截图/0.7-界面/10-登录-手机.png`（390×815）、`11-登录-桌面.png`（1280×800）。

### 26.6 列表与会话屏：同一把尺子（2026-12-03 同日续做）
登录屏立住之后，把同一套数抄到列表屏与会话屏，**只动 `public/style.css`**，DOM 与接口零改动：

```css
.ava{width:44px;height:44px;font-size:15px}
.cv{gap:12px;padding:12px 12px 12px 14px;border-radius:16px}
.cvt{font-size:15px;line-height:1.35}
.cvp{font-size:12.5px;line-height:1.45}
.cvts{font-size:11px;line-height:1.35}
.un{min-width:18px;height:18px;line-height:18px;font-size:11px}
.lhead{padding:16px 16px 12px}
.me{gap:12px}
.mtxt b{font-size:17px;line-height:1.3}
.live{font-size:11.5px;line-height:1.3}
.ltabs{gap:8px;padding:0 12px 12px}
.ltab{height:36px;padding:0;border-radius:12px;font-size:13.5px;line-height:1}
.chead{padding:12px 16px;gap:12px}
.msgs{padding:12px 16px 8px;gap:4px}
.m{margin-top:8px;gap:8px}
.who{font-size:12px;line-height:1.3;margin:0 4px 4px}
.b .bt{font-size:14.5px;line-height:1.55}
.b .tm{font-size:10px;margin-top:2px}
.day{font-size:11px;margin:8px auto 6px}
```

生产实测 box（1280×800，登录后取 snapshot）：

| 元素 | 改前 | 改后 | 说明 |
| --- | --- | --- | --- |
| `.ava` 头像 | 46 | **44** | 44 + 上下 12 = 行高 68 |
| `.cv` 会话行 | 301×70 | **301×68** | 4 的倍数，两行排布不再浮 |
| `.ltab` 顶部三格 | 94×38 | **92×36** | 固定 36，字号 13.5 行高 1 |
| `.lhead` 列表头 | 74 | **72** | 16/12 留白 |
| `.chead` 会话头 | 71 | **69** | padding 13 → 12 |
| `.b` 气泡（同一句） | 55 | **57** | 字号 14.5/1.55，时间 10 |
| `.msgs` 区 | h669 | h671 | padding 12/16/8，行间 gap 4 |

真机（模拟器 test34，1080×2340，加载生产页）复核：列表行高、头像 44、三格 36、气泡字号与时间都正常，无换行挤压、无横向滚动。截图：`08-截图/0.7-界面/12-网格-会话-桌面.png`、`13-网格-列表-手机.png`、`14-网格-会话-手机.png`。

**踩坑（这次唯一一个）**：不能只靠「像素看起来对齐」——发一张截图说「对齐了」之前，先在浏览器 `browser_snapshot` 里读 box，改前改后各读一次（本次就是靠 70→68 与 46→44 这两个数确认到位）。手机端 box 读不到时退回真机截图 + 已知尺子核算（44 + 12×2 = 68）。

## 二十七、2026-12-05 通讯录与朋友圈：把前几屏的尺子搬过去（已上线）

### 27.1 为什么是这两屏
登录屏、列表屏、会话屏已经用同一把尺子（页 16 / 卡 24 / 控件 40–48 / 标题 22）立住，通讯录与朋友圈还是更早的一套数值：`.dirsec` 左右 14、`.afinp` 高 45、`.addrow` 起点 22、`.mom-*` 边距 12。三屏摆在一起像两个 App，所以这轮只动这两屏，且**只追加 CSS**（DOM、JS、接口零改动）。

### 27.2 改了什么（`public/style.css` 末尾追加两段）
| 选择器 | 改前 | 改后 |
| --- | --- | --- |
| `.addfriend` | padding 10/12/6，高 61 | 12/16/8，高 60 |
| `.afinp` | 高 45，x=20 | 高 40，x=24 |
| `.addfriend .minibtn` | 高约 34 | 高 40（与输入框同高） |
| `.dirsec` | padding 14/14/6，高 38 | 16/16/6，高 39 |
| `.addrow` | 高 44，x=22 | 高 40（flex 居中），x=20，圆角 12 |
| `.afrow` / `.reqrow` / `.ntrow` | padding 8/0、10/14、9/14 | 10/0、12/16、10/16；名字 14.5、说明 12/12.5 |
| `.mom-compose` | margin 10/12，padding 10，圆角 14 | margin 12/16，padding 12，圆角 16 |
| `.mom-card` | margin 10/12，padding 12，圆角 14 | margin 10/16，padding 14，圆角 16 |
| `.mom-hn` / `.mom-ts` | 14 / 11 | 15（600）/ 11.5 |
| `.mom-text` | 14 / 1.6，上边距 9 | 14.5 / 1.6，上边距 10 |
| `.mom-foot` / `.mom-act` | gap 16 / 13 | gap 20 / 13.5 |
| `.mom-comments` | padding 8/10，圆角 10 | padding 10/12，圆角 12 |

实测（headless Chrome，视口 1258×702，`Runtime.evaluate` 读 `getBoundingClientRect`）：`.addfriend` 61→60、`.afinp` 45→40、`.minibtn` 34→40、`.dirsec` 38→39、`.addrow` 44→40、`.mom-compose` 高 136→134、`.mom-card` 高 139、`.mom-hn` 高 20、`.mom-ts` 高 15。

### 27.3 提示条不再折行
`.mom-bar-sp{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`。之前「最多 9 张，单张 2MB 内」在 285 宽的卡片里折成两行，把同排的「发布」顶得上下不齐；现在单行截断（实测高 17），按钮始终 34 高。

### 27.4 验收
- 线上 `public/style.css` **58,319 字节**，md5 `f928a2b935593171d6aef3fa916b9bca`，本地 `cmp` 与线上逐字节一致；`http://<your-server>/` 200、`/style.css` 200；`systemctl is-active lan`=active（静态文件不重启）。
- 截图：`08-截图/0.7-界面/15-通讯录-桌面.png`、`16-朋友圈-桌面.png`（1258×702）。
- 本地 dev 库发的两条测试朋友圈已用 `/api/moment/delete` 清掉，复查 `moments 0`。

### 27.5 两个踩坑
- **插件浏览器打不开生产 IP**：`browser_navigate` 对 `http://<your-server>/`、`:8787`、`https://:8443` 全部 `chrome-error://chromewebdata/`，而同机 `curl` 一律 200，插件浏览器对 `example.com` 与 `127.0.0.1:60542` 正常；随后 DevTools socket 直接 `closed`，`browser_close` 之后连 `Target.createTarget` 都失败。改用自建探针：`chrome --headless=new --remote-debugging-port=9333 --window-size=1280,800 --user-data-dir=…`，Node 24 自带全局 `WebSocket` 直连页面 target，`Runtime.evaluate` 量 box、`Page.captureScreenshot` 截图，一条脚本即可。
- **别用拼字符串算下载内容的 md5**：`let d=''; process.stdin.on('data',c=>d+=c)` 在多字节 UTF-8 被 chunk 边界切断时会插入 U+FFFD，量出 58,322 而真实是 58,319。要用 `curl -o file` 落盘再 `cmp`/哈希。

### 27.6 尺子（以后新增一屏照抄）
容器内边距 **16**、控件高 **40**（大按钮 48）、次要文字 **11.5 / 12.5**、卡片圆角 **16**、列表行若复用 `.cv` 就自动是 68 高 + 44 头像；单行提示一律 `nowrap + ellipsis`。

## 二十八、2026-12-05 角色卡：纸质档案 + 翻转 + 官方精选商店（已上线）

### 28.1 需求与取舍
用户给的参考是一张某 App 的长截图：封面立绘 + 「叶凛音 / PARTY A·甲方」档案页（年龄·身份·身高·标签 + 两段长描述）+「点击下方卡片翻转」+ 底部模型选择/评论区/MOD 广场，顶部还有横排标签（故事背景/交互机制/主要角色/次要角色/签署协议）。
本轮只做**单人档案卡 + 翻转 + 官方精选一键装**：一张卡先立住；多角色、评论区、MOD 广场后置（用户已确认这个范围）。

### 28.2 数据结构（不新建表）
- 卡片挂在 AI 上：`db.ais[id].card = { coverId, en, role, age, height, tags:[], story, flip }`，`loadDb` 里补 `if (!ai.card || typeof ai.card !== 'object') ai.card = {}`。
- 官方精选单独存 `db.cards`，`loadDb` 里 `if (!Array.isArray(db.cards) || !db.cards.length) db.cards = officialCards()`——**老库第一次启动会自己长出三张卡，不需要迁移脚本**。
- 三张官方卡：`k_lan 澜 / k_feng 风 / k_shen 沈知意`，字段与 `ai.card` 同构（多 `tagline/persona/call/opener`，装卡时一并写进 AI）。
- 封面存 `fileId`（复用 `/api/upload` 与 `/api/file/<id>?token=`），**不存外链**：外链会随图床失效，也会把别人的域名带进卡片。

### 28.3 接口
| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/api/cards` | 官方精选列表（id/name/en/role/age/tags/tagline/first） |
| GET | `/api/cards?id=` | 单张完整卡（含 story/flip） |
| POST | `/api/cards/install {id, aiId?}` | 装到**自己的** AI：写 name/tagline/persona/call/opener + 整份 card；同步改 dm 会话标题；过 `checkText` |
| POST | `/api/ai/cover {aiId?, fileId}` | 换封面：文件必须在自己名下且 `mime` 是 `image/*` |
| GET/POST | `/api/ai/card` | 导出/导入一张卡；本轮把 `en/role/age/height/tags/story/flip/coverId` 一起带上（此前只带名字与设定） |

装卡**只覆盖设定、不动记忆与 Key**，返回文案写死为「装好了。记忆和 Key 都还是你自己的。」——这是产品承诺，不是客套。

### 28.4 前端
- `openCardView(card, opts)`：整屏遮罩 + 纸质卡（`.paper/.pface/.pfront/.pback`）。
  - 正面：封面（`coverId` → `fileUrl()`，没有就渐变底 + 首字）、`en` 字母间距 3px、名字 26px/字距 6px、`role`、年龄/身高/标签三行栅格（`.prow/.pk/.pv/.ptag`）、`story` 首行缩进 2em、底部「点击卡片，翻到背面」。
  - 背面：`.pback` 深棕底 + 「名字 · 背 面」+ `flip` 正文 + 「装这个 / 关闭」。
  - 翻转：`flipCard()` 加 `.paper.flip`，`@keyframes flipIt{0→50%→100% rotateY}` 播完（190ms 时）交换两面 `hidden`——比 `preserve-3d + 绝对定位` 稳，不用给两面固定高度。
- `openCardShop()`：面板里列官方卡（`.cscard/.csava/.cstext/.cstags/.csgo`），点一张 → 取详情 → 直接开卡视图，带「装这个」。
- 入口在 **AI 设置面板**的「角色卡」段下方三个按钮：我的档案卡 / 角色卡商店 / 换封面（`shrinkImage` → `uploadBlob` → `/api/ai/cover`）。

### 28.5 验收记录
- 本地（`_tmp/v5`，PORT=8843）：`cards 200 k_lan:澜,k_feng:风,k_shen:沈知意`；`detail 200 沈知意 SHEN ZHIYI 清冷/懒散/口是心非 story 99`；`install 200 沈知意 甲 方 · 交换生`；`dm titles 沈知意`（会话标题跟着改）；`export 200 沈知意 SHEN ZHIYI story ok`；`bad id 404 没有这张卡`；`upload 200` + `cover 200 coverId ok`。
- 页面（headless Chrome + CDP，430×900）：档案卡正面（`.pcover img` `complete true / naturalWidth 600`）、背面、商店三张卡，截图存 `08-截图/0.7-界面/17-角色卡-档案.png`、`18-角色卡-背面.png`、`19-角色卡商店.png`。
- 生产：`/api/cards` 200 三张、`/api/cards?id=k_lan` 200（story 81 字）、`/api/state` 里已有 AI 的 `card={}`（不炸）、首页 200；`server.mjs 96133 / app.js 115388 / style.css 61231`，`systemctl is-active lan`=active（**服务端改了，必须 restart**）。

### 28.6 三个踩坑
1. **`app.js` 是 IIFE**（第 1 行 `(function(){`），`S`、`openCardShop` 全在闭包里——用 CDP `Runtime.evaluate('typeof S')` 永远是 `undefined`。验页面只能**按 DOM 点**：`#myset` → 找 textContent 含「角色卡商店」的 button → `.cscard` → `.pfront`。
2. **导出漏字段**：`/api/ai/card` 一开始只加了 en/role/age/height/tags/story/flip，忘了 `coverId`，"我的档案卡"换完封面再导出就丢图。凡「卡片字段」都要在两处同步：装卡白名单与导出对象。
3. **`String.raw` 里嵌反引号会把补丁脚本截断**：写 `_tmp/patch*.cjs` 时模板里带 ``` 会提前闭合外层字符串，报 `el is not defined`（其实是被当代码执行了）。补丁脚本一律用单引号 + 数组 `join('\n')` 拼。

## 二十九、2026-12-05 商业化四件：会员订阅 / 官方 Key 计费 / 绘图 / 会员主题（已上线）

### 29.1 需求与取舍
用户原话四条（m09957）：会员订阅、官方（我们）提供 API、API 调用绘图服务、软件主题选择（含会员主题）；m10148「全做」。

已拍板的前提（ask_user_question 两轮）：
- **支付**：直接接微信/支付宝，不做「先兑换码」；但商户号资质「正在办/不确定」→ 按**微信 Native** 结构写、参数留空，跑不通自动降级兑换码（订单 status 仍是 pending，管理员手动确认）。
- **Key**：官方代持、按 token 统一计费（用户不再必须自带 Key）；用户手里已有 DeepSeek Key，但**未提供**，走管理端粘贴，不落对话。
- **绘图**：按 Seedream 兼容接口（`/images/generations`，`b64_json`），base_url / model / size 可换；NovelAI 无官方 API，不做专门适配。
- **主题**：现有 5 套（极夜/星云/墨绿/日蚀/暖砂）免费，新增 3 套会员专属（鎏金/极光/樱），非会员点了不开、只弹「会员与额度」+ toast「这套主题是会员的」。

### 29.2 数据结构（全部懒建，老库零迁移）
- `db.wallet[uid] = { credits, spent, granted }`，单位**元**（不是积分），新用户 `credits = FREE_CREDITS = 3`。
- `db.member[uid] = { tier:'pro', until }`；`isMember` 判 `until > Date.now()`。
- `db.orders[] = { id:'o'+base36, uid, planId, amount, status:'pending'|'claimed'|'paid', createdAt, codeUrl?, claimAt?, paidAt? }`。
- `db.redeem[] = { code:'VIP-XXXXXXXX', days, credits, note, createdAt, usedBy:null|uid, usedAt }`；字符集 `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`（去掉易混 I/O/0/1）。
- `db.ledger[]`（上限 500 条）：`{ uid, kind:'chat'|'draw'|'grant'|'redeem'|'member', amount（带符号）, note, ts }`。
- `db.official = { provider, model, apiKey(密文), enabled }`；`db.drawCfg = { provider, model, size, price, apiKey, enabled }`；`db.wx = { mchid, appid, serial, privateKey, notifyUrl, enabled }`；`db.themePrefs[uid] = bgId`。
- 卡片：`db.cards`（第二十八节）与 `db.ais[].card` 不动。

### 29.3 接口表
用户侧（都要 Bearer token）：
| 接口 | 说明 |
| --- | --- |
| `GET /api/wallet` | 余额/会员/套餐/近 6 单/官方与绘图是否就绪/近 10 条流水 |
| `POST /api/order {planId}` | 建单；配置齐 → `{order,codeUrl,mode:'wx'}`，否则 `{mode:'manual',note:'支付通道还没接通：可以用兑换码，或者让管理员确认这笔订单。'}` |
| `POST /api/order/status {orderId}` | 查单状态 |
| `POST /api/order/claim {orderId}` | 「我付好了」只打 `claimAt`，不自动到账 |
| `POST /api/redeem {code}` | 不存在 404「这个码不存在」，用过 400「这个码用过了」 |
| `POST /api/draw {convId,prompt}` | 未配 Key 400「绘图服务还没配 Key（管理端填绘图 Key 后可用）」；余额不足 402「余额不够画一张（要 X 元）」；成功写文件 + 往会话发 `kind:'image'` 的 `drawn:true` 消息 |
| `POST /api/theme {bg}` | 锁定主题非会员 403「这套主题是会员的（会员与额度里可以开）」 |

管理侧（`x-admin-key` 头 = 环境变量 `ADMIN_KEY`，生产在 `/etc/systemd/system/lan.service.d/tls.conf`）：
- `GET /api/admin/commerce`：脱敏配置（`hasKey` 布尔）+ revenue + orders + redeemFree + ledger；
- `POST` 支持 `official{provider,model,apiKey,enabled,clearKey}`、`draw{provider,model,size,price,apiKey,enabled,clearKey}`、`wx{mchid,appid,serial,privateKey,notifyUrl,enabled}`、`grant{uid,amount,note}`、`member{uid,days,credits}`、`orderPaid{orderId}`、`redeemNew{days,credits,count,note}`（返回 `{codes:['VIP-XXXXXXXX']}`）。

### 29.4 计费数学
- `keyOf(ai)`：AI 自己的 Key 优先（`official:false`）→ 没有则看官方（`db.official.enabled && apiKey`，`official:true`）→ 都没有返回 null（走 `stub` 演示模式）。**这条替换了原来直接读 `ai.apiKey` 的三处**：`aiReply`、`proactiveLine`、`extractWithModel(ai, key, text, ep)`。
- 聊天扣费：`us = {model, in:prompt_tokens, out:completion_tokens}` → `us.cost = costOf(us)`（`pricing.json`，元/百万 token，输入按未命中价上限计）→ 只有 `official` 才 `chargeAi(ai, us)`（扣 `ai.ownerId` 余额并写账本）。实测 `in 120 / out 8` → `-0.0003` 元，用户余额 28.9 → 28.8997。
- 余额 ≤ 0 且走官方：不调模型，直接回「（官方额度用完了：去「我的」→「会员与额度」充一点，或者给它配自己的 Key。）」。
- 绘图扣费：`drawPrice(uid)` = 会员 `price/2`、非会员 `price`（默认 0.2 → 会员 0.1）；先校验后生成，成功后扣费 + 写账本 `draw:-0.1:一只在窗台打盹的猫`。
- 会员：`grantMember(uid, days, credits)` 从 `max(now, until)` 续期，并 `addCredits` 赠额（月卡 6 元 / 年卡 90 元）。

### 29.5 前端（`public/app.js` 118,663 字符 / 126,235 字节）
- 主题：`BGS` 追加三套（`gilded` 鎏金 / `aurora` 极光 / `sakura` 樱，第 4 位标 `1` 表示会员）；`refreshBgChips` 被包装成先调原函数再加/删 `.bglock`「会员」角标；`document.addEventListener('click', …, true)` capture 拦未开会员点锁定主题 → `stopPropagation/preventDefault` + toast + `openWallet()`；正常选中时顺手 `POST /api/theme`。
- `openWallet()`：余额卡（`.walletcard/.wbalance/.wsub`）+ 套餐两份（`.plancard`）+ 「兑换码」「管理（主人用）」两行（`.pick.wrow`，带 ‹› 箭头）+ 最近订单（可点「我付好了」）+ 流水。
- `openDraw()`：`askBox` 收描述 → `POST /api/draw` → toast 价格与余额。
- `openAdmin()` + `adminApi(payload)`：管理员密钥存 localStorage，按钮「设官方 Key / 设绘图 Key / 生成兑换码 / 赠额度 / 确认订单」，走 `x-admin-key`。
- 入口：设置面板「外观」标题前一行「会员与额度 · 余额 X」；功能栏第 6 格 `#actDraw`「画一张」（`#acts` 现在 7 格：图片/拍照/位置/扫码/提醒·定时/画一张/文件）。

### 29.6 验收记录
本地（`_tmp/v6`，PORT=8845，`ADMIN_KEY=testadm`，mock LLM + mock 生图在 8899）：
- `wallet0 200 3 member null plans 2 drawReady false officialReady false`；`theme locked 403 这套主题是会员的`；`redeem bad 404 这个码不存在`；`gen codes 200 ['VIP-VHHVAUL7']`；`redeem ok 200 额度 +20 元 credits 23`；`redeem reused 400 这个码用过了`；`grant member 200 → {"tier":"pro","until":…}`；`theme member 200 gilded`；`official set 200 hasKey true`。
- 官方 Key 计费：`send 200 mock: 收到`，wallet `28.9 → 28.8997`，`/api/usage` `{month:'2026-12',msgs:1,in:120,out:8,cost:0.000304}`；额度清零后回复上面那句提示，`grant 40` 后恢复 39.9997。
- 绘图：`draw cfg 200 price 0.2` → `draw 200 price 0.1 credits 22.9 kind image drawn true`（会员半价生效）。
- 订单：`order 200 manual pending` → 管理员 `orderPaid` → `status paid` 且会员到期顺延。
页面（headless Chrome + CDP，430×900）：
- 会员账号（13800000001）：钱包面板 `¥40.00`、`会员 · 到 2月3日 为止 · 画图 ¥0.10 一张 · 官方 Key 已就绪`；8 个主题 chip、`.bglock` = 0、点 `gilded` 后 `body[data-bg]=gilded`。
- 非会员账号（13800000002）：`¥3.00`、`还不是会员 · 画图 ¥0.20 一张`；`.bglock` = 3；点 `gilded` **`data-bg` 保持 null**、弹出「会员与额度」并 toast「这套主题是会员的」。
- 功能栏 7 格，含「画一张」。截图：`08-截图/0.7-界面/20-会员与额度.png`、`21-会员主题-已解锁.png`、`22-会员主题-未开通.png`、`23-功能栏-画一张.png`。
生产（2026-12-05 15:32，`tar czf _deploy.tgz server.mjs public` → scp → `tar xzf` → `systemctl restart lan`）：
- `server.mjs 114,418 / app.js 126,235 / style.css 65,292 / index.html 12,850`；`systemctl is-active lan`=active；`curl http://<your-server>/app.js` 与本地 **`cmp` 逐字节一致**（style.css 同）。
- `/api/wallet` 未登录 401；带 token 返回 `{wallet:{credits:3,spent:0},member:null,plans:[月卡19/年卡168],official:{enabled:false,ready:false},draw:{ready:false,price:0.2,base:0.2},pay:{wx:false},freeCredits:3}`。
- `/api/admin/commerce` 带 `x-admin-key` 200（脱敏配置，`revenue 0`），错 key 403；首页 200。

### 29.7 四个坑
1. **patch 改 provider 时用错了变量名**：补丁把 `aiReply` 的 base 写成 `pk`（`pk is not defined`）、把 `proactiveLine` 写成 `ep`。凡「把 `ai.provider` 换成局部变量」的批量替换，必须逐函数确认局部变量名（`kk`/`pk`/`ep`），并 `node --check` + 起服务跑一次真实请求。
2. **`api()` 不支持自定义头**：`public/app.js:23` 的 `api(path,opt)` 只序列化 `opt.body`，管理接口必须另写 fetch（`adminApi`）自己塞 `x-admin-key`。
3. **CDP 启动三件套**：`--user-data-dir` 必须是**绝对路径**（相对路径报 "DevTools remote debugging requires a non-default data directory"）、WebSocket 要判 `readyState===1` 再 resolve（否则 onopen 竞态永久挂起）、脚本末尾要 `ws.close(); process.exit(0);`（否则进程被 WS 保活、跑满 timeout）。
4. **dev 库里 AI 自带旧 Key 会掩盖官方 Key 路径**：`ai_lan` 的 provider 指向已关掉的 `127.0.0.1:8895`，报「调用失败：fetch failed」；测官方计费前先 `POST /api/ai {aiId, clearKey:true}` 清掉。

## 三十、2026-12-05 绘图接入：去水印与尺寸白名单（已上线）

### 29.1 为什么改
`/api/draw` 走的是 OpenAI 形状的 `POST {provider}/images/generations`，而火山方舟（Seedream / 即梦）就是这个形状，默认 provider 也写着 `https://ark.cn-beijing.volces.com/api/v3`，所以「Seedream 能否直连」的答案是**能，不用改代码**。但有两个坑：
1. **方舟 `watermark` 默认 true**：我们不传就出「AI生成」水印，落在用户图里无法后期去掉。
2. **`size` 只认枚举**：方舟非法尺寸直接 400，而管理端 `draw.size` 是自由字符串，填错只有一句「生成失败 400」。

### 29.2 代码（`03-服务端/server.mjs`）
- 请求体加一个字段：`body: JSON.stringify({ model: cfg.model, prompt: prompt, size: drawSize(cfg.size), response_format: 'b64_json', n: 1, watermark: false })`。
- 新增两个符号（`genImage` 之前）：
  `const DRAW_SIZES = ['1024x1024','864x1152','1152x864','1280x720','720x1280','832x1248','1248x832'];`
  `function drawSize(s)`：先语法校验 `/^\d{3,4}x\d{3,4}$/`，再范围 256–2048，再看 provider 是否含 `volces.com|ark.cn-beijing`，是则必须命中 `DRAW_SIZES`，任何一步不过都落 `1024x1024`。
- **三处共用同一个函数**，避免口径漂移：请求体、`/api/draw` 落库宽高（`db.files[id].w/h`）、管理端写入（`if (d.size) db.draw.size = drawSize(d.size);`）。

### 29.3 验证（本地 mock 端点，不烧真 Key）
起一个 8899 的假 `/images/generations`（把收到的 body 追加进 `mock.log`，回 1x1 PNG 的 `b64_json`），`PORT=8844 ADMIN_KEY=testadm` 起副本，用 `/api/admin/commerce {"draw":{...}}` 配置后真发 `/api/draw`：
- `cfg1 200 1024x1024`（填 `size:"abc"` 被写入时归一化）
- `draw1 200 ok` → `body1 {"model":"mockdraw","size":"1024x1024","watermark":false,"response_format":"b64_json","n":1}`
- `cfg2 200 864x1152` → `body2 size 864x1152`（非方舟 provider 允许任意合法尺寸）
- `cfg3 ark bogus size -> 1024x1024`（切回方舟后 999x999 被拒回默认）
- 纯函数单测（从源码切出 `drawSize` 用 `new Function` 跑）：非方舟 `abc→1024x1024`、`9999x9999→1024x1024`、`512x512→512x512`；方舟 `512x512→1024x1024`、`864x1152→864x1152`。

### 29.4 接上真 Key 只有一步
`POST /api/admin/commerce`（头带 `x-admin-key`）：
`{"draw":{"provider":"https://ark.cn-beijing.volces.com/api/v3","model":"doubao-seedream-3-0-t2i-250415","apiKey":"<方舟 API Key>","size":"1024x1024","price":0.2}}`
`apiKey` 一填即 `enabled:true`；`model` 填控制台里的模型 ID 或接入点 `ep-xxx`；`price` 是每次扣多少额度，会员自动半价（`drawPrice`）。

### 29.5 仍未做
- **绘图 Key 未配**：线上 `/api/draw` 仍报「绘图服务还没配 Key」。
- **NovelAI 不兼容**：`POST https://image.novelai.net/ai/generate-image`、Bearer persistent token、body `{input,model,action:'generate',parameters:{...}}`、响应是 **ZIP**（内含 `image_0.png`）——要单独写 `kind:'novelai'` 分支并用 node `zlib` 手写 ZIP 解析（约 60 行）。当前判断是「先不做」，理由是海外网络、订阅计费、内容合规。
- **微信支付到账自动化**：`notify_url` 只是配置字段，服务器没有 `/api/wx/notify`，也没存 APIv3 密钥；前端把 `code_url` 当纯文本弹（`public/app.js:2151`），没渲染二维码。
## 三十一、2026-12-06 支付：二维码渲染 + 主动查单自动到账

### 30.1 之前卡在哪
- 服务端早就能调微信 Native 下单（`wxAuthHeader()` + `wxNative(order)`，拿到 `code_url`），但前端 `buyPlan()` 只 `toast(j.note)`：**二维码没画、链接没存**，用户根本付不了。
- 就算付了，服务端也不知道：订单永远 `pending`，只能用户点「我付好了」→ `/api/order/claim` 记一笔 `claimAt`，再由管理员在管理端 `orderPaid` 手工确认。

### 30.2 这次做的两件
1. **二维码**：`code_url` 是 `weixin://wxpay/bizpayurl?pr=…` 这种私有协议**链接**，不是图片。服务端把它渲染成 GIF data URL 下发，前端 `<img src>` 直接显示。
   - 二维码库：`qrcode-generator@1.4.4`（MIT，单文件 56,694 字节）vendor 到 `03-服务端/vendor/qrcode.cjs`，**零运行时依赖**；用 `.cjs` 后缀是因为 `package.json` 里 `"type":"module"`，同目录的 `.js` 会被当 ESM 解析。
   - 入口：`qrDataUrl(text)` → `qrcode(0,'M')` 自动选版本、纠错 M、`createDataURL(6,12)`（每格 6px、白边 12px）。
2. **主动查单**：`wxQuery(outTradeNo)` 打 `GET /v3/pay/transactions/out-trade-no/{out_trade_no}?mchid=`，同一个 `wxAuthHeader('GET', path, '')` 签名；`trade_state==='SUCCESS'` 就 `settleOrder(order)` —— 标 `paid`、`grantMember()` 给会员与赠额、`notice()` 推送，**已 paid 的订单直接短路，幂等**。
   - 新路由：`POST /api/order/check {orderId}`（查一次并结算）、`POST /api/order/qr {orderId}`（历史订单重新出码）。
   - `POST /api/order` 现在回 `{ order, mode, codeUrl, qr, note }`，`mode==='wx'` 时前端直接弹扫码卡片。

### 30.3 为什么不上真回调
真回调要三样东西，现在一样都没有：**APIv3 密钥**（AES-256-GCM 解密 `resource`）、**平台证书**（`GET /v3/certificates` 后拿公钥验 `Wechatpay-Signature`）、**https + 已备案域名**的 `notify_url`（微信不收 IP、不收自签）。当前只有 `<your-server>`。主动查单只需要商户私钥签名，这三样都不需要 —— 先用它把「付完自动到账」跑通，等域名备案下来再补 `/api/wx/notify`。

### 30.4 改动与上线
- `server.mjs` 118,259 字节（新增 `payReady()`、`qrDataUrl()`、`wxQuery()`、`settleOrder()`、两条路由、`WX_API` 可用 `WX_BASE` 覆盖）；`public/app.js` 129,184（`showPayCard()` + 订单行「看二维码 / 我付好了」+ 管理端「微信支付」）；`public/style.css` 65,560（`.qrimg/.payrow`）；新增 `vendor/qrcode.cjs`。
- 线上 md5：server `80e477b26d3b5cc9949d1695d8035dd1`、app.js `b616a1a5a2add5f22b9c701ec997b519`、style `22ff276247ab18b43d4b0f112851d836`、qrcode `6e6189e2b177b3d014321edad68fd73c`，本地与 `/opt/lan` 完全一致；`systemctl is-active lan` = active。
- 生产没配 `db.pay.wx`，所以 `payReady()` 为假，`/api/order` 仍走原来那句「支付通道还没接通」——**上线即安全，行为不变**。

### 30.5 仍未做
- 真回调（`/api/wx/notify`）与 `notify_url`（等备案域名）。
- 自动轮询查单（现在只在用户点「我付好了」时查一次；要做可以加「下单后 30 分钟内每 5 秒查一次」的后台任务）。
- 关单 / 退款 / 对账下载（`/v3/pay/transactions/out-trade-no/{no}/close`、`/v3/refund/domestic/refunds`）。
## 三十二、2026-12-10 登录改成账号密码：取消邀请码（已上线）

### 32.1 起因
用户一句话（m11277）：**「改登录，取消邀请码，改为账密注册登录」**。

当时的登录是「邀请码 + 手机号 + 任意 6 位验证码」，本质是内测门槛：号码不验真、验证码不看内容、邀请码只卡注册。要对外用，这条链必须换成能自己起号的账号体系——否则每来一个人都要人工发码。

### 32.2 服务端（`03-服务端/server.mjs` 118,259 → **120,983 字节**）
密码不存明文，存 `scrypt$salt$hex`（salt 16 字节 hex，key 32 字节，`timingSafeEqual` 比对）：

```js
function hashPwd(pwd) { const salt = randomBytes(16).toString('hex'); return 'scrypt$' + salt + '$' + scryptSync(String(pwd), salt, 32).toString('hex'); }
function checkPwd(pwd, stored) { /* split('$') 三段，scryptSync 重算后 timingSafeEqual */ }
```

其它 helper：
- `userByName(name)`：按 `username` **小写**匹配，也接受 11 位手机号匹配 `u.phone`（老账号只认号码也能进）。
- `makeAiFor(uid)`：注册即送一个 AI「阿蓝」+ 一个 dm 会话 + 首条消息 + 空记忆数组，返回 `ai_xxxx`。新用户进来不是空屏。
- `newSession(uid)`：生成 token、清过期会话、按 `SESSION_PER_USER` 裁剪。

loadDb 迁移（老库首启自补，无需脚本）：
```js
if (!u.username) { u.username = String(u.phone || ('user' + String(u.id).slice(-4))); dirty = true; }
if (!u.pwd) { u.pwd = hashPwd(String(u.phone || '000000').slice(-6)); u.mustChange = true; dirty = true; }
```
→ 老账号 `u_muye` 的账号名 = `13800000001`，初始密码 = 手机号后六位 `000001`，且带 `mustChange=true`。

路由（原来那一整块 `/api/login` 被替换）：

| 路由 | 入参 | 规则 |
|---|---|---|
| `POST /api/register` | `{name,pwd,show?}` | 账号 `/^[A-Za-z0-9_\u4e00-\u9fa5]{3,20}$/`、密码 6–64；重名 409「这个账号已经有人用了」；限流 5 次/10 分钟 |
| `POST /api/login` | `{name,pwd}` | 30 次/IP、8 次/IP+账号（10 分钟）；失败 401「账号或密码不对」；成功回 `{token,userId,fresh:false,mustChange,name}` |
| `POST /api/pwd` | `{oldPwd,newPwd}` | 需登录；旧密码错 400「旧密码不对」；成功清 `mustChange` |
| `POST /api/admin/user/pwd` | `{name,pwd}` + `x-admin-key` | 管理员代重置（忘记密码的唯一出路），重置后 `mustChange=true` |

`/api/admin/invites` 与 `revoke` 没删——它们现在只是个发码账本，不再是登录门槛。

### 32.3 前端
`public/index.html` 登录卡（12,850 → **12,996 字节**）：邀请码/手机号/验证码三行换成
``.authtabs``（`#tabLogin`/`#tabReg`）+ `#aname` + `#apwd` + `#shrow/#ashow`（昵称，注册可见）+ `#lerr` + `#dologin` + `#authtip`。**`#lerr`/`#dologin` 两个 id 保住了**，原有监听与错误抖动样式都不用动。

`public/app.js`（129,184 → **130,837 字节**）：
- `var authMode='login'; function setAuthMode(m)`：切 tab、显隐昵称行、改按钮文案（`登录`/`注册并进入`）、改 `#authtip` 文案、清 `#lerr`。
- `function login()` 一个函数两用：按 `authMode` 打到 `/api/register` 或 `/api/login`；`j.mustChange` 时延时 1 秒 toast「初始密码是手机号后六位，去「我的」里改一下」。
- `fillFromUrl()` 只认 `?name=`/`?phone=` 预填账号，恒返回 false（不再有「三样齐了自动登录」）。
- 键盘：账号回车 → 跳密码；密码回车 → 提交。
- `askBox(title,def,opt)` 增加 `opt.pwd` → `box.type='password'`；「我的」面板「退出登录」上方加「改密码」按钮，两次 askBox（旧/新）→ `POST /api/pwd`。

`public/style.css`（65,560 → **66,206 字节**）追加：
```css
.authtabs{display:flex;gap:6px;margin:0 0 20px;padding:4px;border-radius:14px;background:var(--input);border:1px solid var(--line)}
.authtab{flex:1;height:38px;border:0;border-radius:11px;background:none;color:var(--dim2);font-size:14px;font-weight:600}
.authtab.on{background:var(--panel2);color:var(--fg);box-shadow:0 1px 2px rgba(0,0,0,.2)}
@media (max-width:520px){.authtab{height:36px;font-size:13.5px}}
```
仍走 `var(--…)`，五套主题（极夜/nebula/ink/eclipse/sand）不用各写一遍。

### 32.4 验收
本地副本 `_tmp/v8`（`PORT=8847 TICK_MS=3600000 ADMIN_KEY=testadm`，含 `vendor/`）接口全绿：

```
register 200 fresh true / register dup 409 / register short 400 / register pwd short 400
login wrong 401 账号或密码不对 / login ok 200 mustChange false
pwd change 200 / 旧密码 401 / 新密码 200 / 旧密码填错 400 旧密码不对
legacy 13800000001 + 000001 → 200 mustChange true（state 2 个会话）
手机号当账号重注册 → 409 / 大小写不敏感：CaseTest → casetest 409、CASETEST 登录 200
admin pwd：无 key 403 / 错 key 403 / 无此人 404 / 正常 200 → 旧密码 401、新密码 200 mustChange true
```

浏览器（headless Chrome + CDP）：
- 切「注册」→ 昵称行出现、按钮变「注册并进入」、提示变「已经有账号了？点左边「登录」…」。
- 输 `ui测试号47 / secret9` 注册 → 直接进 App，列表里有「阿蓝」。
- 我的 AI 设置 → 改密码 → 两次弹框（`#askovl .askin` 是 password 类型）→ toast「密码改好了」→ 旧密码 401、新密码 200。
- 登录卡实测尺寸（430 宽）：卡 padding 24、账号/密码框 48、按钮 48、tab 条 48（内 38）。

生产（`tar czf _deploy.tgz server.mjs public` → scp → `tar xzf` → `systemctl restart lan`，两次部署）：
- `/api/login 13800000001+000001` → 200 `mustChange true`；错密码 401；短账号 400；`13800000002` 当新账号注册 409。
- 首页 200 且含 `authtabs`/`id="aname"`，不含 `id="invite"`/`sendcode`。
- 线上与本地逐字节一致：`server.mjs` 120,983、`app.js` 130,837、`index.html` 12,996、`style.css` 66,206（md5 首版 app.js `11af79a1eb4d30172c2b0b0e235ea741`、style.css `d9f4c8f182d9fee44563026692345e62`、index.html `214b5c1a83991d27e4256b9cc51f1e5a`）。
- 截图：`08-截图/0.7-界面/20-登录-账密-桌面.png`、`21-登录-账密-手机.png`、`22-注册-手机.png`（CDP 里先 `localStorage.setItem('aistar.skipIntro','1')` 再 reload，否则截到的是入场动画）。

### 32.5 三个坑
1. **`String.prototype.replace` 会展开替换串里的 `$'`**：`'scrypt$' + salt` 里的 `$'` 被解释成「匹配之后的整段后缀」，等于把文件尾部复制了一份贴进 helper 里。表现是下一个锚点 `db.friends = db.friends || {};` 的计数从 1 变成 4。补丁脚本一律写 `s.replace(a, () => b)`，并保留 `s.split(a).length-1 === 1` 的断言——**断言是会救命的**。
2. **本地副本要连 `vendor/` 一起 cp**：新 `server.mjs` 顶部 `import qrcode from './vendor/qrcode.cjs'`，只拷 `server.mjs + public` 会 `ERR_MODULE_NOT_FOUND`，进程直接退出（后台 job 表现为 exit code 1、首页 000）。
3. **同一个 80 端口既吃 http 也吃 https**（TLS 嗅探）：`https://<your-server>/` 走 443 会 `Connect Timeout`，要用 `http://<your-server>` 或 `https://<your-server>:80`；Node 的 `fetch` 遇到自签证书还得放行，接口自检一律用 http。

### 32.6 老账号与忘记密码
- 老账号：账号名 = 自己手机号，初始密码 = 手机号后六位（`13800000001 / 000001`），进去后有 toast 提醒改；`mustChange` 只是提示，不拦人。
- 忘记密码：管理员 `POST /api/admin/user/pwd`（`x-admin-key`）重置，重置后同样 `mustChange=true`。没有自助找回（没短信、没邮箱、没图形验证码）。

### 32.7 没做
- 自助找回密码（要短信通道或邮箱验证）、注册图形验证码/人机校验、第三方登录（微信/QQ）、邮箱或手机号验真。
- 账号改名、注销账号、多设备会话列表（只有 `SESSION_PER_USER` 裁剪，看不到「谁在线」）。

### 32.8 顺手更新的内测物料
登录方式变了，发出去的话术不能还写着邀请码：
- `07-分发/内测包-0.7/内测说明-0.7.txt`（8,284 → **8,308 字节**）：第二节改「怎么登录（自己注册，不用邀请码）」，写清注册规则、注册即送「阿蓝」、老账号=手机号+后六位、忘记密码找管理员；网页版链接从 `?invite=…&phone=…&code=…` 改成 `?name=你的账号`。
- `07-分发/转发话术-0.7.md`（4,2xx 字节）：删掉「一人一码」对照表，改成「不用邀请码了」+ 新复制版（注册说明）。
- `07-分发/内测包-0.7.zip` 重打：**326,848 → 326,857 字节**，sha256 `1ced6bc5afa6e01baf801956b55b3c55f00acfe232a5ae8249d1d530428c3b77`，内含 apk 329,140 / aistar.pem 1,143 / 说明 8,308。APK 本身不用重打——壳只加载线上页面。

## 三十三、2026-12-11 清空生产库所有旧账号

### 33.1 做了什么
- 生产 `/opt/lan/data.json` 里 3 个账号（木野 `u_muye` / 13800000001、阿岚 `u_alan` / 13800000002、影一 `u_0582e0b5` / Yz1433223）全部删除，连带它们的 AI、会话、消息、记忆、好友关系、收藏、prefs、钱包、账本、审核日志。
- 保留：官方角色卡 3 张（`db.cards`）、`db.official` / `db.draw` 通道配置、5 个没用过的内测码、`pricing.json`。
- 清完的计数：users 0 / ais 0 / convs 0 / sessions 0 / msgs 0 / memories 0 / friends 0 / wallet 0 / ledger 0 / modLog 0；invites 5、cards 3 留着；`systemctl is-active lan`=active。

### 33.2 动手前的两件事
- 备份：服务器 `/opt/lan/data.json.bak-20261211-1512`（30,261 字节），并下载到本机 `03-服务端/_backup/data-before-wipe-20261211.json`（`_backup/` 已进 `.gitignore`，别入库）。
- 确认不会被重新播种：`seed()` 只在 `data.json` 打不开且 `.bak` 也坏时才跑（`server.mjs:228` `if (!recovered) { db = seed(); await saveDb(); }`），所以原地清库是安全的；反过来，如果想恢复演示数据只能删掉 data.json。

### 33.3 清理脚本的形状
- `sudo systemctl stop lan`（避免进程内存里的 old db 回写覆盖）→ 读 JSON → 把 `users/ais/convs/msgs/memories/sessions/friends/requests/notices/files/reports/reads/typing/moments/proactive/reminders/prefs/favs/sched/wallet/ledger/modLog` 逐个置空（数组 `[]`、对象 `{}`）→ 写 `.tmp` 再 `rename` → `sudo systemctl start lan`。
- 数组/对象要按原类型置空，别一律写 `{}`，否则 `msgs[cid].length` 之类会在下一轮渲染里炸。

### 33.4 验收
- 旧账号登录 → `401 {"error":"账号或密码不对"}`；`/api/state` 无 token → 401。
- 注册探针 `probe_del_me` → 200 拿到 token（证明注册链路没被清坏），随后再跑一遍清理脚本回到 0 用户。
- `/api/cards` 未登录回 `{"error":"auth"}`（列表本来就要登录），官方三张卡仍在库里。

### 33.5 连带要改的文档
- "演示账号 13800000001 / 000001" 的说法在 5 个文件里出现过，全部改成「自己注册」：根 `README.md`、`00-读我先.md`、`03-服务端/README.md`、`01-文档/接手文档.md`、`01-文档/项目大纲-含提示词空位.md`。
- `03-服务端/files/` 里旧的用户上传件（头像、图片）没删，消息删掉后成了孤儿，占一点点磁盘，不影响功能。

## 三十四、2026-12-11 把 AI Studio 那个新前端挂到 /app/（已上线）

### 34.1 起因与路线
- 用户连续两轮说「我要的是我发的呀」——他要的是 Google AI Studio 里那个项目（`https://ai.studio/apps/56a80b07-b7a7-4915-9246-0cbd6e8db149`），不是我们原来那套 `public/`。
- AI Studio 抽屉里只有 Chat / Share / Publish / Versions / GitHub / Integrations / Secrets，**没有 Download ZIP**；GitHub 页要 OAuth 登录，Publish 页只是生成公开链接。
- 改走「接管浏览器 + 直接抓源码」：那个公开预览是 **Vite dev server**，`fetch('/src/App.tsx?raw')` 就能拿到 `export default "…原文…"`，`new Function('return ' + 字面量)()` 解出原文。
- 落地目录 **`09-新前端/`**（新建，不进 `03-服务端/public/`，避免和老前端混在一起）。

### 34.2 源码落点
- 根：`index.html`、`package.json`、`vite.config.ts`、`tsconfig.json`、`server.ts`（8,444 字节，Express + @google/genai，需要 `GEMINI_API_KEY`，本次没用）。
- 入口：`src/main.tsx`、`src/App.tsx`(3.2K)、`src/index.css`(5.2K，`@import "tailwindcss"`)。
- 数据与服务：`src/types/aistar.ts`(4,482)、`src/store/useAistarStore.ts`(14,251)、`src/data/seed.ts`(14,380)、`src/services/api.ts`(5,714，只调 `/api/chat`、`/api/memory/extract`)。
- 组件：`chat/ChatWorkspace` 80,916、`memory/MemoryVaultView` 26,369、`compliance/ComplianceView` 22,216、`contacts/ContactsView` 20,866、`architecture/ArchitectureBlueprintView` 13,772、`desktop/DesktopLauncherModal` 15,337、`layout/NavRail` 14,744、`desktop/CommandPalette` 11,481、`utils/launcherGenerator` 11,086、`contacts/MomentsFeed` 10,996、`common/Avatar` 1,408。
- 图片：`public/assets/images/` 4 张 AI 生成的「星球」头像（761,508 / 549,155 / 670,318 / 841,613 字节，1024×1024）。
- 形态：纯前端 SPA，5 个视图（消息 / 名片 / 记忆 / 合规 / 架构）+ ⌘K 命令面板 + 桌面启动器弹窗；数据来自 `seed.ts` 假数据 + localStorage 持久化，**没有登录、没有 websocket**。

### 34.3 构建必须改的三处
1. `package.json` 删 `"esbuild": "^0.25.0"`——与 vite 8 的 peer `esbuild ^0.27||^0.28` 冲突，装不上（ERESOLVE）。
2. `index.html` 删 `<script type="module" src="/@vite/client"></script>`（否则 vite client 被打进产物，运行时 `ReferenceError: __HMR_CONFIG_NAME__ is not defined`）、删 `<script src="/_aistudio-iframe.js?v=…">`、加 `<script>window.__DEFINES__=window.__DEFINES__||{};</script>`（该全局由 AI Studio 运行时注入，离开它就 `ReferenceError: __DEFINES__ is not defined`）。
3. `src/data/seed.ts` 里 4 处 `/src/assets/images/` → `assets/images/`，图片放 `public/assets/images/`；构建命令 `npx vite build --base=./`。
- 产物：`dist/index.html` 1,533 / `index-88mOaItZ.css` 40,904 / `index-Amoe3z-x.js` 403,711 / 4 张图。

### 34.4 服务端要支持目录
原来 `/app/` 会把目录当文件 readFile → 抛错。改成：
```
const rel = p === '/' ? 'index.html' : p.slice(1);
let file = join(PUB, normalize(rel).replace(/^(\.\.[\/\\])+/, ''));
try {
  if (statSync(file).isDirectory()) {
    if (!p.endsWith('/')) { res.writeHead(301, { location: p + '/' }); return res.end(); }
    file = join(file, 'index.html');
  }
} catch {}
const buf = await readFile(file);
```
- 无斜杠的 `/app` 必须 301 到 `/app/`，否则相对路径 `assets/…` 会解析到站根、全部 404。

### 34.5 上线与验收
- `cp -r 09-新前端/dist 03-服务端/public/app` → `tar czf _deploy.tgz server.mjs public/app`（2,934,312 字节）→ scp → `cd /opt/lan && tar xzf && sudo systemctl restart lan`（改了 server.mjs，**必须 restart**）。
- 线上：`systemctl is-active lan`=active；`/app/` 200 1,533；`/app` 301；`/app/assets/index-Amoe3z-x.js` 200 403,711；`/app/assets/images/avatar_ai_feng…jpg` 200 549,155；`/style.css` 200 66,206；`/` 200 12,996（老站没受影响）。
- 桌面 1280×800：页面完整渲染（左导航、会话列表、右侧隐私配额面板、底部输入栏），10 张头像 `naturalWidth=1024` 全部加载，控制台只剩两条无害 404（`/_aistudio-iframe.js`、`/favicon.ico`）。
- 手机 420×900：只剩列表 + 底部五个 tab，是设计本身的响应式行为。
- 截图：`08-截图/0.7-界面/24-新前端-桌面.png`、`25-新前端-手机.png`。

### 34.6 四个坑
1. **Chrome 136+ 的 App-Bound Encryption**：把 `Local State` + `Default/Network/Cookies` 复制到别的目录解不开；默认配置目录下 `--remote-debugging-port` 也被忽略（`DevToolsActivePort` 不生成）。要接管只能在**独立 `--user-data-dir` 里重新登录**，这也是为什么要用户本人点一次 Google 登录。
2. **`?raw` 路径必须带扩展名**：`/src/components/chat/ChatWorkspace?raw`（无扩展）被 Vite 当模块转成 CJS 互操作产物（`__vite__cjsImport0_react`、`export {};`），加 `.tsx?raw` 才是原 TSX。
3. **AI Studio 运行时依赖要摘干净**：`__DEFINES__`、`/@vite/client`、`/_aistudio-iframe.js` 三个都只在它的沙箱里有。
4. **headless 抓线上 4 秒不够**：`htmlLen 31` 是假空白，等 9 秒才拿到 55,586 字节的 DOM；另外必须 `--ignore-certificate-errors`（自签证书）。

### 34.7 现在的状态
- `/app/` 只是**静态预览**：假数据、没有登录、没有 `/ws`，与我们真实的用户/AI/会话/记忆完全没打通；它的 `/api/chat` 也指向它自带的 `server.ts`（要 GEMINI_API_KEY），我们没启。
- 老前端 `/`（`03-服务端/public/index.html` + `app.js` + `style.css`）**原样保留**，随时可回滚：删掉 `/opt/lan/public/app` 并把 `server.mjs` 的静态分支还原即可。

## 三十五、2026-12-11 新前端接真后端：/ 换新界面，老界面挪到 /legacy/

### 35.1 形态决定
- 用户在 A/B/C 里选了 **A：接真后端，作为新主界面**（登录/注册、真实会话与消息、WebSocket 收发、记忆与提醒写回）；`/` 换成新界面，老界面挪到 `/legacy/` 兜底。
- 在此之前 `/app/` 只是静态预览：假数据（`src/data/seed.ts`）、没有登录、没有 `/ws`，它的 `/api/chat` 还要 GEMINI_API_KEY。

### 35.2 桥接层 `09-新前端/src/services/real.ts`（3.9 KB）
- `TOKEN_KEY=aistar_token`、`NAME_KEY=aistar_name`；`getToken/getName/setAuth/clearAuth/isReal`。
- `api<T>(path, body?)`：有 body 才 POST，带 `authorization: Bearer <token>`；`!res.ok` 抛 `ApiError(message, status)`。
- `login(name, password)` → `POST /api/login {name, pwd}`；`register(name, password, nick)` → `POST /api/register {name, pwd, nick}`；`changePassword(oldPwd, pwd)` → `POST /api/pwd {oldPwd, pwd}`。
- `connectWs(uid, onEvent)`：`ws(s)://<host>/ws?token=…`，断线 800ms×retry、上限 15s，返回停止函数。
- **字段名必须对齐服务端**：服务端读的是 `body.pwd`（`server.mjs:947/963`）与 `body.oldPwd`（`server.mjs:983`），写成 `password`/`old` 会得到 400「密码 6–64 位」。

### 35.3 数据映射 `09-新前端/src/services/mapState.ts`（8.0 KB）
- `mapServerState(srv)` 返回部分 `AppState`：humans / companions / conversations / messages / memories / reminders / moments / activeConversationId / monthlyRmb。
- 消息文本按 `kind` 降级：image `[图片]`、voice `[语音]`、sticker `[表情]`、file `[文件] 名字`、location `[位置]`、`recalled` → `（已撤回）`；usage 映射成 `{inputTokens,outputTokens,totalTokens,estimatedRmb}`。
- 记忆卡：`category` 取 `m.key`（命中 身份/偏好/在做的事/关系/健康/忌讳），`privacy` 由 `m.scope`（private/group/public），`content` 取 `m.value`。
- **演示残留必须一起清**：`monthlyTokens: 0`、`auditLogs: []`、`pendingInvites: []`，否则界面显示 seed 里的 18,420 tok 与 3 条假审核记录。

### 35.4 仓库 `useAistarStore.ts`（22.4 KB）
- 新增动作：`HYDRATE{patch}`、`UPSERT_MESSAGE{conversationId,message}`。
- `HYDRATE` **整份替换**（只保留 `theme`/`activeNav`），避免 localStorage 里的演示数据混进来。
- `UPSERT_MESSAGE` 去重：同 id 就更新；否则找 `senderType===human && content 相同 && id 以 msg- 开头` 的乐观消息替换；都没有才 append，并刷新会话的 `lastActiveAt/subtitle`。
- `dispatch` 包一层：先 `dispatchRaw` 落本地，再按动作类型补一次服务端调用 ——
  `ADD_MESSAGE→/api/send`、`TOGGLE_PIN|TOGGLE_MUTE→/api/conv/pref`、`EDIT_MESSAGE→/api/msg/edit`、`RECALL_MESSAGE→/api/msg/recall`、`TOGGLE_FAVORITE→/api/fav|/api/fav/delete`、`ADD_MEMORIES→/api/memory`（逐条）、`UPDATE_MEMORY→/api/memory`、`DELETE_MEMORY→/api/memory/delete`、`ADD_REMINDER→/api/remind`、`TOGGLE|DELETE_REMINDER→/api/remind/delete`、`ADD_MOMENT→/api/moment`（后 refresh）、`TOGGLE_MOMENT_LIKE→/api/moment/like`、`ADD_MOMENT_COMMENT→/api/moment/comment`。
- 挂载时 `GET /api/state` → HYDRATE；WS 收到 `msg` 对 `msg` 与 `replies[]` 逐个 UPSERT（会话还不认识就 refresh），收到 `memory/proactive/remind` 直接 refresh；`!ready` 渲染「正在进来…」。

### 35.5 登录门与退出
- `App.tsx`：`const [authed,setAuthed]=useState(isReal())`，未登录渲染 `LoginScreen`（登录/注册 tab、账号/密码/昵称、错误行）。
- `NavRail` 用户条右侧加「退出」按钮 → `logout()` 清 token 并回到登录页（实测回登录、token 已清）。
- `ChatWorkspace`：发完消息后 `if (isReal()) return;`，跳过本地假 AI 回复、假审计、假提醒。

### 35.6 目录形态切换
- `03-服务端/public/legacy/` 放老三件套（`index.html`/`app.js`/`style.css`/`sw.js`/`manifest.webmanifest`/`icon.svg`），`index.html` 里的绝对路径改成相对（`./style.css`、`./app.js`、`./manifest.webmanifest`、`./icon.svg`）。
- `09-新前端/dist/*` 放到 `03-服务端/public/` 根（`index.html` + `assets/`）；`public/app/`（上一版静态预览）删除。
- `.gitignore` 去掉 `03-服务端/public/app/`（新构建产物进仓库，方便直接部署）。

### 35.7 验收（本地 8850 与线上都对过）
- 本地：`/` 登录 → 注册新号直接进 App（自动带「阿蓝」会话）；发「这是接真后端后的第一条消息」→ `/api/state` 里 `user:这是接真后端后的第一条消息`，随后 `ai:嗯。（演示模式·没配 Key）…` 由 WS 推回并渲染；退出回到登录页。
- 本地：`/legacy/` 200 13,000、`/legacy/style.css` 200 66,206、`/legacy/app.js` 200 130,837；老界面登录后列表 1 条会话正常。
- 线上：`/` 200 1,571、`/legacy/` 200、`/assets/index-en9MrrZE.js` 200 417,779、`/style.css` 404（老路径已下线）、`/app/` 404；`lan` active；`--bg` 计算值 `#080c14`、`body` 背景 `rgb(8,12,20)`。
- 截图：`08-截图/0.7-界面/26-新界面-桌面.png`、`27-新界面-手机.png`、`28-登录-新界面-桌面.png`。

### 35.8 五个坑
1. **密码字段名**：服务端 `body.pwd`/`body.oldPwd`，前端写 `password` 只会得到 400。
2. **`cp -r dist public/app` 会嵌套**：目标目录已存在时变成 `public/app/dist`，页面还加载旧 hash → 先 `rm -rf` 再 `cp -r`。
3. **CSS 变量必须用本项目的名字**：`09-新前端/src/index.css` 只定义 `--bg/--surface-*/--border-hairline/--border-strong/--text-primary/--text-secondary/--text-muted/--accent/--ai-*`；写成老的 `--panel-1/--input/--border-subtle/--text-tertiary` 会「Tailwind 布局在、颜色全丢」——白边黑底、看起来像没加载样式。登录页第一版就是这么翻车的（本地登录页没截过图，上线才暴露）。
4. **`run_code` 外层默认 120 秒**：scp 一个 3 MB 包含握手会超过，程序被 deadline 杀掉但传输没完成 → 给 `run_code` 传 `timeoutMs`（≤600000）。
5. **favicon 404**：AI Studio 产物没有 `link rel=icon`，控制台一直一条 404；`index.html` 加 `<link rel="icon" href="data:," />` 即可。

### 35.9 现在的形态与回滚
- `/` = 新前端（React + Tailwind，真数据）；`/legacy/` = 老三件套（原生 JS，真数据）；`/app/` 已下线。
- 回滚：把 `public/index.html`+`public/assets` 删掉、`public/legacy/*` 搬回 `public/` 根（`sed` 把相对路径改回 `/style.css`、`/app.js`），不用动 `server.mjs`（静态分支本来就支持目录）。
- 服务端这轮**没有改动**，`03-服务端/server.mjs` 仍是 2,293 行 / 120,983 字节。

## 三十六、2026-12-12 新前端补齐第一批：建群 / 群管理 / 转发 / 举报 / 定时

### 36.1 为什么要做这一批
老前端（`03-服务端/public/legacy/*`）有 61 条接口入口，新前端（`09-新前端`）只接上了其中 20 来条。盘一遍差集，**能立刻补且不改服务端的**有五个：建群、群管理（公告/邀请/移出/设群主）、转发、举报、定时发送。这一批只动新前端源码，`server.mjs` 一个字节没改。

### 36.2 建群从「只写本地」改成真调接口
- 原实现：`handleCreateGroup` 只 `dispatch({type:'CREATE_GROUP'})`，本地状态里凭空多一个群，服务端没有——刷新就消失，拉人也拉不进来。
- 现实现：`isReal()` 时 `POST /api/conv/group {title, members}` → `await refresh()` → `dispatch({type:'SELECT_CONVERSATION', conversationId: r.conv.id})` → `setMobileShowChat(true)`；`r.pending.length` 有值就提示「有 N 个 AI 要等主人同意」。非 real（没登录的演示态）保留原来的本地分支。
- **坑**：`selectedGroupAis` 的初值是演示 id（`ai-feng` / `ai-xingchen`），真库里不存在，服务端 `if (db.ais[m])` 全部跳过 → 建出一个只有自己的空群，且没有任何报错。修法：建群按钮 `onClick` 里 `if (isReal()) setSelectedGroupAis([myCompanion.id])`，默认选自己的 AI。

### 36.3 群管理面板
头部在 `activeConv.type === 'group'` 时多一个「群管理」按钮（`title="群管理：公告、邀请、移人"`），打开一个弹窗，四段：
1. **群公告**：`textarea` + 「发布公告」→ `POST /api/conv/announce {convId, text}`（≤500 字，只有群主）。
2. **成员列表**：`memberHumanIds` / `memberCompanionIds` 映射成 `{id,name,isAi,owner}`，AI 显示主人名。
3. **移出**：两段确认（第一次点变「确认移出」，第二次才 `POST /api/conv/kick`）——安卓 WebView 里 `window.confirm` 不存在，不能用原生确认框。
4. **邀请**：候选 = 不在群里的 AI + 人，`POST /api/conv/invite {convId, target}`；被邀请 AI 若 `allowInvite === false` 会变成 `pending` 请求。
- 「设为群主」只在 `!isAi` 且 `iAmGroupAdmin`（`groupConv.creatorId === currentUser.id`）时出现，走 `/api/conv/admin`。

### 36.4 转发与举报
- 消息悬停操作里加两个按钮：转发（`title="转发到别的会话"`，`!msg.recalled` 时出现）、举报（`title="举报这条"`，只在 `msg.senderId !== currentUser.id && !msg.recalled` 时出现）。
- 转发弹窗列 `state.conversations.filter(c => c.id !== activeConv?.id)`，点一条 → `POST /api/msg/forward {fromConv, toConv, msgId}`；服务端把媒体只在本人的文件时一起带，否则文本后加「（附件没有一起转发）」；落库的消息带 `kind` 与 `fwd` 标记。
- 举报弹窗填理由 → `POST /api/report {convId, msgId, reason}` → toast「举报收到了，我们会看」。

### 36.5 定时发送
- 输入栏麦克风右侧加 `CalendarClock` 按钮（`title="定时发送（最多 30 天内）"`），打开时把 `draft` 拷进弹窗，并预填 `now + 10 分钟` 的 `datetime-local` 值（手写 `getFullYear() + '-' + p(month)…` 拼接，不用 `toISOString()`，否则是 UTC）。
- 提交 `POST /api/sched {convId, text, at}`；服务端三道闸：`at > now + 30s`（否则「时间得往后的」）、`< 30 天`、单会话最多 20 条。

### 36.6 契约补齐：`/api/state` 里的群字段
`mapState.ts` 原来只映射 `type/title/member*`，群主与公告全丢了，于是「我是不是群主」永远为假。这一批加四个字段：
```
adminId: c.admin ? String(c.admin) : undefined,
creatorId: c.creatorId ? String(c.creatorId) : undefined,
announceText: c.announce && c.announce.text ? String(c.announce.text) : '',
aiModes: c.aiMode ? { ...c.aiMode } : {},
```
`types/aistar.ts` 的 `Conversation` 同步加 `adminId?/creatorId?/announceText?/aiModes?`。

### 36.7 验收记录（本地 8860 + headless Chrome CDP）
- 接口层（`_tmp/probeF2.mjs`）：`group 200`（members 2）、`announce 200`、`forward 200`（dm 里出现 `text:"这条要被转发"` 且带 `fwd` 字段）、`report 200 reports 1`、`sched 200`、`sched` 太近 `400 时间得往后的`、重复邀请 `400 它已经在这里了`、`kick 200`。
- 界面层（`_tmp/uiF4.mjs` / `uiF5.mjs` / `uiF6.mjs` / `uiF7.mjs`）：群管理弹窗文案齐（「群公告（只有群主能改）」「成员 2」「邀请进群」）；定时弹窗预填 `2026-12-12T22:17`；转发按钮点击 → 弹窗「转发到」→ 点「阿蓝私聊」→ toast「转发过去了」；举报在 AI 消息上出现 1 个按钮、填理由后「提交举报」可点 → toast「举报收到了」；建群按钮默认勾选自己的 AI，提交后服务端出现 `界面建群自检`（members 2）。

### 36.8 两个测试坑（写下来省下次）
1. **注册限流会绊住探针**：`/api/register` 是 `rlHit('reg:'+ip, 5, 600000)`，连跑 5 个探针脚本后第 6 次返回 429，`token` 为 `undefined`，后面的 `ais[0].id` 直接 `TypeError`。要反复起账号时先 `POST /api/login` 复用老账号，或清 `_tmp` 副本的 `db.sessions`。
2. **React 受控输入要用原生 setter**：`a.value = 'x'` 只改 DOM 不改 state，「提交举报」一直是 `disabled: true`；必须 `Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set.call(a,'x')` + `dispatchEvent(new Event('input',{bubbles:true}))`。

### 36.9 上线（2026-12-12 22:09，纯静态）
- 构建：`npx tsc --noEmit` 干净 → `npx vite build --base=./` → `dist/index.html 1,571`、`dist/assets/index-CzLE5wpB.css 43,376`、`dist/assets/index-DBYw8j7v.js 434,688`。
- 发布：`rm -rf 03-服务端/public/assets 03-服务端/public/index.html` → `cp -r 09-新前端/dist/. public/` → `tar czf _deploy.tgz public/index.html public/assets`（2,910,038 字节）→ `scp -i 05-工具/ssh/lan_deploy` → `ssh … "cd /opt/lan && tar xzf /tmp/lan-f2.tgz"`；顺手删掉服务端上两个旧 hash 的产物。
- 线上：`/` 200 1,571、`/assets/index-DBYw8j7v.js` 200 434,688、`/assets/index-CzLE5wpB.css` 200 43,376、`/legacy/` 200 13,000，`systemctl is-active lan`=active。**纯静态不 restart。**
- 回滚：把上一版 `public/index.html` + `public/assets` 传回去即可；`server.mjs` 未动。

### 36.10 这一批之后还缺什么
新前端仍没有入口的能力（下一步第二批）：角色卡商店与档案卡（`/api/cards*`、`/api/ai/card`、`/api/ai/cover`）、好友请求（`/api/friend`、`/api/lookup`、`/api/requests/decide`）、钱包与兑换（`/api/wallet`、`/api/redeem`、`/api/order*`）、语音与视频通话（`/ws` 的 `sig` 帧，旧前端 `CALL.mode/mediaFor/callMode` 可参照；`real.ts` 的 `wsRawSend` 现在是空实现，要先补）、画图（`/api/draw`）、主题（`/api/theme`，但两套前端主题 id 不同，暂不做）。

## 三十七、2026-12-12 新前端补齐第二批：好友 / 钱包 / 角色卡 / 画图 / 通话（已上线）

### 37.1 起因
第一批（建群/群管理/转发/举报/定时）上线后，新前端仍缺 `/legacy/` 才有的六块能力：角色卡、好友请求、钱包与兑换、通话、画图、主题。这一批把前五块接上，主题留到以后（两套前端主题 id 不同，写进 `/api/theme` 会互相覆盖）。

### 37.2 角色卡商店与档案卡
- `ContactsView.tsx` 标题行加「角色卡商店」按钮 → `GET /api/cards` 列卡（澜 / 风 / 沈知意），点卡 `GET /api/cards?id=k_shen` 取详情（`coverId/en/name/role/age/height/tags/story/persona/call/opener`），「装到我的 AI 上」→ `POST /api/cards/install {id}` → `refresh()`。
- 装完的现象：左侧「我的专属 AI」的名字、口头禅、说话风格全换成卡上的，配额 `余 30/30` 不变、记忆不动、Key 不动（服务端 note：「装好了。记忆和 Key 都还是你自己的。」）。

### 37.3 好友请求
- 「加好友」按钮 → 手机号输入 → `GET /api/lookup?phone=` 找人 → `POST /api/friend {uid}` → `refresh()`；「好友（N）」名单来自 `state.friends`（`mapState` 新映射）。
- 请求卡「等主人点头（N）」来自 `state.friendRequests`（`mapState` 过滤 `status==='pending'`，名字取 `srv.ais[r.aiId]` / `srv.users[r.fromUid]`）；批准/拒绝打 `POST /api/requests/decide {id,accept}`。
- 服务端契约：`POST /api/conv/dm` 的 body 字段是 **`aiId`**（不是 `target`）；AI 的 `allowDm !== true` 时返回 `{pending, needApprove:true}`，**不建会话** —— 这才是「等主人点头」的数据来源。

### 37.4 钱包与会员（`components/account/WalletModal.tsx`，新文件）
- `NavRail` 用户条加「额度」按钮，**只在导航栏展开时出现**（`expanded &&`，收起状态和「退出」一样藏起来）。
- 打开即 `GET /api/wallet`：余额、会员到期、套餐、流水；买套餐 `POST /api/order {planId}` → `{order,qr,note}` 渲染二维码 →「我付好了」`POST /api/order/claim` + `POST /api/order/check` 读 `paid/note`；兑换码 `POST /api/redeem {code}`。
- 底部两行状态也来自服务端：`pay.online`（支付通道未接）与 `draw.ready`（画图 Key 未配）。

### 37.5 画图
- 输入栏加「让 AI 画一张（按张扣额度）」按钮 → 弹窗 textarea（placeholder「要画什么？比如：夜里亮着灯的便利店门口，一个人站着」）→ `POST /api/draw {convId,prompt}`。
- 没配 Key 时服务端 400「绘图服务还没配 Key（管理端填绘图 Key 后可用）」，错误**显示在弹窗里**而不是 toast。

### 37.6 通话（`components/chat/CallOverlay.tsx`，新文件 332 行）
- 从 `public/legacy/app.js:2588-2750` 的 `CALL` 状态机移植成 React：模块级 `startListener` + `export function requestCall(req)`；`RTC_CFG` 两个 Google STUN；`mediaFor(mode)` 语音只取音轨、视频失败降级纯音频。
- 信令走 `/ws` 的 `sig` 帧：`{kind:'invite'|'answer'|'ice'|'reject'|'busy'|'hangup', ...}`，服务端 `server.mjs:101-106` 只做点对点转发、不落库。`services/real.ts` 里 `wsRawSend` 原本是空实现，本批补成真发（`activeSock.send(JSON.stringify(payload))`），并加 `onWsEvent(fn)` 订阅集合：`connectWs` 收到帧时同时喂给 store 与通话层。
- UI：来电卡（拒绝/接听）、全屏通话（远端 `video` + 本地小窗、语音模式显示头像圆）、静音与挂断（红色圆按钮 `title="挂断"`）、错误气泡。
- 群聊里点「语音/视频通话」取 `memberHumanIds` 里除自己外的第一个人；多于一个只打给第一个并提示「群聊里先只打给「X」」。
- **仍然没有 TURN 中继**，只在 UDP 可直连时通；真机双端未验。

### 37.7 类型与状态层
- `types/aistar.ts`：新增 `FriendRequest {id, kind:'dm'|'invite', aiId, aiName, fromName, convTitle?, status}`；`AppState` 加 `friends: string[]`、`friendRequests: FriendRequest[]`。
- `mapState.ts`：`SrvState` 加 `requests?: any[]`，映射 `friends` 与 `friendRequests`；`data/seed.ts` 的 `INITIAL_STATE` 补两个空数组（否则演示模式直接白屏）。
- 踩坑：`ContactsView` 里已有一个 `flash()`（`setNotice((curr)=>curr===msg?null:curr)`），我又写了一个同名函数 → TS2451 重复声明、构建失败；直接复用原有的。

### 37.8 验收（本地 8861 副本 + headless Chrome 9334）
- 接口层：`/api/cards` 三张卡、`/api/cards?id=k_shen` 详情字段齐、`/api/cards/install` 200、`/api/lookup?phone=13900000009` 200、`/api/friend` 200（好友 1 → 2）、`/api/conv/dm {aiId:'ai_lan'}` 返回 `{pending,needApprove:true}`、`/api/requests/decide {accept:true}` 200、`/api/wallet` 200（余额 ¥3、两套餐、`pay.online:false`）、`/api/draw` 400「绘图服务还没配 Key」、错 conv 403「你不在这个会话里」。
- 界面层（截图 `08-截图/0.7-界面/32..36`）：角色卡商店 → 沈知意详情（年龄 21 岁 / 身高 168cm / 清冷·懒散·口是心非 / 故事段）→ 装卡后「我的专属 AI」变成沈知意；加好友弹窗输 13900000009 → 找找看 → 加为好友 → 好友（2）；「等主人点头（1）阿岚 想跟「沈知意」私聊」→ 批准 → 请求带消失；额度弹窗 ¥3.00 / 未开通 / 月卡 ¥19 / 年卡 ¥168 / 兑换码框 / 「支付通道还没接通」；画图弹窗提交后当场显示没配 Key；通话点「视频通话」出现「阿岚 · 等待对方接听…」+ 本地预览（headless 假设备是绿色块）+ 挂断按钮。
- 两个测试坑：① `document.querySelectorAll('button')` 里第一个含「沈知意」的是左侧联系人行，点它只会切换选中、不会打开卡片详情 —— 要点弹窗内的按钮必须先 `document.querySelector('div[class*="z-[80]"]')` 再在它里面找；② headless 下 `body.innerText` 查不到「挂断」不代表覆盖层没渲染（截图为真相）。

### 37.9 上线（2026-12-12 22:19，纯静态）
- 构建：`npx tsc --noEmit` 干净 → `npx vite build --base=./` → `dist/index.html 1,571`、`dist/assets/index-eEHTo1oE.css 46,167`、`dist/assets/index-DHoYpOEw.js 464,222`。
- 发布：同第一批的 tar 三步；服务端顺手删旧 hash `index-DBYw8j7v.js`、`index-CzLE5wpB.css`。**`server.mjs` 一个字节未改（仍 121,192），纯静态不 restart。**
- 线上：`/` 200 1,571、`/assets/index-DHoYpOEw.js` 200 464,222、`/assets/index-eEHTo1oE.css` 200 46,167、`/legacy/` 200 13,000、`/api/cards` 无 token 401，`lan` active。


---

## 三十八、2026-12-13 启动器默认改成真·安卓（一档到位）

### 38.1 起因
用户 m13785：「我不是让做成安卓启动器吗」。查证：`05-工具/aistar.bat` v2.2 三个模式里，`DEFAULT_MODE` 是 `phone_web`（Edge/Chrome `--app` 开 420×900 手机窗，里面是线上网页），只有 `emu_web` / `apk` 才真的拉起 Android 模拟器。界面上手机宽度的按钮写着「安卓启动器」，于是「安卓启动器」点开来却是浏览器窗口 —— 名不副实。

### 38.2 改了什么
- `05-工具/aistar.bat`：`set "DEFAULT_MODE=emu_web"`（原 `phone_web`）。双击/快捷方式 → `ensure_emulator`（`emulator.exe -avd test34 -gpu swiftshader_indirect -no-snapshot -no-boot-anim`）→ `adb wait-for-device` → 轮询 `sys.boot_completed`（最多 45 次 × 3s）→ `adb reverse tcp:3000` → `adb shell am start -a android.intent.action.VIEW -d "%WEB_URL%"`。
- 兜底：`:noadb` / `:noemu` 由「`pause` + `exit /b 1`」改成 `goto launch_phone_web` —— 找不到 adb/emulator 时自动退回手机窗，不会停在黑框等按键。
- `05-工具/aistar.bat.example`（入库模板，`43.143.76.76` 已换成 `<your-server>`）：同样两处改动（8614 → 8676 字节，CRLF 保持）。
- `09-新前端/src/utils/launcherGenerator.ts`：`DEFAULT_LAUNCHER_CONFIG.mode` `'phone_web'` → `'emu_web'`；生成模板里的 `:noadb` / `:noemu` 同步改成回退手机窗（第 248/254 行那两段）。
- `09-新前端/src/components/desktop/DesktopLauncherModal.tsx`：模式按钮顺序改成 `模拟器开新版 / 新版手机窗 / 本地旧 APK`（默认那档排第一），`emu_web` 的说明改成「默认就是这一档（真安卓启动器）… 找不到 adb/emulator 时会自动退回新版手机窗」。

### 38.3 仍然保留的逃生口
- `aistar.bat phone`（等价 `web`）：强制走手机窗，不想等模拟器开机时用。
- `aistar.bat emu`：显式模拟器（现在与默认一致）。
- `aistar.bat apk`：模拟器 + 装 `07-分发` 里的本地 APK（界面是旧编译版）。
- 本机 SDK 与 AVD 实测存在：`C:\Users\LBH\tools\android\sdk\platform-tools\adb.exe`、`…\emulator\emulator.exe`、`C:\Users\LBH\.android\avd\test34.avd`，所以默认档不会落进兜底。

### 38.4 上线
纯前端产物变化（生成器逻辑在浏览器里）：`npx tsc --noEmit` 干净 → `npx vite build --base=./` → `dist/assets/index-IYkMfhhg.js 464,900`（css 未变，仍是 `index-eEHTo1oE.css 46,167`）→ scp `/tmp/lan-f4.tgz` → `tar xzf` 到 `/opt/lan`；线上 `/` 200 1,571、js 200 464,900、css 200 46,167，`lan` active（纯静态不 restart）。

### 38.5 坑
删旧 hash 文件时**不能顺手删掉与旧 hash 同名的新文件**：这次 css 的 hash 恰好与上一版相同（`index-eEHTo1oE.css`），`rm -f public/assets/index-DBYw8j7v.js public/assets/index-eEHTo1oE.css` 把刚解出来的新 css 也删了，页面白屏 —— 重新 `tar xzf` 才恢复。规矩：先 `ls` 新产物再决定删哪些，或干脆只删 `grep -v` 掉 index.html 里还引用的那些。


### 38.6 真机验证（模拟器里真的打开了吗）
用默认档跑了一遍 `aistar.bat`（后台 job），日志三段齐：`[1/3] Starting Android emulator test34` → `[2/3] Waiting for Android boot completion` → `[3/3] Opening NEW AIStar UI inside Android Emulator` → `Done.`；`adb devices` 出现 `emulator-5554 device`、`sys.boot_completed=1`。但第一次落地是 **Chrome 的「Welcome to Chrome」首启页**（`FirstRunActivity`），根本没到 AI 星球 —— 等于「启动器成功打开了浏览器，用户看到的却是欢迎语」。顺带还踩到第二个：`https://43.143.76.76:80/` 在模拟器里报 `NET::ERR_CERT_AUTHORITY_INVALID`（自签证书；桌面浏览器是手动接受过的，模拟器没接受过）。

两处修好后才算通：
- **免掉首启页**：`am start` 之前先
  `"%ADB%" shell "echo '_ --disable-fre --no-default-browser-check --no-first-run' > /data/local/tmp/chrome-command-line"`、
  `"%ADB%" shell am set-debug-app --persistent com.android.chrome`、
  `"%ADB%" shell am force-stop com.android.chrome`。
  实测 `mCurrentFocus` 从 `…firstrun.FirstRunActivity` 变成 `…ChromeTabbedActivity`。
- **模拟器里走 http**：新增 `EMU_URL`，只在 `:launch_emu_web` 里派生 —— `https://` 前缀改写成 `http://`、结尾 `:80/` 去掉，`am start` 用 `%EMU_URL%`。桌面手机窗继续用 `%WEB_URL%`（https），不受影响。服务端 80 端口本来就 http/https 双吃，所以 http 一样能连。
- 最终截图：模拟器 1080×2340 里 AI 星球登录页正常渲染（「AI 星球 / 你的 AI，有自己的位置 / 登录 / 注册 / 账号 / 密码」）。Chrome 顶部那条「No internet connection」是 Chrome 连不上 Google 连通性检查的横幅，页面本身已加载成功。
- 重新构建上线：`dist/assets/index-IYkMfhhg.js 464,900`、`index-eEHTo1oE.css 46,167`（css 未变）；`/tmp/lan-f5.tgz` → `/opt/lan`；线上 `/` 200 1,571、js 200 464,900、css 200 46,167，`lan` active。本次只删旧 `index-IYkMfhhg.js`，不再动 css（38.5 那个坑的规矩）。

## 三十九、2026-12-13 启动器默认改成「装 APK」：双击就是真 App（已上线）

### 39.1 这一版要解决的问题
用户看到模拟器里是 **Chrome 在开一个网址**（有地址栏），而且 App 里还挂着「安卓启动器」按钮，直接说：「我不是让做成安卓启动器吗」「但我的做是应用呀……应用里甚至有个网页链接，我做的是应用」。所以交付物是 **App**（`com.lan.chat` 这个壳），不是浏览器里的网页。

### 39.2 改了什么
- `05-工具/aistar.bat` 与 `aistar.bat.example`：`set "DEFAULT_MODE=emu_web"` → `apk`；头注释把 `apk` 标成 `(DEFAULT)`；步骤号统一成 `[1/4]…[4/4]`（原来 `ensure_emulator` 里是 `[1/3]`，和 apk 分支的 `[3/4]` 混着用）。
- `09-新前端/src/utils/launcherGenerator.ts`：网页里生成脚本时默认 `mode: 'apk'`。
- `09-新前端/src/components/desktop/DesktopLauncherModal.tsx`：三档重排成「装成 App（默认）」/「模拟器开网页」/「电脑手机窗」，说明按新口径重写（emu_web 那档明说「会看到地址栏，不是 App 的样子」）。
- **App 内不再出现启动器入口**：新增 `09-新前端/src/utils/appShell.ts`
  `export function isAppShell(): boolean { … return /;\s*wv\)/i.test(ua) || /AIStarApp/i.test(ua); }`；
  `App.tsx` 里 `const openLauncher = isAppShell() ? undefined : () => setLauncherOpen(true);`，四处 `onOpenLauncher` 全换成 `openLauncher`。
- 连带把 `CommandPalette.tsx` 的 `onOpenLauncher` 改成可选、把 `tool-launcher` 那条命令用 `if (onOpenLauncher)` 包住；`NavRail.tsx` 的启动器按钮包成 `{onOpenLauncher && (…)}`。否则 `openLauncher` 可能是 `undefined`，`tsc` 直接 TS2322 挡住构建。

### 39.3 为什么装一次就够
APK 是壳：`MainActivity` 只做一件事 —— WebView `loadUrl(BASE)`，`BASE = "https://<your-server>:80/"`。界面永远来自服务器上的新前端，所以 **改前端不用重打 APK**；只有改壳（URL、权限、truststore）才需要重新打包。

### 39.4 实测（这条链路是真跑通的）
- `cmd //c aistar.bat`（后台跑，冷启 40–90s）输出：
  `[1/4] Device already online: emulator-5554` → `[3/4] Installing latest local APK: AI星球-0.7.apk` → `[4/4] Opening com.lan.chat/.MainActivity ...` → `Done.`
- `adb shell "dumpsys window | grep mCurrentFocus"` = `com.lan.chat/com.lan.chat.MainActivity`（不是 Chrome）。
- 壳里登录页正常；现注册 `appcheck13/secret9` 能进到消息页；密码框里 `input keyevent 66`（回车）能提交，对应 `LoginScreen.tsx:82` 的 `onKeyDown`。
- 进消息页后头部只剩「调色板 + 建群」，**没有「安卓启动器」按钮**（截图 `08-截图/0.7-界面/37-App内-不再有启动器入口.png`）；同一份前端用浏览器打开仍然有那个入口。

### 39.5 上线
`npx tsc --noEmit` 干净 → `npx vite build --base=./` → `dist/assets/index-B5aLl3YM.js 464.96 kB`、`index-eEHTo1oE.css 46.16 kB`（css 未变）→ `tar czf _deploy.tgz public/index.html public/assets` → `/tmp/lan-f6.tgz` → `/opt/lan`，删旧 `index-IYkMfhhg.js`。线上 `/` 200 1,571、js 200 464,963、css 200 46,167、`/legacy/` 200 13,000，`lan` active。纯静态，不 restart。

### 39.6 三个坑
1. WebView 的 UA 里带 `; wv)`，`isAppShell()` 就靠它（外加自定义 `AIStarApp` 标记）；不要在壳里用「有没有地址栏」这种视觉判断。
2. 把 `onOpenLauncher` 变成「可能 undefined」会连锁三处类型：`CommandPalette`（必填 → 可选 + 包 item）、`NavRail`（`{cond && …}` 包按钮）、`ChatWorkspace`/`ArchitectureBlueprintView`（本来就是 `onOpenLauncher &&`，不用改）。
3. 生产库的 `13800000001 / 000001` 现在已经登不进去（`{"error":"账号或密码不对"}`）；要在模拟器里验登录就现注册一个（`/api/register` 限流 5 次/10 分钟）。另外 WebView 里按过 ESC（`input keyevent 111`）之后那次页面的点击会失灵（截图逐字节不变），`am force-stop` 重开即恢复 —— 要收键盘就点空白处或用回车提交。


## 四十、2026-12-13 修「每次开 App 都要重登」+「点架构整块黑屏」（已上线）

### 40.1 用户报的两件事
- 用户原话（m14179）：「架构一点开始这样的。修改每次开启都要登录的问题，同一账号一个月内开启应用都不用重登，超过一个月未登录则要重新登录」，附一张模拟器整块黑的截图。
- 需求口径：同一账号 30 天内有开过就不用再登；超过 30 天没登录才要求重新登录。

### 40.2 黑屏的真因：HYDRATE 把 validationChecklist 冲掉
- `store/useAistarStore.ts` 的 HYDRATE 原来是 `return { ...action.patch, theme, activeNav } as AppState;` —— 整份替换。
- `services/mapState.ts` 不产出 `validationChecklist`，于是第一次 `/api/state` 成功后 `state.validationChecklist === undefined`；
- 点「架构」→ `ArchitectureBlueprintView.tsx:98` 的 `state.validationChecklist.filter(...)` 抛 TypeError → React 卸载整棵树 → 整块黑（安卓 WebView 里连报错都看不到）。
- 修法：`return { ...state, ...action.patch, theme: state.theme, activeNav: state.activeNav }`，用旧 state 兜住 patch 里没有的字段。
- 另加 `src/components/common/ErrorBoundary.tsx`（错误边界：显示「这个页面出了点问题」+ 错误文本 + 「重新打开」按钮），并在 `App.tsx` 里包住 `<AistarShell />`，以后单页崩了不会带黑全屏。

### 40.3 每次都要登录的真因：WebView 的 localStorage 没落盘
- 设备实测（发布包关着远程调试，只能靠 `evaluateJavascript` + `Log.i` 取证）：页面 origin 是 `https://43.143.76.76:80`，`localStorage.length` 只有 1（就 `aistar_frontend_v2_state`），`localStorage.getItem('aistar_token')` 为 null；同一时刻 `curl -H "authorization: Bearer <刚存的 token>" /api/state` 返回 200 —— 服务端认这个 token，是客户端读不到。
- 而 `app_webview/Default/Local Storage/leveldb` 里确实写进过 `aistar_token`；`am force-stop` 之后重启就读不到了（进程被杀时没 flush）。
- 前端 `refresh()` 拿到 401 会 `clearAuth()`，于是"永久"落到登录页 —— 每次开都要重登。
- 修法（双保险）：安卓壳注入 JS 桥 `window.AIStarNative`（`MainActivity.AuthBridge`：`getToken/getName/saveAuth/clearAuth`，落到 `SharedPreferences` 文件 `aistar_auth`），`services/real.ts` 的 `getToken/getName/setAuth/clearAuth` 同时读写两份：localStorage 优先，读不到就回落原生并回写 localStorage。
- 顺带修好 `syncPush()` 读的键名：原来读 `aistar.tok`（老前端的键），新前端是 `aistar_token` —— 前台推送服务因此从来没起来过；现在两个都读，还读不到就用原生那份。

### 40.4 服务端不用改
- `03-服务端/server.mjs:50` `SESSION_TTL_DAYS` 默认 30 天，`sessGet()` 每次校验都把 `ts` 刷成当前时间 —— 本来就是"30 天不活动才过期"的滑动窗口，符合用户口径。`server.mjs` 一个字节没改。

### 40.5 实测（模拟器 test34，APK 0.8 / versionCode 14）
- 登录 `persist01` → `adb shell cat /data/data/com.lan.chat/shared_prefs/aistar_auth.xml` 出现 `token=0cca1bfb-…`、`name=persist01`；
- `am force-stop com.lan.chat` → `am start -n com.lan.chat/.MainActivity` → 直接进消息列表，**没有再要求登录**（`08-截图/0.7-界面/38-App-免登录重启.png`）；
- 点「架构」→ 正常渲染「aistar 架构重构与产品评估」与对照表（`08-截图/0.7-界面/39-App-架构不黑屏.png`），不再黑屏。

### 40.6 上线与产物
- 前端：`npx tsc --noEmit` 干净 → `npx vite build --base=./` → `dist/index.html 1.57 kB`、`dist/assets/index-BZHcQNqq.css 47,483`、`dist/assets/index-B6rPHApN.js 466,076`；scp `/tmp/lan-f7.tgz` 到 `/opt/lan` 解开，删旧 `index-eEHTo1oE.css` / `index-B5aLl3YM.js`；线上 `/` 200、两个 assets 200、`/legacy/` 200（纯静态，不 restart）。
- APK：`bash 05-工具/build-apk.sh 0.8 14`（构建时把 `<your-server>` 临时替换成真实地址，仓库里保持占位符）→ `07-分发/AI星球-0.8.apk` 与 `04-安卓/out/AI星球-0.8.apk` 都是 **333,237 字节**，签名证书 SHA-256 `2d761767…c8320f`（与 0.7 同证书，能覆盖安装）。
- 四个坑：① 这台机器的 git-bash 里没有 `sha256sum`，算哈希用 `certutil -hashfile` 或 PowerShell `Get-FileHash`；② 发布包 `WebView.setWebContentsDebuggingEnabled(false)`，取证只能靠 `evaluateJavascript` + `Log.i`（`logcat -d -s AIStar`）；③ `versionCode` 必须递增，否则 `INSTALL_FAILED_VERSION_DOWNGRADE`（脚本第二个参数）；④ 改完 `MainActivity` 必须重打 APK，只发前端不会生效。

## 四十一、2026-12-17 开 App 纯黑屏：静态资源 gzip + 强缓存 + APK 0.9 加载看门狗（已上线）

### 41.1 现象
- 用户发来模拟器截图：com.lan.chat 0.8 启动后整屏纯黑，只剩状态栏（`mCurrentFocus=com.lan.chat/.MainActivity`，WebView 底色 #070a12）。
- 强停重开第一次出现壳自带的「连不上服务器 / 重试」页，第二次（网好时）正常进「消息」页，tab 已是「群聊」。

### 41.2 排查结论：服务器没事，是链路抖动 + 资源太大且每次重下
- 服务器：`uptime` 34 天、load 0.00、`lan` active（ActiveEnterTimestamp 2026-12-13 00:52:56，没重启过）、内存剩 3GB。
- 链路（这台机器走 FlClash TUN，curl 源地址 198.18.0.1）：`curl http://43.143.76.76/` 同一分钟内 0.06s / 5.1s / 3.75s / 18.8s 失败 交替；SSH 也一度 `kex_exchange_identification: Connection closed`；网络好时 ping 0% 丢包 33ms。
- 为什么是黑屏而不是「连不上服务器」：主文档（HTML，1.5KB）已在手，但 466KB 的 JS 包下到一半链路卡死 —— WebView 没触发 `onReceivedError`（连接是通的，只是响应挂起），`showOffline()` 不会被调用，页面就一直空着；壳只给了深色底。
- 另一个放大器：`server.mjs` 静态回退原来一律 `cache-control: no-cache` 且没有 gzip/ETag/Last-Modified —— 每次冷启动都要原样重下 465,961 字节 JS。

### 41.3 服务端：静态资源 gzip + 哈希资源强缓存（server.mjs 122,154 字节）
- `import { gzipSync } from 'node:zlib';` + `const gzCache = new Map();`（按 file + mtimeMs + size 缓存压缩结果）。
- 静态回退块：带哈希的 `/assets/*` 发 `cache-control: public, max-age=31536000, immutable`，其余 `no-cache`；文本类且请求头带 gzip 且 >1024 字节 → `gzipSync(level 6)` + `content-encoding: gzip` + `vary: Accept-Encoding` + `content-length`；否则原样 + `content-length`。
- 实测（本地 8871 + 线上）：JS 465,961 → **131,799**（-72%）；CSS 47,483 → 8,951；HTML 1,571 → 905（HTML 仍 `no-cache`）；不带 `Accept-Encoding` 的客户端拿原样 465,961。
- 线上 `http://` 与 `https://…:80` 都验过 200 + gzip + `/assets/*` immutable。
- 部署：scp `server.mjs` → 线上备份 `/opt/lan/server.mjs.bak-gz` → 覆盖 → `sudo systemctl restart lan` → active。

### 41.4 安卓壳：20 秒加载看门狗（APK 0.9，versionCode 15）
- `04-安卓/java/com/lan/chat/MainActivity.java` 新增字段 `pageLoaded` / `watchDog` / `loadTimeout`：`loadTimeout` 20 秒后若还没加载完就 `showOffline()`。
- `WebViewClient` 新增 `onPageStarted`（`pageLoaded=false`、`postDelayed(loadTimeout,20000)`）与 `onPageFinished`（`pageLoaded=true`、取消定时）；`showOffline()` 开头先 `pageLoaded=true` + 取消定时（防止离线页自己的 data URL 又被计时）。
- 效果：链路挂起时最多 20 秒就切到「连不上服务器 / 重试」，不再无限黑屏；网络正常时 onPageFinished 立刻取消，行为不变。
- 构建：临时把 `MainActivity.java` / `PushService.java` 的 `<your-server>` 换成 43.143.76.76 → `bash 05-工具/build-apk.sh 0.9 15` → `04-安卓/out/AI星球-0.9.apk` 333,237 字节 → 拷到 `07-分发/AI星球-0.9.apk` → 换回 `<your-server>`（仓库保持占位符）。
- 验证：`aapt2 dump badging` versionCode 15 / versionName 0.9；classes.dex 含 `watchDog`/`loadTimeout`；`adb install -r` Success；`dumpsys package` versionName=0.9；拉起 12 秒后截图是「消息」页（阿蓝会话，登录态保留，tab 群聊）。启动器按 mtime 取 `07-分发` 最新 APK，会装 0.9。

### 41.5 顺带记录
- 模拟器 `adb root` 可用（userdebug 镜像），能直接看 `/data/user/0/com.lan.chat/cache/WebView/Default/HTTP Cache/Cache_Data`（里面确实有 467KB 的 bundle 缓存条目），也能证实 WebView 启动时的 `simple_backend_impl ... cache directory inaccessible` 只是一过性报错。
- 黑屏排查顺序：`adb shell dumpsys window | grep mCurrentFocus` 看前台 → `screencap` 看画面 → `curl -o /dev/null -w` 量链路 → ssh `uptime/systemctl is-active lan` 看服务器。
