#!/bin/sh
# Merge upstream, then put the tree back on bun BEFORE anything runs.
# Usage: scripts/bun-reconcile.sh [git-merge-args...]
# Upstream is pnpm-only, so a merge leaves the tree unbuildable until the bun
# files are restored. This script does both in one run: there is no window where
# the checkout is half-pnpm.
set -eu
cd "$(git rev-parse --show-toplevel)"

if [ $# -gt 0 ]; then
  echo "== merge upstream"
  git merge "$@"
fi

echo "== re-apply bun-only tree"
# Upstream ships these; they must not exist here.
rm -f pnpm-lock.yaml pnpm-workspace.yaml .npmrc
# bun owns the lockfile; regenerate it from the merged manifests (flock-guarded).
scripts/bun-install.sh

echo "== verify"
test ! -f pnpm-lock.yaml || { echo "pnpm-lock.yaml came back"; exit 1; }
test -f bun.lock || { echo "bun.lock missing"; exit 1; }
node -e 'const s=require("./package.json").scripts.preinstall;if(!s.includes("bun/")){console.error("preinstall guard is not bun-only");process.exit(1)}'
echo "ok: bun-only tree, bun.lock present, guard bun-only"
