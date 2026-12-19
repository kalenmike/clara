#!/usr/bin/env bash
# Record the CLI tour shown in the README and render it to a GIF.
#
# The demo reflects the live hub: clara status lists paired devices and
# adapters, and clara adapters verify probes the running OpenCode adapter. Run
# it on a machine where the stack is up.
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
out=${1:-"$root/assets/clara-cli.gif"}
cast=${CAST:-"$root/dist/demo/clara-cli.cast"}
clara=${CLARA_BIN:-$(command -v clara || true)}
demo_cwd=${DEMO_CWD:-$root}
font=${DEMO_FONT:-JetBrainsMono Nerd Font}
cols=110
rows=30

font_args=()
if command -v fc-list >/dev/null 2>&1; then
  if fc-list : family | grep -Fq "$font"; then
    font_args=(--font-family "$font")
  fi
else
  # No fontconfig (common on macOS): let agg pick from its built-in list.
  font_args=(--font-family "$font")
fi

for bin in asciinema agg; do
  if ! command -v "$bin" >/dev/null 2>&1; then
    printf 'missing %s; install asciinema and agg first\n' "$bin" >&2
    exit 1
  fi
done
if [ -z "$clara" ]; then
  printf 'clara not found; install it or set CLARA_BIN\n' >&2
  exit 1
fi
if [ ! -d "$demo_cwd" ]; then
  printf 'demo directory not found: %s\n' "$demo_cwd" >&2
  exit 1
fi

mkdir -p "$(dirname "$cast")" "$(dirname "$out")"

printf 'preflight: clara status\n'
"$clara" status >/dev/null
printf 'preflight: clara adapters verify opencode\n'
(cd "$demo_cwd" && "$clara" adapter verify opencode >/dev/null)
printf 'preflight: clara adapters search\n'
"$clara" adapter search >/dev/null

session=$(printf 'bash %q' "$root/tools/demo/cli-demo-session.sh")
CLARA_BIN=$clara DEMO_CWD=$demo_cwd asciinema rec --overwrite --quiet \
  --cols "$cols" --rows "$rows" --idle-time-limit 5 \
  --title 'Clara CLI' \
  --command "$session" "$cast"

agg --quiet \
  --theme github-dark \
  "${font_args[@]}" \
  --font-size 14 --line-height 1.35 \
  --cols "$cols" --rows "$rows" \
  --fps-cap 20 --idle-time-limit 5 --last-frame-duration 2 \
  "$cast" "$out"

printf '\nwrote %s (%s)\n' "$out" "$(du -h "$out" | cut -f1)"
printf 'cast   %s\n' "$cast"
