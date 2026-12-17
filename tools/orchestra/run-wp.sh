#!/usr/bin/env bash
# A single implementation attempt. The coordinator owns the workspace and evaluates acceptance.
set -euo pipefail
cd "$(dirname "$0")/../.."
wp=${1:-}
[[ "$wp" =~ ^WP-[0-9]{2}$ ]] || exit 2
model=${CODEX_MODEL:-gpt-6.2-sol}
# 금지 모델은 gpt-6.2-astra 하나뿐이다(사용자 지시 2026-12-15). sol·6.3 등 그 밖의 모델은 허용.
shopt -s nocasematch
[[ "$model" == *astra* && "$model" == *6.2* ]] && { echo "gpt-6.2-astra is forbidden"; exit 9; }
shopt -u nocasematch
test -s "tools/orchestra/briefs/$wp.md"
git rev-parse --is-inside-work-tree >/dev/null
[[ "$(git branch --show-current)" == wp/* ]] || { echo 'Use a designated WP branch'; exit 2; }
out="tools/orchestra/out/$wp-$(date +%Y%m%d-%H%M%S)-$$"
mkdir -p "$out"
codex exec -m "$model" -c model_reasoning_effort=medium -s workspace-write -c sandbox_workspace_write.network_access=false -o "$out/report.txt" - < "tools/orchestra/briefs/$wp.md" >"$out/run.log" 2>&1
grep -Eq "^model: ${model//./\\.}[[:space:]]*$" "$out/run.log"
! grep -Eiq '^model: .*6\.2.*astra|^model: .*astra.*6\.2' "$out/run.log"
test -s "$out/report.txt"
bash tools/orchestra/gate.sh "$wp" | tee "$out/gate.log"
