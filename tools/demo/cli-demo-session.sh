#!/usr/bin/env bash
# Scripted terminal session for the README demo. record-cli-demo.sh runs this
# inside asciinema; it is not meant to be run on its own.
set -euo pipefail

clara=${CLARA_BIN:-clara}

# The adapter verifies the project in the current directory, so run from the
# checkout the demo should name.
if [ -n "${DEMO_CWD:-}" ]; then
  cd "$DEMO_CWD"
fi

prompt=$'\e[38;2;192;132;252m❯\e[0m '

type_text() {
  local text=$1
  local i
  printf '%s' "$prompt"
  for ((i = 0; i < ${#text}; i += 1)); do
    printf '%s' "${text:i:1}"
    sleep 0.028
  done
  printf '\n'
  sleep 0.45
}

run_command() {
  local visible=$1
  shift
  type_text "$visible"
  "$@"
  printf '\n'
}

clear
run_command 'clara status' "$clara" status
sleep 4
run_command 'clara adapters verify opencode' "$clara" adapters verify opencode
sleep 4
run_command 'clara adapters search' "$clara" adapters search
sleep 3
run_command 'clara registry install clara/adapters/opencode --all' \
  "$clara" registry install clara/adapters/opencode --all
sleep 3
