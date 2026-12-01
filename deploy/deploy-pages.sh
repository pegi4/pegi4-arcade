#!/usr/bin/env bash
# Publish the web build to GitHub Pages (gh-pages branch) -> https://pegi4.github.io/swarm-surge/
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
remote=$(git remote get-url origin)
rev=$(git rev-parse --short HEAD)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -r dist/. "$tmp/"
touch "$tmp/.nojekyll"
cd "$tmp"
git init -q -b gh-pages
git add -A
git -c user.name="pegi4" -c user.email="67893442+pegi4@users.noreply.github.com" commit -qm "Deploy $rev"
git push -qf "$remote" gh-pages
echo "Published $rev -> https://pegi4.github.io/swarm-surge/"
