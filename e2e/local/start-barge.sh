#!/usr/bin/env bash
set -euo pipefail

artifacts="$HOME/.ocean/ocean-contracts/artifacts"
log=${BARGE_LOG:-/tmp/market-barge.log}
export CONTRACTS_VERSION
CONTRACTS_VERSION=$(node -p "require('./e2e/local/constants.cjs').contractsVersion")
barge_dir=${1:-}
if [[ -z "$barge_dir" || ! -d "$barge_dir" ]]; then
  printf 'Barge directory not found: %s\n' "${barge_dir:-<missing argument>}" >&2
  exit 1
fi
barge_dir=$(cd "$barge_dir" && pwd)
existing=$(docker ps -aq --filter label=com.docker.compose.project=ocean)
if [[ -n "$existing" ]]; then
  printf 'An ocean Compose project already exists. Stock Barge would remove or recreate its containers.\n' >&2
  exit 1
fi
rm -f "$artifacts/ready" "$artifacts/address.json"

(
  cd "$barge_dir"
  bash start_ocean.sh --no-node --no-ipfs --no-storage 2>&1 |
    sed -E '/ganache-1 +\|/d; s/(0x)?[[:xdigit:]]{64}/[redacted]/g'
) > "$log" &
barge=$!
for ((i = 0; i < 180; i++)); do
  if [[ -s "$artifacts/address.json" && -f "$artifacts/ready" ]] &&
    curl --fail --silent --max-time 2 http://127.0.0.1:9200/ > /dev/null; then
    exit 0
  fi
  kill -0 "$barge" || break
  sleep 2
done
printf 'Barge did not become ready. See %s\n' "$log" >&2
exit 1
