#!/usr/bin/env bash
# Local verification only. No installs, untrusted worktree mutation or shared /tmp logs.
set -euo pipefail
cd "$(dirname "$0")/../.."
wp=${1:-}
[[ "$wp" =~ ^WP-(0[0-9]|1[0-9]|2[0-4])$ ]] || { echo 'Usage: gate.sh WP-xx'; exit 2; }
export npm_config_offline=true npm_config_audit=false npm_config_fund=false
logdir=$(mktemp -d)
trap 'rm -f "$logdir/unit.log"; rmdir "$logdir"' EXIT
(
 cd plugin
 node -e 'const p=require("./package.json"); if(Object.keys(p.dependencies||{}).length || Object.keys(p.devDependencies||{}).some(k=>!["typescript","esbuild","obsidian","@playwright/test"].includes(k))) throw Error("O-16 dependency violation")'
 npm run build
 test -s dist/main.js && test -s dist/manifest.json || exit 1
 npm test | tee "$logdir/unit.log"
 grep -Eq '^# pass ([3-9]|[1-9][0-9]+)\s*$' "$logdir/unit.log"
 grep -Eq '^# fail 0\s*$' "$logdir/unit.log"
 if grep -rEn "(from +|require\\()(['\"]obsidian['\"])" src/core --include='*.ts' 2>/dev/null; then exit 1; fi
 if grep -rEn '(fetch\(|new WebSocket\(|new XMLHttpRequest\(|requestUrl\()' src --include='*.ts'; then exit 1; fi
)
if [[ "$wp" == WP-00 ]]; then
 test -d sample-vault/MI
 grep -Eq 'O-22 결과: .*1000행.*p95.*9549행.*p95.*ms' docs/decisions.md
 ls qa/screens/WP-00/*.png >/dev/null
fi
if [[ "$wp" == WP-2[0-3] ]]; then
 for kind in design parity visual; do test -s "docs/m2/$wp-$kind.md"; done
 test -s "qa/wp${wp#WP-}.spec.ts"
 ls "qa/screens/$wp/"*.png >/dev/null
 if grep -rEn '(fetch\(|new WebSocket\(|new XMLHttpRequest\(|requestUrl\()' plugin/src --include='*.js'; then exit 1; fi
fi
if [[ "$wp" == WP-24 ]]; then
 test -s tools/orchestra/briefs/WP-24.md
 test -s plugin/test/wp24-step.test.ts
 test -s qa/wp24-storage.spec.ts
 test -s qa/wp24-ui.spec.ts
 test -s design/aurora/structure-boards.html
 for n in 027 028 029; do ls "docs/change-requests/CR-$n-"*.md >/dev/null; done
 for mode in dark light; do ls "qa/screens/$wp/compare-$mode-"*.png >/dev/null; done
 if grep -rEn '(fetch\(|new WebSocket\(|new XMLHttpRequest\(|requestUrl\()' plugin/src --include='*.js'; then exit 1; fi
fi
test -s "docs/review/$wp.md"
head -n 12 docs/WORKLOG.md | grep -F "$wp"
echo "Technical gate $wp passed. Separate acceptance evidence and visual review still required."
