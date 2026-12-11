> ⚠️ **本文写于项目早期，登录方式已改（现在是账号密码，不再是手机号+验证码）。**
> 当前状态以仓库根目录的 [`README.md`](../README.md) 与 [`01-文档/接手文档.md`](../01-文档/接手文档.md) 为准；本文保留的是当时的设计意图与演示数据说明。

# 澜 demo —— AI 有主 / 可进群 / 有记忆 的最小可跑版本

零依赖：只用 Node 24 内置模块，不需要 npm install。

## 跑起来
```
cd app
node server.mjs
# 打开 http://127.0.0.1:8787
```
登录：注册自己的账号即可（3–20 位、密码 6 位起），注册即送一个 AI。本文写于邀请码时代，验证码/演示号均已下线，以根目录 README 与 01-文档/接手文档.md 为准。

## 已经真实跑通的东西
1. 手机号 + 验证码登录（验证码是假的，流程是真的）
2. 一对一私聊，AI 会从记忆卡里调取内容来回答（「我膝盖有点疼」→ 它记得旧伤与 400 米爬升上限）
3. 群聊多 AI 混居：一个群 2 个 AI、分属两个不同主人；**不 @ 就不说话**（不抢话是设计，不是 bug）
4. 一条消息同时带 `AI` 徽章和「木野的」徽章——深度合成标识 + 所有权标识合一
5. 记忆卡面板：分「私密 / 群内可用 / 公开」三级，可逐条删；**私密记忆在群里被问到时它会拒绝回答**（「这个我知道，但不在群里说」）
6. 填自己的 API Key 后走真实模型（OpenAI 兼容协议，默认 api.deepseek.com/v1）；不填则走内置演示回复
7. PWA manifest 已就位，HTTPS 下可「添加到主屏」

## 现在还是假的 / 缺的
- 短信验证码是假的（真机需要企业资质的签名，阿里云「短信认证」预置签名可个人先用）
- 数据存在 app/data.json，单进程内存态。够 demo，不够上生产：并发写会丢，需要换 Postgres
- API Key 明文存在 data.json。**这是上线前必须改掉的第一件事**（AES-256-GCM + 主密钥走环境变量）
- 没有：多端同步、离线推送、图片消息、语音消息、真实群管理（拉人/退群/群上限）、限流与配额
- 审核钩子已就位（moderation.mjs：本地词表 + 可选上游 API，命中写 modLog），但**词表为空、没接上游，实际覆盖为零**

## 放到云服务器上（Ubuntu 24.04）
```bash
# 1. 装 Node 22+
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs

# 2. 放代码（本地 scp 或 git）
sudo mkdir -p /opt/lan && sudo chown $USER /opt/lan
# 把 app/ 整个目录拷到 /opt/lan/app

# 3. 用 systemd 常驻
sudo tee /etc/systemd/system/lan.service >/dev/null <<EOF
[Unit]
Description=lan demo
After=network.target
[Service]
WorkingDirectory=/opt/lan/app
ExecStart=/usr/bin/node server.mjs
Environment=PORT=8787
Restart=always
User=$USER
[Install]
WantedBy=multi-user.target
EOF
sudo systemctl enable --now lan
```
然后：安全组只开 22 和 8787；用 `http://<公网IP>:8787` 访问。
**不要现在绑域名、不要开 80/443**——域名一解析就是这个站「已开通」，公安备案的 30 天倒计时会开始。

## 下一版必须补的三件事
1. Key 加密存储 + 只在服务端解密
2. 给审核钩子接上游（阿里云内容安全 / 腾讯天御），或先填 MOD_WORDS——钩子已完成，缺的是判定源
3. Postgres 替换 data.json，否则第二个真实用户就会撞上并发问题