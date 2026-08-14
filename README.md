# Stellar x402 + Bazaar Prototype

This prototype now prioritizes one thing above all else: **real Stellar testnet settlement**.

It demonstrates:

1. Bazaar discovery
2. Genuine x402 v2 `402 Payment Required`
3. Real Stellar auth-entry signing with `@x402/stellar`
4. Facilitator `/verify` + `/settle` backed by `@x402/stellar`
5. Real Stellar testnet transaction submission
6. Paid resource retry after settlement proof
7. MCP + reviewer UI evidence

## Monorepo layout

```text
apps/
  facilitator/   x402 facilitator service
  bazaar/        discovery + search service
  example-seller/ example seller resource publisher for Bazaar
  mcp-server/    stdio MCP bridge exposing search_bazaar and pay_and_call
  demo-agent/    CLI + reviewer web UI
packages/
  seller-sdk/    x402/Stellar helpers, storage, testnet utilities
  agent-sdk/     search, sign, verify, settle, retry orchestration
scripts/
  setup-testnet.js
tests/
  integration.test.js    offline/unit checks
  e2e.testnet.test.js    real Stellar testnet E2E
```

## What changed in this iteration

- Replaced the deterministic mock settlement path with real `@x402/stellar`-backed verification and settlement.
- `POST /verify` and `POST /settle` now operate on genuine x402 v2 Stellar payment payloads.
- The agent signs real Stellar USDC authorization entries instead of creating a mock payment object.
- The reviewer UI now shows payment amount, asset, network, facilitator verification status, settlement status, the real transaction hash, and a Stellar explorer link.
- Added a testnet transaction existence check after settlement.

## Prerequisites

- Node.js 22+
- Four Stellar testnet accounts/keys for:
  - seller (receives USDC)
  - buyer (holds USDC)
  - facilitator settlement signer
  - facilitator fee-bump signer
- Testnet XLM on all four accounts
- Testnet USDC trustlines on buyer and seller
- Testnet USDC in the buyer wallet

## Fast setup

1. Bootstrap accounts, XLM funding, and USDC trustlines:

```sh
npm run setup:testnet
```

This script writes suggested wallet env vars to `.tmp/generated-testnet-wallets.env` and prints them for copy/paste.

2. Copy the generated values into your local `.env`.

3. Fund the **buyer** wallet with Stellar testnet USDC using the Circle faucet:

- https://faucet.circle.com
- Asset: `USDC`
- Network: `Stellar Testnet`

4. Start the stack:

```sh
npm run dev:all
```

5. Open the reviewer UI:

- `http://127.0.0.1:4005`

## Real testnet E2E acceptance run

For the exact live-wallet, trustline, funding, and manual verification steps, see `docs/live-testnet.md`. For the production facilitator, persistent storage, nginx, and service setup, see `docs/deployment.md`.

Bazaar now discovers the Example resource metadata pointing at `https://api.example.com/api/v1/market-prices`. Because that production endpoint is still being deployed, the strict settlement validation in `npm run test:testnet` currently uses a local protected seller fixture under `tests/fixtures/local-market-price-api.js` while preserving the real Stellar testnet payment flow.

Run the real-network test:

```sh
npm run test:testnet
```

This test performs:

`Agent -> Bazaar -> local protected seller fixture -> HTTP 402 -> sign auth entries -> facilitator verify -> facilitator settle -> Stellar testnet tx -> transaction lookup -> paid retry`

If the returned transaction cannot be found on Stellar testnet, the test fails.

## Default flow

- Search query: `Find an API that provides tomato prices in Lagos.`
- Resource: `example-market-prices`
- Price: `0.01 USDC`
- Network: `stellar:testnet`

## Useful commands

```sh
npm run build
npm test
npm run setup:testnet
npm run test:testnet
npm run dev:all
npm run demo:cli
npm run dev:example-seller
```

## Environment notes

Important env vars:

- `SELLER_WALLET_ID`
- `SELLER_WALLET_SECRET`
- `BUYER_WALLET_ID`
- `BUYER_WALLET_SECRET`
- `FACILITATOR_SETTLEMENT_SECRET`
- `FACILITATOR_FEE_BUMP_SECRET`
- `STELLAR_RPC_URL` (optional override; defaults to Stellar testnet RPC)
- `STELLAR_HORIZON_URL` (optional override; defaults to testnet Horizon)

## Reviewer UI evidence

The UI shows:

- payment amount
- asset
- Stellar testnet network
- facilitator verification status
- settlement status
- real Stellar transaction hash
- Stellar explorer link
- final paid response payload

## Bazaar / storage scope

Bazaar remains intentionally simple and file-backed for this prototype. This iteration does **not** move to PostgreSQL/pgVector.

The example seller is modeled as a seller-published resource discovered through Bazaar metadata rather than as a Bazaar-seeded demo record.
