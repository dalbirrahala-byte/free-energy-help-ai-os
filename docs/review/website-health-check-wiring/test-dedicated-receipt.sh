#!/bin/sh
set -eu
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
archive="$here/../website-enquiry-intake"
deps=$(realpath "$1")
node=$(command -v node)
guard="$archive/tests/deny-network.py"
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
cd "$work"
mkdir -p src/server/api/quote
cp "$archive/airo/quote-POST.ts" src/server/api/quote/POST.ts
python3 "$guard" /usr/bin/python3 "$here/backend-patch.py" > backend.patch
echo 'f58d1346db2f2dac930abbccc394fad24c581b809bc3de549325fc63877528f8  backend.patch' | sha256sum -c -
python3 "$guard" /usr/bin/git apply --no-index backend.patch
python3 "$guard" "$node" --no-warnings "$here/dedicated-receipt.test.mjs" "$deps"
