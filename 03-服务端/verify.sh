#!/usr/bin/env bash
set -uo pipefail
echo "== node: $(node -v) =="
echo "== service: $(systemctl is-active lan) =="
curl -s -o /dev/null -w 'ROOT=%{http_code}\n' http://127.0.0.1:8787/
BODY='{"phone":"13800000001","code":"123456"}'
curl -s -X POST -H 'Content-Type: application/json' -d "$BODY" http://127.0.0.1:8787/api/login | head -c 200
echo
echo "== listen =="
ss -ltn | grep 8787 || echo NO_LISTEN
echo "== log =="
journalctl -u lan -n 6 --no-pager | tail -6