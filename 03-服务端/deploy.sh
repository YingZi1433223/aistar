#!/usr/bin/env bash
set -euo pipefail
echo "== node =="
if ! command -v node >/dev/null 2>&1; then
  sudo apt-get update -qq
  sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq nodejs
fi
node -v
sudo mkdir -p /opt/lan
sudo rm -rf /opt/lan/*
sudo tar -xzf /tmp/lan-app.tgz -C /opt/lan
sudo chown -R ubuntu:ubuntu /opt/lan
sudo tee /etc/systemd/system/lan.service >/dev/null <<UNIT
[Unit]
Description=lan demo (tunnel only)
After=network.target
[Service]
User=ubuntu
WorkingDirectory=/opt/lan
Environment=PORT=8787
Environment=HOST=127.0.0.1
ExecStart=/usr/bin/node /opt/lan/server.mjs
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --now lan >/dev/null 2>&1 || sudo systemctl restart lan
sleep 2
echo "== status =="
systemctl is-active lan || true
echo "== http =="
curl -s -o /dev/null -w 'ROOT_HTTP=%{http_code}\n' http://127.0.0.1:8787/
curl -s -X POST -H 'Content-Type: application/json' -d '{"phone":"13800000001","code":"123456"}' http://127.0.0.1:8787/api/login | head -c 200
echo
echo "== listening =="
ss -ltnp 2>/dev/null | grep 8787 || true