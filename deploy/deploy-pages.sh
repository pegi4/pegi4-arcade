#!/usr/bin/env bash
# Build every game plus the hub page and publish them together to GitHub Pages
# (gh-pages branch of this repo):
#   https://pegi4.github.io/pegi4-arcade/              game picker (hub/)
#   https://pegi4.github.io/pegi4-arcade/back-stack/   Back Stack
#   https://pegi4.github.io/pegi4-arcade/swarm-surge/  Swarm Surge
#   https://pegi4.github.io/pegi4-arcade/furrow-rush/  Furrow Rush
# All games share one origin, so every player's saves stay in their browser.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
GAMES=(back-stack swarm-surge furrow-rush)
site=$(mktemp -d)
trap 'rm -rf "$site"' EXIT

cp -r hub/. "$site/"
for g in "${GAMES[@]}"; do
  echo "Building $g…"
  (cd "$root/$g" && { [ -d node_modules ] || npm ci --no-audit --no-fund; } && npm run build)
  mkdir -p "$site/$g"
  cp -r "$root/$g/dist/." "$site/$g/"
done
touch "$site/.nojekyll"

remote=$(git remote get-url origin)
rev=$(git rev-parse --short HEAD)
cd "$site"
git init -q -b gh-pages
git add -A
git -c user.name="pegi4" -c user.email="67893442+pegi4@users.noreply.github.com" commit -qm "Deploy $rev"
git push -qf "$remote" gh-pages
echo "Published $rev -> https://pegi4.github.io/pegi4-arcade/"
