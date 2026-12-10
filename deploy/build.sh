#!/usr/bin/env bash
# What it is: builds MinderPay as a separate low-privilege user in a scratch copy, then copies only the built output into /opt/minderpay (run as root).
# Why it exists: the web app user must own nothing under /opt/minderpay or its home. npm and git run install scripts,
#   so building as the app user would let a planted file reach root through the deploy scripts.
# Used by: deploy/setup.sh and deploy/update.sh.

set -euo pipefail

readonly APP_DIR="/opt/minderpay"
readonly BUILD_USER="minderbuild"
readonly BUILD_HOME="/var/lib/minderpay-build"
readonly BUILD_DIR="${BUILD_HOME}/src"

fail() { printf 'Erro: %s\n' "$*" >&2; exit 1; }

# Runs npm as the build user inside the scratch copy, with a home the app user cannot reach.
build_as_builder() {
  (cd "$BUILD_DIR" && sudo -u "$BUILD_USER" env HOME="$BUILD_HOME" npm "$@")
}

main() {
  [[ "$(id -u)" -eq 0 ]] || fail "rode como root: sudo bash ${APP_DIR}/deploy/build.sh"
  [[ -d "$APP_DIR/.git" ]] || fail "${APP_DIR} não é um repositório git"

  if ! id -u "$BUILD_USER" >/dev/null 2>&1; then
    useradd --system --home-dir "$BUILD_HOME" --shell /usr/sbin/nologin "$BUILD_USER"
  fi

  # A fresh scratch copy of the committed code (no untracked files, no old node_modules).
  install -d -m 0700 -o "$BUILD_USER" -g "$BUILD_USER" "$BUILD_HOME"
  rm -rf "$BUILD_DIR"
  install -d -m 0700 -o "$BUILD_USER" -g "$BUILD_USER" "$BUILD_DIR"
  git -C "$APP_DIR" archive HEAD | tar -x -C "$BUILD_DIR"
  chown -R "$BUILD_USER:$BUILD_USER" "$BUILD_DIR"

  build_as_builder ci
  build_as_builder run build
  build_as_builder prune --omit=dev

  # Root installs the output only; the app user gets read access and nothing else.
  rm -rf "$APP_DIR/dist" "$APP_DIR/node_modules"
  cp -a "$BUILD_DIR/dist" "$BUILD_DIR/node_modules" "$APP_DIR/"
  chown -R root:root "$APP_DIR/dist" "$APP_DIR/node_modules"
  chmod -R u=rwX,go=rX "$APP_DIR/dist" "$APP_DIR/node_modules"

  rm -rf "$BUILD_DIR"
  printf 'Build instalado em %s.\n' "$APP_DIR"
}

main "$@"
