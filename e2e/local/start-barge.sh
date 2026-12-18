#!/usr/bin/env bash
set -euo pipefail

artifacts="$HOME/.ocean/ocean-contracts/artifacts"
log=${BARGE_LOG:-/tmp/market-barge.log}
export CONTRACTS_VERSION
CONTRACTS_VERSION=$(node -p "require('./e2e/local/constants.cjs').contractsVersion")
rm -f "$artifacts/ready" "$artifacts/address.json"

(
  cd "$1"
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
