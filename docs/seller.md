# Seller integration

For a complete protected API, start with:

```text
examples/nextjs-compatible-api/src/lib/x402.ts
examples/nextjs-compatible-api/src/app/api/v1/market-prices/route.ts
```

Follow `docs/compatible-api.md` for the exact challenge, verify, settle, retry, and settlement-verification wire contract.

## Responsibilities

- **seller API**: validates the requested resource, emits `PAYMENT-REQUIRED`, calls facilitator `/verify-settlement` on paid retry, and returns `PAYMENT-RESPONSE`
- **facilitator**: verifies signatures, settles on Stellar testnet, rejects replay, persists settlement binding, and verifies paid retries
- **buyer/agent**: signs the challenge, calls `/verify` and `/settle`, then retries with `PAYMENT-SIGNATURE` and `x-settlement-tx`
- **Bazaar**: optional discovery metadata registry; it is not in the payment trust path

The seller API receives only:

```env
X402_FACILITATOR_URL=https://payments.example.com
X402_SELLER_STELLAR_ADDRESS=G...
```

It must not receive seller, buyer, settlement, or fee-bump secrets.

## Flow

```mermaid
sequenceDiagram
  participant Buyer
  participant API as Seller API
  participant Facilitator
  participant Stellar

  Buyer->>API: GET protected resource
  API-->>Buyer: 402 + PAYMENT-REQUIRED
  Buyer->>Facilitator: POST /verify
  Facilitator-->>Buyer: isValid true
  Buyer->>Facilitator: POST /settle
  Facilitator->>Stellar: submit sponsored testnet settlement
  Stellar-->>Facilitator: transaction
  Facilitator-->>Buyer: success + transaction hash
  Buyer->>API: retry + PAYMENT-SIGNATURE + x-settlement-tx
  API->>Facilitator: POST /verify-settlement
  Facilitator-->>API: valid + bound settlement
  API-->>Buyer: 200 + data + PAYMENT-RESPONSE
```

Validate parameters and resource existence before returning `402`; do not charge for requests that would return `400` or `404`. Fail closed if facilitator verification errors or times out.

## Repository examples

- complete Next.js protected API: `examples/nextjs-compatible-api/`
- generic Node protected fixture: `tests/fixtures/local-market-price-api.js`
- discovery-only publisher: `apps/example-seller/src/server.js`
- facilitator routes: `apps/facilitator/src/server.js`
- buyer orchestration: `packages/agent-sdk/src/index.js`
- shared protocol/Stellar implementation: `packages/seller-sdk/src/core.js`

`apps/example-seller` only publishes example Bazaar metadata. It does not implement or host the protected resource.

## Security invariant

Never unlock data from an arbitrary transaction hash. The paid retry is valid only when the facilitator proves that the exact signed payment payload is bound to the recorded transaction and the on-chain transfer matches network, asset, amount, recipient, payer, and successful execution.
