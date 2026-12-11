# AI星球 MCP 桥（aistar-mcp）

让 dsh 里能直接读写 AI星球 的记忆、看会话、发消息。走 MCP stdio，不依赖任何第三方包。

## 状态
- 2026-11-25 完成并实测：8 个工具全部跑通（打的是线上 https://<your-server>:80，自签证书用 07-分发/aistar.pem 做 ca）。
- 已挂在 `~/.dsh/profiles/desktop/cordis.patch.yml`（备份：同名 .bak-20261125），dsh 已热加载出 `mcp__aistar__*` 命名空间。
- 2026-12-11 生产库所有旧账号已清空（木野/阿岚/影一），原来的 token 全部失效；用新注册的账号跑 `aistar_login`。
- 2026-12-05 登录态刷新：旧 token 已失效（中间的数据清理/重启清掉了会话），重跑 aistar_login（13800000001）已恢复，whoami 正常。
- 2026-12-05 扩到 **13 个工具**：新增 aistar_wallet / aistar_draw / aistar_cards / aistar_card_install。线上实测 wallet、cards、cards?id 正常；draw 因生产还没配绘图 Key 走 400 提示（预期）；card_install 在本地副本（PORT=8846）上真装「沈知意」验证通过，生产库未改动。

## 工具清单

| 工具 | 干什么 |
| --- | --- |
| aistar_setup | 一次配好：可选改 base / ca，再带 phone + code 登录，回报连上哪、我是谁、AI 与会话数（**第一次用先跑这个**） |
| aistar_login | 手机号 + 验证码（+ 邀请码）登录，token 存 `~/.dsh/aistar/config.json`（0600） |
| aistar_whoami | 我是谁 / 我的 AI（含记忆条数、是否配了 Key）/ 我的会话 |
| aistar_conv_list | 会话列表 + 最后一条消息 |
| aistar_conv_history | 某会话最近 N 条对话 |
| aistar_memory_list | 记忆卡（key / value / scope） |
| aistar_memory_import | 一段对话 → 提炼成记忆卡 → 写入（默认 scope=private，save=false 只预览） |
| aistar_memory_delete | 删一条记忆卡（真删） |
| aistar_send | 以我本人身份往某会话说一句（会触发对方 AI 回复，花的是那个 AI 主人的 Key） |
| aistar_wallet | 钱包：余额（单位就是元）、会员到期、画一张多少钱、官方 Key 是否就绪、订单与流水 |
| aistar_draw | 让 AI 在某会话里画一张（花余额，会员半价），画完直接发到会话 |
| aistar_cards | 官方角色卡商店：不给 id 列全部；给 id 看完整档案（设定/故事/背面） |
| aistar_card_install | 把一张官方卡装到我的 AI 上（改名字/设定/开场白，记忆与 Key 不动） |

## 配置
- `~/.dsh/aistar/config.json`：`{ base, ca, token, phone, uid, aiId }`。
- 环境变量可覆盖：`AISTAR_BASE` / `AISTAR_CA` / `AISTAR_TOKEN`。
- 换服务器或换证书：跑 `aistar_setup` 带上新的 base / ca（只给地址就只改地址），或者删掉 config 重跑 aistar_login。
- 实测输出（2026-11-25）：`aistar_setup` 带 phone/code → 已连上 https://<your-server>:80 / 我是 木野（13800000001）uid u_muye / 我的 AI：肥鱼 [ai_lan] / 会话 2 个；config.json 落盘 token 020a37af-…、base、ca、phone、uid。

## 自测（不经过 dsh）
```
node aistar-mcp.js <<'EOF'
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}
{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"aistar_whoami","arguments":{}}}
EOF
```

## 已知边界
- `aistar_send` 用的是**当前登录用户**的身份，不是 AI 的身份（服务端没有"以 AI 身份发言"的接口）。
- 记忆写入受服务端限制：key ≤ 40 字、value ≤ 300 字、一次提炼最多 12 条；import 文本 ≤ 45000 字。
- 服务端文本审核钩子照常生效：不合规的内容会在 import / send 时被 400 拦掉。
- 没有 token 时所有工具都会提示先跑 aistar_login。
