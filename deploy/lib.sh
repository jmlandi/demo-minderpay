#!/usr/bin/env bash
# What it is: shared steps for the VM scripts: messages, the build user, release install, switch, prune, health wait.
# Why it exists: setup.sh and update.sh need the same release steps, and keeping them in one place keeps the security rules in one place.
# Used by: deploy/setup.sh and deploy/update.sh (sourced, not run on its own). Docs: docs/DEPLOY.md.
#
# Security model: root owns the code clone (/opt/minderpay) and every release. The app user owns nothing under /opt.
# A separate build user (minderpay-build, home /var/lib/minderpay-build, mode 0700) builds a scratch copy of HEAD.
# The scratch copy sits under a root-owned parent, so the build user cannot swap it for a link.
# Root copies only the build output into a root-owned release folder, strips setuid bits, and points `current` at it.
# Sourced: no `set` options here, the calling script sets them.

readonly APP_DIR="/opt/minderpay"
readonly APP_ROOT="/opt/minderpay-app"
readonly RELEASES_DIR="${APP_ROOT}/releases"
readonly CURRENT_LINK="${APP_ROOT}/current"
readonly BUILD_USER="minderpay-build"
readonly BUILD_HOME="/var/lib/minderpay-build"
# Root-owned parent of the scratch copy: the build user cannot replace the copy with a link, because it cannot write here.
readonly BUILD_WORK="/var/lib/minderpay-build-work"
readonly BUILD_SRC="${BUILD_WORK}/src"
readonly APP_PORT=3000
readonly KEEP_RELEASES=3

# Set by install_release: the release folder that now holds the newest build.
NEW_RELEASE=""

# Prints a line to the screen.
say() { printf '%s\n' "$*"; }

# Prints an error and stops the script.
fail() { printf 'Erro: %s\n' "$*" >&2; exit 1; }

# Stops unless the script runs as root.
require_root() {
  [[ "$(id -u)" -eq 0 ]] || fail "rode como root, com sudo bash ${APP_DIR}/deploy/$1"
}

# Creates the build user and its private home, if they are missing.
ensure_build_user() {
  if ! id -u "$BUILD_USER" >/dev/null 2>&1; then
    useradd --system --home-dir "$BUILD_HOME" --shell /usr/sbin/nologin "$BUILD_USER"
  fi
  install -d -m 0700 -o "$BUILD_USER" -g "$BUILD_USER" "$BUILD_HOME"
}

# Ends every process the build user still runs, so no leftover job can touch the copy.
kill_builder() {
  pkill -KILL -u "$BUILD_USER" || true
}

# Runs an npm command as the build user, inside the scratch copy.
# setsid gives npm its own session with no terminal, so it cannot type into the owner's shell. Output still shows.
build_as_builder() {
  (cd "$BUILD_SRC" && sudo -u "$BUILD_USER" env HOME="$BUILD_HOME" setsid --wait npm "$@" </dev/null)
}

# Builds HEAD of the clone into a new release folder. Skips the build when that release already exists.
install_release() {
  local sha stage
  kill_builder
  sha="$(git -C "$APP_DIR" rev-parse --short HEAD)"
  NEW_RELEASE="${RELEASES_DIR}/${sha}"
  if [[ -f "${NEW_RELEASE}/dist/server.js" ]]; then
    say "Versão ${sha} já estava pronta. Não rebuild."
    return 0
  fi

  ensure_build_user
  install -d -m 0755 -o root -g root "$APP_ROOT" "$RELEASES_DIR" "$BUILD_WORK"

  # Root creates the work folder inside its own root-owned parent, then the build user extracts HEAD into it.
  rm -rf -- "$BUILD_SRC"
  install -d -m 0700 -o "$BUILD_USER" -g "$BUILD_USER" "$BUILD_SRC"
  git -C "$APP_DIR" archive HEAD | sudo -u "$BUILD_USER" tar -x -C "$BUILD_SRC"

  build_as_builder ci
  build_as_builder run build
  build_as_builder prune --omit=dev
  kill_builder

  # Root copies only what the app reads at runtime. Stage is 0700 until setuid bits are stripped; then it opens to 0755.
  stage="${RELEASES_DIR}/.stage-${sha}"
  rm -rf -- "$stage"
  install -d -m 0700 -o root -g root "$stage" "$stage/src" "$stage/src/database" "$stage/src/agents"
  cp -a --no-preserve=ownership "$BUILD_SRC/dist" "$BUILD_SRC/public" "$BUILD_SRC/node_modules" "$BUILD_SRC/package.json" "$BUILD_SRC/package-lock.json" "$stage/"
  cp -a --no-preserve=ownership "$BUILD_SRC/src/database/migrations" "$stage/src/database/"
  cp -a --no-preserve=ownership "$BUILD_SRC/src/agents/prompts" "$stage/src/agents/"
  chown -R root:root "$stage"
  # Removes group and other write, and setuid/setgid bits, so no file the build user made can run as root.
  chmod -R go-w,u-s,g-s "$stage"
  chmod 0755 "$stage" "$stage/src" "$stage/src/database" "$stage/src/agents"

  touch "$stage"
  rm -rf -- "$NEW_RELEASE"
  mv -T "$stage" "$NEW_RELEASE"
  rm -rf -- "$BUILD_SRC"
  say "Versão ${sha} construída."
}

# Points `current` at the given release folder. Renames a new link over the old one, so there is no gap.
switch_release() {
  ln -sfn -- "$1" "${CURRENT_LINK}.new"
  mv -Tf -- "${CURRENT_LINK}.new" "$CURRENT_LINK"
}

# Prints the release folder that `current` points to now, or nothing if there is none.
current_release() {
  readlink -f -- "$CURRENT_LINK" 2>/dev/null || true
}

# Deletes old releases, keeping the newest KEEP_RELEASES and never the one that is live.
prune_releases() {
  local live dir n=0
  live="$(current_release)"
  while IFS= read -r dir; do
    n=$((n + 1))
    if (( n > KEEP_RELEASES )) && [[ "$dir" != "$live" ]]; then
      rm -rf -- "$dir"
    fi
  done < <(find "$RELEASES_DIR" -mindepth 1 -maxdepth 1 -type d ! -name '.*' -printf '%T@ %p\n' | sort -rn | cut -d' ' -f2-)
}

# Waits up to 20 seconds for the app's health check. Returns 0 when it answers, 1 when it does not.
wait_healthy() {
  local _
  for _ in $(seq 1 20); do
    if curl -fsS "http://127.0.0.1:${APP_PORT}/healthz" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}
