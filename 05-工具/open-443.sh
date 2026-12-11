#!/bin/bash
# 在海星服务器上执行（需要 sudo）：让 https://<your-server>/ （默认 443）可用
# 原理：server.mjs 已经在 80 端口同时接 http 和 https（net 嗅探首字节 0x16 分流），
#      这里把外部 443 透明转发到本机 80，就不用改代码、不用重新部署。
# 用法：sudo bash open-443.sh
set -e

IPT=$(command -v iptables || echo /usr/sbin/iptables)

echo "== 1. 当前 80 端口双协议监听确认 =="
ss -ltn | grep -E ':80 |:443 ' || true
curl -sk -o /dev/null -w 'local https:80 -> %{http_code}\n' https://127.0.0.1:80/ || true

echo "== 2. 加 443 -> 80 转发 =="
if $IPT -t nat -C PREROUTING -p tcp --dport 443 -j REDIRECT --to-ports 80 2>/dev/null; then
  echo "规则已存在，跳过"
else
  $IPT -t nat -A PREROUTING -p tcp --dport 443 -j REDIRECT --to-ports 80
  echo "已添加"
fi
$IPT -t nat -L PREROUTING -n -v | grep 443 || true

echo "== 3. 写开机自愈 unit =="
cat > /etc/systemd/system/lan-443-redirect.service <<EOF
[Unit]
Description=lan: redirect tcp/443 to tcp/80 (http+https dual listener)
After=network-online.target
Wants=network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/bin/sh -c '$IPT -t nat -C PREROUTING -p tcp --dport 443 -j REDIRECT --to-ports 80 || $IPT -t nat -A PREROUTING -p tcp --dport 443 -j REDIRECT --to-ports 80'

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable --now lan-443-redirect.service
systemctl is-active lan-443-redirect.service

echo "== 4. 本机自测 =="
curl -sk -o /dev/null -w 'local https:443 -> %{http_code}\n' https://127.0.0.1/ || true
curl -sk https://127.0.0.1/ | head -c 60; echo

echo
echo "本机若是 200，机器侧就齐了。剩下唯一一步在云控制台："
echo "  腾讯云 Lighthouse -> 实例 -> 防火墙 -> 添加规则：TCP 443，来源 0.0.0.0/0，允许"
echo "（现在 443 从外网是超时=被丢弃，说明防火墙没放行；8443 当初也是因为这个打不开）"
