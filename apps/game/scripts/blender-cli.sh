#!/usr/bin/env bash
# Batch Blender entrypoint for Peak mesh cleanup / Rig_Medium scripts.
set -euo pipefail

resolve_blender() {
  if command -v blender >/dev/null 2>&1; then
    command -v blender
    return 0
  fi
  local app
  for app in "$HOME/Applications/Blender.app" "/Applications/Blender.app"; do
  if [[ -x "$app/Contents/MacOS/Blender" ]]; then
    printf '%s/Contents/MacOS/Blender\n' "$app"
    return 0
  fi
  done
  echo "blender: not found (brew install --cask blender)" >&2
  return 1
}

exec "$(resolve_blender)" "$@"