#!/bin/bash
AK=$(cat /opt/lan/admin.key)
H='content-type: application/json'
X="x-admin-key: $AK"
echo "== mint =="
M=$(curl -s -X POST -H "$X" -H "$H" -d '{"count":2,"note":"内测一组"}' http://127.0.0.1:8787/api/admin/invites)
echo "$M"
C1=$(echo "$M" | sed -n 's/.*"codes":\["\([^"]*\)".*/\1/p')
echo "code1=$C1"
echo "== 没有管理密钥 =="
curl -s -o /dev/null -w 'no_key=%{http_code}\n' http://127.0.0.1:8787/api/admin/invites
echo "== 新号 + 码1 =="
L() { curl -s -X POST -H "$H" -d "{\"phone\":\"$1\",\"code\":\"123456\",\"invite\":\"$2\"}" http://127.0.0.1:8787/api/login; echo; }
L 13900001111 "$C1" | sed 's/"token":"[^"]*"/"token":"..."/'
echo "== 另一个号 + 同一个码 =="
L 13900002222 "$C1"
echo "== 原号再来一次 =="
L 13900001111 "$C1" | sed 's/"token":"[^"]*"/"token":"..."/'
echo "== 总码 lan-2026 =="
L 13800000001 lan-2026 | sed 's/"token":"[^"]*"/"token":"..."/'
echo "== 列表 =="
curl -s -H "$X" http://127.0.0.1:8787/api/admin/invites | head -c 400; echo
echo "== 回收 =="
curl -s -X POST -H "$X" -H "$H" -d '{"code":"'"$C1"'"}' http://127.0.0.1:8787/api/admin/invites/revoke; echo
echo "== 剩余 =="
curl -s -H "$X" http://127.0.0.1:8787/api/admin/invites | head -c 400; echo
echo "== 证书 =="
curl -sk -o /tmp/c.pem -w 'cert_http=%{http_code} bytes=%{size_download}\n' https://127.0.0.1:8443/aistar-cert.pem
openssl x509 -in /opt/lan/tls/cert.pem -noout -fingerprint -sha256 | cut -c1-60
