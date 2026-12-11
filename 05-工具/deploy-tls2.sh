#!/bin/bash
set -e
cd /opt/lan
tar xzf /tmp/lanT2.tgz
chown ubuntu:ubuntu server.mjs
node --check server.mjs && echo syntax_ok
systemctl restart lan
sleep 2
systemctl is-active lan
journalctl -u lan -n 4 --no-pager | tail -4
echo "== cert =="
curl -sk -o /tmp/c.pem -w 'cert_http=%{http_code} bytes=%{size_download}\n' https://127.0.0.1:8443/aistar-cert.pem
curl -sk https://127.0.0.1:8443/aistar-cert.pem | head -1
echo "== https 登录 =="
curl -sk -X POST -H 'content-type: application/json' -d '{"phone":"13800000001","code":"123456","invite":"lan-2026"}' https://127.0.0.1:8443/api/login | sed 's/"token":"[^"]*"/"token":"..."/'
echo
echo "== https 根页面 =="
curl -sk -o /dev/null -w 'root_http=%{http_code} bytes=%{size_download}\n' https://127.0.0.1:8443/
echo "== http 仍可用 =="
curl -s -o /dev/null -w 'http80=%{http_code}\n' http://127.0.0.1/
