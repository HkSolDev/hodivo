#!/bin/bash
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
home=${HOME:?}
mkdir -p "$home/.local/node24" "$home/hodivo-data" "$home/hodivo-logs"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT HUP INT TERM
version=$(curl -fsSL https://nodejs.org/dist/index.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).find(x=>x.version.startsWith("v24."))?.version))')
case $(uname -m) in x86_64) arch=x64;; *) echo 'This setup requires x86_64.' >&2; exit 1;; esac
cd "$tmp"
curl -fsSLO "https://nodejs.org/dist/$version/SHASUMS256.txt"
curl -fsSLO "https://nodejs.org/dist/$version/node-$version-linux-$arch.tar.xz"
grep " node-$version-linux-$arch.tar.xz\$" SHASUMS256.txt | sha256sum -c -
tar -xJf "node-$version-linux-$arch.tar.xz" --strip-components=1 -C "$home/.local/node24"
export PATH="$home/.local/node24/bin:$PATH"
corepack enable --install-directory "$home/.local/node24/bin"
cd "$root"
pnpm install --frozen-lockfile
pnpm exec prisma generate
if [ ! -f .env ]; then echo '.env is missing; create it from .env.example.' >&2; exit 1; fi
mode=$(stat -c '%a' .env)
if [ "$mode" != 600 ]; then echo '.env must have mode 600.' >&2; exit 1; fi
missing=$(awk -F= '
  /^[[:space:]]*(export[[:space:]]+)?[A-Za-z_][A-Za-z0-9_]*=/ {
    k=$1; sub(/^[[:space:]]*export[[:space:]]+/,"",k); seen[k]=(length($2)>0)
  }
  END { for (k in seen) if (!seen[k]) print k }
' .env)
for key in DIGEST_API_URL DIGEST_TOKEN DIGEST_LAUNCH_DATE; do
  if ! awk -F= -v k="$key" '$1==k && length($2)>0 { found=1 } END { exit !found }' .env; then missing="$missing${missing:+
}$key"; fi
done
if [ -n "$missing" ]; then echo 'Missing or empty settings:'; printf '%s\n' "$missing"; fi
node --import tsx --test scripts/email-digest-sender.test.ts
python3 -m unittest services.ai.tests.test_rotate
