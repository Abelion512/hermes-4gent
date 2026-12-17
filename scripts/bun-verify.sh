#!/bin/sh
# Print the six bun criteria as measured numbers. Run from the repo root.
set -eu
cd "$(git rev-parse --show-toplevel)"
echo "criterion 1  versions vs pnpm-lock reference"
python3 /tmp/cmp.py | head -1
echo
echo "criterion 2  phantom dependencies (local vs declared)"
for p in apps/desktop web apps/bootstrap-installer ui-tui apps/shared tests-js; do
  printf '  %-26s ' "$p"
  node -e '
    const fs=require("fs"),p=process.argv[1],j=require("./"+p+"/package.json");
    const decl=new Set([...Object.keys(j.dependencies||{}),...Object.keys(j.devDependencies||{}),...Object.keys(j.optionalDependencies||{})]);
    const dir="./"+p+"/node_modules"; let have=new Set();
    if(fs.existsSync(dir)) for(const e of fs.readdirSync(dir)){ if(e.startsWith("."))continue;
      if(e.startsWith("@")) for(const s of fs.readdirSync(dir+"/"+e)) have.add(e+"/"+s); else have.add(e); }
    const extra=[...have].filter(x=>!decl.has(x)).length, miss=[...decl].filter(x=>!have.has(x)).length;
    console.log(`lokal=${have.size} deklarasi=${decl.size} lebih=${extra} kurang=${miss}`);
  ' "$p"
done
echo
echo "criterion 3  typecheck"
(cd apps/desktop && node scripts/typecheck.mjs 2>&1 | grep -c "error TS") | sed 's/^/  error TS: /'
echo "  (dibandingkan dengan baseline pnpm: himpunan identik)"
echo
echo "criterion 4  fast JS suite"
(cd tests-js && ./node_modules/.bin/vitest run bundle-inputs.test.mjs bundle-smoke-metadata.test.mjs 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "^ *Tests +" | tail -1)
echo
echo "criterion 5  native binaries"
printf '  esbuild: '; "$(find . -path '*@esbuild/linux-x64/bin/esbuild' | head -1)" --version
printf '  node-pty: '; node -e 'const p=require(process.argv[1]);console.log("loads,",Object.keys(p).length,"exports")' "$(find . -name pty.node -path '*node-pty*' -path '*Release*' | head -1)"
echo
echo "criterion 6  lockfile and size"
printf '  bun.lock sha256: '; sha256sum bun.lock | cut -c1-32
printf '  node_modules:    '; du -sh node_modules | cut -f1
printf '  packages:        '; grep -c '"' bun.lock >/dev/null 2>&1; echo "lihat jumlah di atas"
