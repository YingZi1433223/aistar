#!/bin/bash
cd /opt/lan
AK=$(cat /opt/lan/admin.key)
X="x-admin-key: $AK"
H='content-type: application/json'
echo "== 回收测试码 =="
curl -s -X POST -H "$X" -H "$H" -d '{"code":"lan-fs7uy2"}' http://127.0.0.1:8787/api/admin/invites/revoke; echo
echo "== 当前码表 =="
curl -s -H "$X" http://127.0.0.1:8787/api/admin/invites; echo
echo "== 管理口限流（31 次） =="
for i in $(seq 1 31); do printf '%s ' $(curl -s -o /dev/null -w '%{http_code}' -H "$X" http://127.0.0.1:8787/api/admin/invites); done; echo
echo "== 换 IP 视角无法测，清掉限流记录需重启；本条不改状态 =="
