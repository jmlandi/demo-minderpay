#!/usr/bin/env bash
# What it is: updates the MinderPay demo on the VM to the latest code on its branch and restarts it (run as root).
# Why it exists: one command for the owner after a new version is merged, with a health check at the end.
# Used by: docs/DEPLOY.md, step (f). Run once setup.sh has finished.

set -euo pipefail

readonly APP_DIR="/opt/minderpay"
readonly APP_PORT=3000

fail() { printf 'Erro: %s\n' "$*" >&2; exit 1; }

main() {
  [[ "$(id -u)" -eq 0 ]] || fail "rode como root: sudo bash ${APP_DIR}/deploy/update.sh"
  [[ -d "$APP_DIR/.git" ]] || fail "${APP_DIR} não é um repositório git"

  # Root pulls and builds; the app user never touches the code (see build.sh).
  git -C "$APP_DIR" pull --ff-only
  bash "$APP_DIR/deploy/build.sh"

  systemctl restart minderpay

  local healthy=0
  for _ in $(seq 1 20); do
    if curl -fsS "http://127.0.0.1:${APP_PORT}/healthz" >/dev/null 2>&1; then
      healthy=1
      break
    fi
    sleep 1
  done
  if [[ "$healthy" -ne 1 ]]; then
    fail "o app não respondeu em 20 segundos. Veja o motivo com: sudo journalctl -u minderpay -n 100"
  fi

  printf 'Atualizado e no ar.\n'
}

# The body runs inside main, so a pull that rewrites this file cannot change the lines already running.
main "$@"
