#!/bin/sh
# The only supported way to run `bun install` here.
#
# bun has no install lock: two installs in one tree race on node_modules/.bun
# (EEXIST on mkdir) and can leave the tree without a lockfile. This wraps the
# install in an exclusive flock on the repo root so a second caller waits
# instead of colliding. Extra arguments are passed through to bun install.
set -eu
root="$(git rev-parse --show-toplevel)"
exec 9>"$root/.bun-install.lock"
flock -w 900 9 || { echo "bun-install: another install holds the lock" >&2; exit 1; }
echo "bun-install: lock held ($root/.bun-install.lock)"
exec bun install "$@"
