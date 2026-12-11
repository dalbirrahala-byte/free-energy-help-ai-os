#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "$0")"
node_bin=$(command -v node)
export PATH=/usr/bin:/bin
python3 ../../../tests/deny-network.py /usr/bin/python3 -B ../../../tests/verify-archive.py
python3 ../../../tests/deny-network.py "$node_bin" --no-warnings --test-isolation=none --test ../../../tests/connection.test.ts
python3 ../../../tests/deny-network.py "$node_bin" --no-warnings --test-isolation=none --test ../handoff.test.mjs
python3 ../../../tests/deny-network.py "$node_bin" --no-warnings --test-isolation=none --test quote-email-errors.test.mjs
cache=$(mktemp -d /tmp/feh133-deps-XXXXXXXX)
run_dir=
server_pid=
cleanup_case() {
  if [[ -n "$server_pid" ]]; then
    kill -TERM "$server_pid" 2>/dev/null || true
    for i in {1..80}; do
      if ! kill -0 "$server_pid" 2>/dev/null; then break; fi
      sleep 0.1
    done
    if kill -0 "$server_pid" 2>/dev/null; then
      kill -KILL "$server_pid" 2>/dev/null || true
    fi
    wait "$server_pid" 2>/dev/null || true
    server_pid=
  fi
  if [[ -n "$run_dir" ]]; then rm -rf -- "$run_dir"; run_dir=; fi
}
cleanup() {
  cleanup_case
  rm -rf -- "$cache"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Dependencies are fetched and checked before starting any fixture process.
python3 - "$cache" <<'PY'
import hashlib,json,pathlib,subprocess,sys
cache=pathlib.Path(sys.argv[1])
manifest=json.loads(pathlib.Path('provenance.json').read_text())
for artifact in ('mysql','libaio'):
    metadata=manifest[artifact]
    path=cache/(artifact+'.deb')
    subprocess.run(['/usr/bin/curl','--proto','=https','--max-time','60','--fail','--silent','--show-error',
                    '--output',str(path),metadata['url']],check=True)
    assert hashlib.file_digest(path.open('rb'),'sha256').hexdigest()==metadata['sha256']
    subprocess.run(['/usr/bin/dpkg-deb','-x',str(path),str(cache/'root')],check=True)
PY
cp -- package.json package-lock.json "$cache/"
# The setup-node directory is needed for npm's shebang.
npm_bin="$(dirname "$node_bin")/npm"
env -i PATH="$(dirname "$node_bin"):/usr/bin:/bin" npm_config_cache="$cache/npm-cache" \
  "$npm_bin" --prefix "$cache" ci --registry=https://registry.npmjs.org/ --ignore-scripts --no-audit --no-fund

# Fetch the static test server before opening any fixture sockets.
rest_archive="$cache/postgrest.tar.xz"
curl --proto '=https' --proto-redir '=https' --fail --silent --show-error --location --max-time 60 \
  'https://github.com/PostgREST/postgrest/releases/download/v13.0.8/postgrest-v13.0.8-linux-static-x86-64.tar.xz' -o "$rest_archive"
echo "eb4471a7b8112a54e103539f2348c4d7f1c5b9b390649700ad62836e9211e279  $rest_archive" | sha256sum -c -
tar -xJO -f "$rest_archive" --wildcards --no-anchored 'postgrest' > "$cache/postgrest"
chmod 700 "$cache/postgrest"

# Test the actual layered archive with the pinned ORM. Apply the overlays away
# from the checkout so earlier fixtures still load the original baseline.
candidate="$cache/business-source"
mkdir "$candidate"
cp -- quote-held.ts enquiries-schema.ts enquiry-store.candidate.ts "$candidate/"
route=$(realpath ../../shared-route)
(cd "$candidate" && git apply "$route/candidate.patch" && git apply "$route/business-answer-store.patch")

# Build both proposed handlers in a private tree, without registering either route.
draft="$cache/dedicated"
wiring=$(realpath ../../../../website-health-check-wiring)
intake=$(realpath ../../..)
mkdir -p "$draft/docs/review/website-enquiry-intake"
cp -R "$intake/source" "$draft/docs/review/website-enquiry-intake/"
python3 "$intake/tests/deny-network.py" /usr/bin/python3 "$wiring/backend-patch.py" > "$cache/website.patch"
git -C "$draft" apply --no-index "$cache/website.patch"
git -C "$draft" apply --no-index --include=frontend/src/lib/website-enquiries/createWebsitePost.ts "$intake/next/next-route.patch"

git -C "$draft" apply --no-index --include=frontend/src/lib/website-enquiries/createPostgresWebsitePost.ts "$intake/next/postgres-binding.patch"
lib="$cache/root/usr/lib/x86_64-linux-gnu"
mysql="$cache/root/usr/sbin/mysqld"
for fixture in mysql.test.mjs committed-store.test.mjs full-schema-committed-store.test.mjs quote-duplicate.test.mjs; do
  run_dir=$(mktemp -d /tmp/feh133-native-XXXXXXXX)
  opts=(--no-defaults "--basedir=$cache/root/usr" "--datadir=$run_dir/data"
    "--lc-messages-dir=$cache/root/usr/share/mysql-8.4" "--socket=$run_dir/test.sock"
    --skip-networking --mysqlx=0 --secure-file-priv=NULL --innodb-use-native-aio=0)
  timeout 60s python3 unix-only.py "$lib" "$mysql" "${opts[@]}" --initialize-insecure
  python3 unix-only.py "$lib" "$mysql" "${opts[@]}" \
    "--pid-file=$run_dir/mysql.pid" "--log-error=$run_dir/mysql.log" &
  server_pid=$!
  for i in {1..200}; do
    if [[ -S "$run_dir/test.sock" ]] && grep -Fq 'ready for connections' "$run_dir/mysql.log"; then break; fi
    if ! kill -0 "$server_pid" 2>/dev/null; then break; fi
    sleep 0.1
  done
  if [[ ! -S "$run_dir/test.sock" ]] || ! grep -Fq 'ready for connections' "$run_dir/mysql.log"; then
    if [[ -f "$run_dir/mysql.log" ]]; then cat -- "$run_dir/mysql.log"; fi
    exit 1
  fi
  echo "Running $fixture"
  timeout 60s python3 unix-only.py "$lib" "$node_bin" --no-warnings \
    "$fixture" "$cache/node_modules/mysql2/promise.js" "$run_dir/test.sock" "$cache/postgrest" "$candidate" "$draft"
  cleanup_case
done
