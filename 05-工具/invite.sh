#!/bin/bash
# 用法：
#   sudo /opt/lan/invite.sh 5 "九月测试组"     铸 5 个码
#   sudo /opt/lan/invite.sh list              看全部码
#   sudo /opt/lan/invite.sh revoke lan-abc123 收回一个码
set -e
AK=$(cat /opt/lan/admin.key)
B=http://127.0.0.1:8787/api/admin/invites
case "$1" in
  list)
    curl -s -H "x-admin-key: $AK" "$B" | sed 's/},{/}\n{/g'
    echo
    ;;
  revoke)
    curl -s -X POST -H "x-admin-key: $AK" -H 'content-type: application/json' \
      -d "{\"code\":\"$2\"}" "$B/revoke"
    echo
    ;;
  *)
    N=${1:-1}
    NOTE=${2:-内测}
    curl -s -X POST -H "x-admin-key: $AK" -H 'content-type: application/json' \
      -d "{\"count\":$N,\"note\":\"$NOTE\"}" "$B"
    echo
    ;;
esac
