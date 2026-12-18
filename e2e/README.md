# Market browser tests

## Stage suite

With Node.js 22, install Market and Chromium, then run the default suite.

```sh
npm_config_legacy_peer_deps=true npm ci
npx playwright install chromium
npm run test:e2e
```

Playwright builds and serves Market with stage defaults on `127.0.0.1:8008`. Set `E2E_BASE_URL` to use an existing loopback Market server. Use `npm run test:e2e:ui` for the interactive runner. The injected wallet can sign messages and typed data for the SSI tests. It cannot send transactions.

## Local flows

Run this suite on a disposable Docker engine and home directory. It seeds Ganache, orders a free and a paid dataset through Market, and checks their downloads, transaction receipts and paid balance change. Flow 13 is parked pending compute credential verification.

Download and unpack the pinned source revisions shown by `node -p "require('./e2e/local/constants.cjs')"` into sibling directories `../barge` and `../ocean-node`. Build Ocean Node with Node.js 24 using `npm ci` and `npm run build` in its source directory. Use Node.js 22 for Market and install the dependencies and Chromium as above.

From Market, bring up stock Barge on the disposable engine. This clears stale deployment markers in the disposable home and waits for a new deployment.

```sh
bash e2e/local/start-barge.sh ../barge
```

In another terminal, with Node.js 24, start the built node against Barge. This configures its Elasticsearch indexer and sets the provider fee to zero OCEAN on the test chain.

```sh
node e2e/local/start-node.mjs ../ocean-node
```

With Node.js 22, run the browser flows. The test runner checks the chain, seeds both assets, builds Market and runs Playwright. Each flow funds a new wallet on Ganache. The wallet verifies the chain and the seeded genesis before signing or sending.

```sh
npm run test:e2e:local
```

The stack listens beyond loopback, so run it on a disposable machine or VM, or only on a trusted network. The Barge script stops if an `ocean` Compose project already exists. To stop, end the node process, then run `docker compose --project-name ocean down --volumes`.

`ADDRESS_FILE` defaults to `$HOME/.ocean/ocean-contracts/artifacts/address.json`. `BARGE_RPC_URL` and `OCEAN_NODE_URL` default to `http://127.0.0.1:8545` and `http://127.0.0.1:8001`. Use the same values for the node and test runner when overriding them. On an ARM Mac, the stock contracts image requires AMD64 emulation. `DOCKER_DEFAULT_PLATFORM=linux/amd64` selects that platform for Barge.
