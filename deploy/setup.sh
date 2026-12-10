#!/usr/bin/env bash
# What it is: one-time setup of the MinderPay demo on a Debian 12 or 13 VM (run as root, with the domain as the only argument).
# Why it exists: installs Node 22 and Caddy from their official apt repositories, creates the service user and folders,
#   builds the first release, and starts the app behind Caddy with automatic HTTPS. Safe to run again: it skips what is already done.
# Used by: docs/DEPLOY.md, step (d). Paired with deploy/update.sh for later updates. Shared steps: deploy/lib.sh.
#
# Vendor install guides this follows (checked with Context7, 2026):
#   Node 22 (NodeSource, manual Debian repository): https://github.com/nodesource/distributions/wiki/Repository-Manual-Installation
#   Caddy (official Debian package, Cloudsmith stable repository): https://caddyserver.com/docs/install#debian-ubuntu-raspbian
#
# Never pipes a downloaded script into a shell. Keys are downloaded to a keyring file, and the apt sources are signed by it.

set -euo pipefail

# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

readonly ENV_DIR="/etc/minderpay"
readonly ENV_FILE="${ENV_DIR}/minderpay.env"
readonly DATA_DIR="/var/lib/minderpay"
readonly WORKSPACES_DIR="${DATA_DIR}/workspaces"
readonly DOMAIN_RE='^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'

# 1. Checks: root, Debian 12 or 13, one valid domain argument.
require_root "setup.sh"
[[ -r /etc/os-release ]] || fail "não foi possível ler /etc/os-release"
# shellcheck disable=SC1091
. /etc/os-release
[[ "${ID:-}" == "debian" && ( "${VERSION_ID:-}" == "12" || "${VERSION_ID:-}" == "13" ) ]] || fail "este script é para Debian 12 ou 13 (encontrado: ${ID:-?} ${VERSION_ID:-?})"
[[ $# -eq 1 ]] || fail "uso: sudo bash ${APP_DIR}/deploy/setup.sh <dominio>, por exemplo demo-pay.minders.io"
domain="$1"
[[ "$domain" =~ $DOMAIN_RE ]] || fail "domínio inválido: use letras minúsculas, números, pontos e hífens"
[[ -d "$APP_DIR" && -f "$APP_DIR/deploy/minderpay.env.example" ]] || fail "o código deve estar em ${APP_DIR} (sudo git clone antes)"

# 2. Swap: 1 GB, only when the machine has none (the e2-micro has 1 GB of RAM).
if [[ -z "$(swapon --noheadings --show)" ]]; then
  say "Criando 1 GB de memória de apoio (swap)..."
  if [[ ! -e /swapfile ]]; then
    fallocate -l 1G /swapfile
    chmod 600 /swapfile
    mkswap /swapfile >/dev/null
  fi
  swapon /swapfile
  grep -qs '^/swapfile ' /etc/fstab || printf '/swapfile none swap sw 0 0\n' >> /etc/fstab
fi

# 3. Base packages.
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl gnupg git build-essential python3 unattended-upgrades openssl sudo procps \
  debian-keyring debian-archive-keyring apt-transport-https

# 4. Node 22 from the NodeSource apt repository (signed key, no script run).
install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
cat > /etc/apt/sources.list.d/nodesource.sources <<'EOF'
Types: deb
URIs: https://deb.nodesource.com/node_22.x/
Suites: nodistro
Components: main
Signed-By: /etc/apt/keyrings/nodesource.gpg
EOF
apt-get update
apt-get install -y nodejs

# 5. Caddy from the official Cloudsmith stable repository (signed key, no script run).
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
apt-get update
apt-get install -y caddy

# 6. Service user (no login shell) and folders. The app user owns only its data folder, never the code.
if ! id -u minderpay >/dev/null 2>&1; then
  useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin minderpay
fi
# Root creates the data folder only when it is missing; the subfolders below are created as the app user.
if [[ ! -d "$DATA_DIR" ]]; then
  install -d -m 0750 -o minderpay -g minderpay "$DATA_DIR"
fi
# Created as the app user, so root never follows a path the app user could have swapped for a symlink.
sudo -u minderpay mkdir -p -m 0700 "$WORKSPACES_DIR"
install -d -m 0750 -o root -g minderpay "$ENV_DIR"

# 7. Settings file: created from the example only once. Then the secret is filled in, never printed.
if [[ ! -e "$ENV_FILE" ]]; then
  sed "s|^PUBLIC_URL=.*|PUBLIC_URL=https://${domain}|" "$APP_DIR/deploy/minderpay.env.example" > "$ENV_FILE"
fi
if grep -qx 'WORKSPACE_SECRET=' "$ENV_FILE"; then
  tmp_env="$(mktemp "${ENV_DIR}/env.XXXXXX")"
  secret="$(openssl rand -hex 32)"
  while IFS= read -r line || [[ -n "$line" ]]; do
    if [[ "$line" == 'WORKSPACE_SECRET=' ]]; then
      printf 'WORKSPACE_SECRET=%s\n' "$secret"
    else
      printf '%s\n' "$line"
    fi
  done < "$ENV_FILE" > "$tmp_env"
  unset secret
  install -m 0640 -o root -g minderpay "$tmp_env" "$ENV_FILE"
  rm -f "$tmp_env"
fi
chown root:minderpay "$ENV_FILE"
chmod 0640 "$ENV_FILE"

# 8. First release: built by the build user, copied by root, and made current.
install_release
switch_release "$NEW_RELEASE"

# 9. Service and web server definitions.
install -m 0644 "$APP_DIR/deploy/minderpay.service" /etc/systemd/system/minderpay.service
sed "s|__DOMAIN__|${domain}|" "$APP_DIR/deploy/Caddyfile.template" > /etc/caddy/Caddyfile
caddy validate --config /etc/caddy/Caddyfile >/dev/null
systemctl daemon-reload

# 10. Google sign-in not filled in yet: stop here and say what to do. Values are never printed.
if ! grep -q '^GOOGLE_CLIENT_ID=.\+' "$ENV_FILE" || ! grep -q '^GOOGLE_CLIENT_SECRET=.\+' "$ENV_FILE"; then
  say ""
  say "Falta o login do Google. Edite /etc/minderpay/minderpay.env (sudo nano ${ENV_FILE}), cole o Client ID e o Secret do Google e rode o setup de novo:"
  say "  sudo bash ${APP_DIR}/deploy/setup.sh ${domain}"
  say "O serviço ainda não foi iniciado."
  exit 0
fi

# 11. AI agent switched on without its key: stop here too. The key is only checked, never printed.
if grep -qx 'AGENT_MODE=llm' "$ENV_FILE" && ! grep -q '^OPENAI_API_KEY=.\+' "$ENV_FILE"; then
  say ""
  say "Falta a chave da OpenAI. Edite /etc/minderpay/minderpay.env (sudo nano ${ENV_FILE}), cole a chave em OPENAI_API_KEY= e rode o setup de novo:"
  say "  sudo bash ${APP_DIR}/deploy/setup.sh ${domain}"
  say "Para usar o agente de demonstração, sem chave, troque AGENT_MODE=llm por AGENT_MODE=mock."
  say "O serviço ainda não foi iniciado."
  exit 0
fi

# 12. Start, then wait for the health check.
systemctl enable minderpay caddy
systemctl restart minderpay
systemctl restart caddy

wait_healthy || fail "o app não respondeu em 20 segundos. Veja o motivo com: sudo journalctl -u minderpay -n 100"

say ""
say "Pronto. Abra: https://${domain}"
