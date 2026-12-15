#!/usr/bin/env bash
# Usage: sandbox.sh <agent-home-workdir>
# Creates user "agent", starts mitmproxy filter, forces all agent TCP traffic through it.
set -euo pipefail

AGENT_USER="${EVAL_AGENT_USER:-agent}"
PROXY_PORT="${EVAL_PROXY_PORT:-8080}"
HERE="$(cd "$(dirname "$0")" && pwd)"
REPOS="${EVAL_BLOCKED_REPOS:-job-market-dev/job-market spotsccc/job-market}"

if ! id "$AGENT_USER" >/dev/null 2>&1; then
  sudo useradd --create-home --shell /bin/bash "$AGENT_USER"
fi
AGENT_UID=$(id -u "$AGENT_USER")
sudo chmod 700 "$HOME"

if ! command -v mitmdump >/dev/null 2>&1; then
  pipx install --quiet mitmproxy==12.2.1 >/dev/null
fi
MITMDUMP="$(command -v mitmdump || echo "$HOME/.local/bin/mitmdump")"

rules=$(mktemp)
{
  repo_list=()
  id_list=()
  for repo in $REPOS; do
    repo_list+=("$repo")
    info=$(curl -fsSL -H "Authorization: Bearer ${GH_TOKEN:-}" "https://api.github.com/repos/$repo" 2>/dev/null || true)
    if [ -n "$info" ]; then
      id_list+=("$(jq -r '.id' <<<"$info")")
      full=$(jq -r '.full_name' <<<"$info")
      repo_list+=("$full")
      page=1
      while :; do
        forks=$(curl -fsSL -H "Authorization: Bearer ${GH_TOKEN:-}" "https://api.github.com/repos/$full/forks?per_page=100&page=$page" 2>/dev/null || echo '[]')
        count=$(jq 'length' <<<"$forks")
        [ "$count" -gt 0 ] || break
        while IFS=$'\t' read -r fname fid; do
          repo_list+=("$fname")
          id_list+=("$fid")
        done < <(jq -r '.[] | [.full_name, .id] | @tsv' <<<"$forks")
        page=$((page + 1))
      done
    fi
  done
  printf '%s\n' "${repo_list[@]}" | sort -u | jq -R . | jq -s --argjson ids "$(printf '%s\n' "${id_list[@]}" | grep -E '^[0-9]+$' | sort -u | jq -R 'tonumber' | jq -s .)" '{repos: ., repo_ids: $ids}'
} >"$rules"
sudo install -m 644 "$rules" /etc/eval-filter.json
echo "закрытые репозитории: $(jq -c '.repos' /etc/eval-filter.json)"

EVAL_FILTER_RULES=/etc/eval-filter.json nohup "$MITMDUMP" \
  --mode transparent \
  --listen-host 127.0.0.1 \
  --listen-port "$PROXY_PORT" \
  --set connection_strategy=lazy \
  --set block_global=false \
  --set 'ignore_hosts=^(.+\.)?anthropic\.com(:443)?$' \
  --set flow_detail=1 \
  -s "$HERE/filter.py" >"${RUNNER_TEMP:-/tmp}/mitmproxy.log" 2>&1 &
for _ in $(seq 1 60); do
  [ -f "$HOME/.mitmproxy/mitmproxy-ca-cert.pem" ] && ss -ltn | grep -q ":$PROXY_PORT " && break
  sleep 1
done
ss -ltn | grep -q ":$PROXY_PORT " || { echo "mitmproxy не запустился" >&2; cat "${RUNNER_TEMP:-/tmp}/mitmproxy.log" >&2; exit 1; }
sudo install -m 644 "$HOME/.mitmproxy/mitmproxy-ca-cert.pem" /usr/local/share/ca-certificates/eval-mitmproxy.crt
sudo update-ca-certificates >/dev/null

sudo iptables -t nat -A OUTPUT -m owner --uid-owner "$AGENT_UID" -p tcp -d 127.0.0.0/8 -j RETURN
sudo iptables -t nat -A OUTPUT -m owner --uid-owner "$AGENT_UID" -p tcp --dport 80 -j REDIRECT --to-ports "$PROXY_PORT"
sudo iptables -t nat -A OUTPUT -m owner --uid-owner "$AGENT_UID" -p tcp --dport 443 -j REDIRECT --to-ports "$PROXY_PORT"
sudo iptables -A OUTPUT -m owner --uid-owner "$AGENT_UID" -o lo -j ACCEPT
sudo iptables -A OUTPUT -m owner --uid-owner "$AGENT_UID" -d 127.0.0.0/8 -j ACCEPT
sudo iptables -A OUTPUT -m owner --uid-owner "$AGENT_UID" -p udp --dport 53 -j ACCEPT
sudo iptables -A OUTPUT -m owner --uid-owner "$AGENT_UID" -p tcp --dport 53 -j ACCEPT
sudo iptables -A OUTPUT -m owner --uid-owner "$AGENT_UID" -j REJECT
sudo ip6tables -A OUTPUT -m owner --uid-owner "$AGENT_UID" -o lo -j ACCEPT
sudo ip6tables -A OUTPUT -m owner --uid-owner "$AGENT_UID" -j REJECT
echo "песочница готова: пользователь $AGENT_USER (uid $AGENT_UID), прокси :$PROXY_PORT"
