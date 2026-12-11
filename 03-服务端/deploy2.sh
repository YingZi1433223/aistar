#!/usr/bin/env bash
set -euo pipefail
sudo tar -xzf /tmp/lan-app.tgz -C /opt/lan
sudo chown -R ubuntu:ubuntu /opt/lan
sudo tee /etc/systemd/system/lan.service >/dev/null <<UNIT
[Unit]
Description=lan demo (invite gate)
After=network.target
[Service]
User=ubuntu
WorkingDirectory=/opt/lan
Environment=PORT=8787
Environment=HOST=0.0.0.0
Environment=INVITE_CODES=lan-2026
ExecStart=/usr/bin/node /opt/lan/server.mjs
Restart=always
RestartSec=3
[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl restart lan
sleep 2
echo "== service: $(systemctl is-active lan) =="
B1='{"phone":"13800000001","code":"123456"}'
B2='{"invite":"lan-2026","phone":"13800000001","code":"123456"}'
curl -s -o /dev/null -w "NO_INVITE=%{http_code}\n" -X POST -H "Content-Type: application/json" -d "$B1" http://127.0.0.1:8787/api/login
curl -s -o /dev/null -w "WITH_INVITE=%{http_code}\n" -X POST -H "Content-Type: application/json" -d "$B2" http://127.0.0.1:8787/api/login
ss -ltn | grep 8787