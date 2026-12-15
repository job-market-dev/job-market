#!/usr/bin/env bash
# Usage: as-agent.sh <workdir> <command...>  — runs a command as the agent user with a clean environment.
set -euo pipefail
AGENT_USER="${EVAL_AGENT_USER:-agent}"
workdir="$1"
shift
agent_home=$(getent passwd "$AGENT_USER" | cut -d: -f6)
exec sudo -u "$AGENT_USER" env -i \
  HOME="$agent_home" \
  USER="$AGENT_USER" \
  PATH="$agent_home/.local/bin:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" \
  LANG=C.UTF-8 \
  TERM=dumb \
  CI=true \
  NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt \
  SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt \
  ${CLAUDE_CODE_OAUTH_TOKEN:+CLAUDE_CODE_OAUTH_TOKEN="$CLAUDE_CODE_OAUTH_TOKEN"} \
  ${AGENT_GH_TOKEN:+GH_TOKEN="$AGENT_GH_TOKEN"} \
  ${EVAL_EXTRA_ENV:-} \
  bash -c 'cd "$0" && exec "$@"' "$workdir" "$@"
