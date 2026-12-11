#!/bin/bash
set -e
cd /opt/lan
echo "== 1. 证书 =="
mkdir -p /opt/lan/tls
if [ ! -f /opt/lan/tls/cert.pem ]; then
  openssl req -x509 -newkey rsa:2048 -nodes -keyout /opt/lan/tls/key.pem -out /opt/lan/tls/cert.pem -days 3650     -subj "/CN=aistar" -addext "subjectAltName=IP:<your-server>,DNS:localhost" 2>/dev/null
fi
chmod 600 /opt/lan/tls/key.pem
openssl x509 -in /opt/lan/tls/cert.pem -noout -subject -dates
openssl x509 -in /opt/lan/tls/cert.pem -noout -ext subjectAltName | tail -1
echo "== 2. ADMIN_KEY =="
if [ ! -f /opt/lan/admin.key ]; then openssl rand -hex 12 > /opt/lan/admin.key; chmod 600 /opt/lan/admin.key; fi
AK=$(cat /opt/lan/admin.key)
mkdir -p /etc/systemd/system/lan.service.d
cat > /etc/systemd/system/lan.service.d/tls.conf <<EOF
[Service]
Environment=ADMIN_KEY=$AK
Environment=TLS_PORT=8443
Environment=TLS_CERT=/opt/lan/tls/cert.pem
Environment=TLS_KEY=/opt/lan/tls/key.pem
EOF
echo "drop-in written, key length $(echo -n $AK | wc -c)"
echo "== 3. 代码 =="
tar xzf /tmp/lanT.tgz
node --check server.mjs && echo syntax_ok
echo "== 4. 重启 =="
systemctl daemon-reload
systemctl restart lan
sleep 2
systemctl is-active lan
journalctl -u lan -n 6 --no-pager | tail -6
echo "== 5. 端口 =="
ss -ltn | grep -E ':(80|8787|8443) '
echo "== 6. 本机自测 https =="
curl -sk -o /dev/null -w 'https_root=%{http_code}\n' https://127.0.0.1:8443/
curl -sk https://127.0.0.1:8443/api/state | head -c 80; echo
curl -sk -o /dev/null -w 'cert_endpoint=%{http_code}\n' https://127.0.0.1:8443/aistar-cert.pem
