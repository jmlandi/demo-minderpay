#!/usr/bin/env bash
# What it is: updates the MinderPay demo on the VM to the newest code on its branch, and goes back if the new version does not answer (run as root).
# Why it exists: one command for the owner after a new version is merged. It builds a new release, switches to it, checks it,
#   and returns to the previous release when the check fails.
# Used by: docs/DEPLOY.md, step (f). Run once setup.sh has finished. Shared steps: deploy/lib.sh.

set -euo pipefail

# shellcheck source=lib.sh
source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

# The body runs inside main, so a pull that rewrites this file cannot change the lines already running.
main() {
  require_root "update.sh"
  [[ -d "$APP_DIR/.git" ]] || fail "${APP_DIR} não é um repositório git"

  local previous
  git -C "$APP_DIR" pull --ff-only
  previous="$(current_release)"

  install_release
  switch_release "$NEW_RELEASE"
  systemctl restart minderpay
  if wait_healthy; then
    prune_releases
    say "Atualizado e no ar."
    return 0
  fi

  # The new version does not answer: go back to the previous one, if there is a different one.
  if [[ -n "$previous" && "$previous" != "$NEW_RELEASE" && -d "$previous" ]]; then
    say "A nova versão não respondeu. Voltando para a anterior..."
    switch_release "$previous"
    systemctl restart minderpay
    if wait_healthy; then
      fail "a nova versão não respondeu. Voltei para a anterior, que está no ar. Veja o motivo com: sudo journalctl -u minderpay -n 100"
    fi
    fail "a nova versão e a anterior não responderam. Veja o motivo com: sudo journalctl -u minderpay -n 100"
  fi
  fail "a nova versão não respondeu e não há versão anterior para voltar. Veja o motivo com: sudo journalctl -u minderpay -n 100"
}

main "$@"; exit $?
