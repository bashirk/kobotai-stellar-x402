# Seller Guide

This guide explains how a seller integrates with the marketplace **without** embedding settlement logic into the seller service itself.

The intended split is:

- **seller**: owns the paid resource and its discovery metadata
- **Bazaar**: stores and serves discovery metadata
- **facilitator**: verifies and settles x402 Stellar payments
- **agent**: discovers the resource, pays, retries, and consumes the result

## Integration model

A seller integrates with the marketplace by:

1. Publishing discovery metadata to Bazaar through the generic catalog API
2. Returning HTTP `402 Payment Required` from the seller endpoint with x402 payment requirements
3. Leaving Stellar verification and settlement to the generic facilitator
4. Verifying the paid retry only after real settlement has been confirmed

## What the current prototype apps are

### `apps/kobotai-seller`

`apps/kobotai-seller/src/server.js` is the **seller-side KobotAI resource publisher**.

Its role is to:

- define the KobotAI Market Prices API resource metadata
- point discovery at `https://kobotai.co/api/v1/market-prices`
- publish that resource into Bazaar through the generic `/internal/catalog` API

It is **not** the Stellar settlement service.
It does **not** verify or settle payments.
That remains the job of the generic facilitator.

### `apps/demo-agent`

`apps/demo-agent` is the **buyer-side demo client**.

Its role is to:

- issue a natural-language search query to Bazaar
- discover a matching paid resource
- invoke the seller endpoint
- receive HTTP `402 Payment Required`
- sign the x402 Stellar payment payload
- call facilitator `/verify`
- call facilitator `/settle`
- retry the seller endpoint with payment proof and settlement transaction
- display the result and test evidence

So `demo-agent` is not seller infrastructure either; it is the example consumer/agent.

## Seller integration requirements

## 1. Publish discovery metadata to Bazaar

A seller resource must be discoverable **before** an agent knows the URL.

In this prototype, sellers publish a catalog entry to Bazaar using:

- `POST /internal/catalog`

The shared helper is:

- `publishCatalogResource(...)` in `packages/seller-sdk/src/core.js`

### Minimum catalog fields

A valid Bazaar resource record needs:

- `id`
- `url`
- `type`
- `name`
- `description`
- `network`
- `payTo`
- `asset`
- `price`

### Recommended metadata

You should also include:

- `routeTemplate`
- `parameters`
- `metadata.parameterDescriptions`
- `metadata.parameterDefinitions`
- `metadata.httpMethod`
- `metadata.resourceType`
- `metadata.mimeType`
- `metadata.outputSchema`
- `metadata.tags`
- `metadata.source`
- `metadata.paymentScheme`
- `metadata.paymentNetwork`
- `metadata.paymentAsset`
- `metadata.assetAddress`
- `metadata.amountAtomic`

### Example shape

```json
{
  "id": "kobotai-market-prices",
  "url": "https://kobotai.co/api/v1/market-prices",
  "type": "http",
  "name": "KobotAI Market Prices API",
  "description": "KobotAI market price API for agricultural commodity prices in Nigerian markets, including tomato prices in Lagos.",
  "network": "stellar:testnet",
  "payTo": "G...SELLER",
  "asset": "USDC",
  "price": "0.01",
  "routeTemplate": "/api/v1/market-prices?product={product}&location={location}",
  "metadata": {
    "httpMethod": "GET",
    "resourceType": "http",
    "parameters": ["product", "location"],
    "parameterDescriptions": {
      "product": "Agricultural product to price, for example tomatoes.",
      "location": "Market or city to price the product in, for example lagos."
    },
    "tags": ["tomato", "lagos", "market", "prices", "api"],
    "paymentScheme": "exact",
    "paymentNetwork": "stellar:testnet",
    "paymentAsset": "USDC"
  }
}
```

### How the prototype does it

See:

- `createKobotAiMarketPriceResource(...)` in `apps/kobotai-seller/src/server.js`
- `publishCatalogResource(...)` in `packages/seller-sdk/src/core.js`

## 2. Return HTTP `402 Payment Required`

The seller endpoint itself must return a genuine x402 challenge when a valid paid request has **not** yet been supplied.

The seller should:

- inspect the incoming payment headers
- if payment is missing or invalid, create a real x402 payment requirement
- return HTTP `402`
- include the x402 challenge in the `PAYMENT-REQUIRED` header

The shared helper for creating the payment requirement is:

- `createPaymentRequired(...)`

The payment configuration in this prototype is:

- x402 v2
- `exact`
- `stellar:testnet`
- `USDC`
- `0.01 USDC`
- sponsored fees

### Seller-side unpaid flow

```mermaid
flowchart TD
  A[Agent calls seller endpoint] --> B{Valid paid retry?}
  B -- No --> C[Build x402 payment requirements]
  C --> D[Return HTTP 402 Payment Required]
  D --> E[Agent signs and settles through facilitator]
  B -- Yes --> F[Return paid resource]
```

### Example pattern

```js
const verification = await verifyPaidRequest({
  paymentHeader: req.headers['payment-signature'],
  settlementHeader: req.headers['x-settlement-tx'],
  expectedRecipient: env.sellerWalletId,
  expectedAmountAtomic: X402_CONFIG.amountAtomic,
  envOverrides: env,
});

if (!verification.valid) {
  const paymentRequired = await createPaymentRequired({
    amountDisplay: X402_CONFIG.amountDisplay,
    payTo: env.sellerWalletId,
    resource,
    envOverrides: env,
  });

  return sendJson(
    res,
    402,
    { error: 'PAYMENT_REQUIRED', paymentRequired },
    { 'PAYMENT-REQUIRED': encodePaymentRequiredHeader(paymentRequired) },
  );
}
```

### Current prototype example

See the strict seller fixture used by the settlement tests:

- `tests/fixtures/local-market-price-api.js`

That file shows a complete seller-side protected route using the current x402/Stellar flow.

## 3. Leave verification and settlement to the generic facilitator

The seller should **not** submit Stellar transactions itself.

The seller should **not** re-implement:

- `/verify`
- `/settle`
- Stellar transaction submission
- payment replay protection
- on-chain transfer verification

Those responsibilities are centralized in:

- `apps/facilitator/src/server.js`

The facilitator already handles:

- x402 payload verification
- replay detection
- real Stellar testnet settlement
- transaction recording
- on-ledger verification of the resulting transaction

This separation keeps seller services simple and keeps payment infrastructure reusable across multiple sellers.

## 4. Verify the paid retry only after real settlement is confirmed

Once the agent has obtained a settlement transaction from the facilitator, it retries the seller endpoint with:

- `PAYMENT-SIGNATURE`
- `x-settlement-tx`

The seller must only return the paid resource if the retry is valid.

In this prototype, seller-side verification is performed with:

- `verifyPaidRequest(...)`

That verification checks:

- payment payload format
- expected network
- expected asset
- expected amount
- expected recipient
- settlement record existence
- transaction existence on Stellar testnet
- successful execution
- transaction details matching the expected settlement

### Important rule

A seller must **not** treat “some transaction hash exists” as sufficient.
The protected response should only be returned after the settlement transaction has been matched to the expected payment.

## End-to-end seller flow

```mermaid
sequenceDiagram
  participant Agent
  participant Bazaar
  participant Seller
  participant Facilitator
  participant Stellar

  Agent->>Bazaar: discovery search
  Bazaar-->>Agent: matching resource metadata
  Agent->>Seller: GET protected resource
  Seller-->>Agent: HTTP 402 + PAYMENT-REQUIRED
  Agent->>Facilitator: /verify
  Facilitator-->>Agent: valid
  Agent->>Facilitator: /settle
  Facilitator->>Stellar: submit real testnet settlement
  Stellar-->>Facilitator: transaction recorded
  Facilitator-->>Agent: settlement tx hash
  Agent->>Seller: retry with payment + settlement tx
  Seller->>Facilitator: indirect trust via verified settlement record
  Seller-->>Agent: HTTP 200 paid resource
```

## Current prototype references

### Generic infrastructure

- Bazaar: `apps/bazaar/src/server.js`
- Facilitator: `apps/facilitator/src/server.js`
- Shared seller helpers: `packages/seller-sdk/src/core.js`
- Agent/buyer flow: `packages/agent-sdk/src/index.js`

### Seller examples in this repo

- KobotAI seller-side resource publisher: `apps/kobotai-seller/src/server.js`
- Strict local protected seller fixture: `tests/fixtures/local-market-price-api.js`

## Practical implementation advice

If you are integrating a new seller successfully, aim for this split:

- publish one or more well-described resources into Bazaar
- expose the real protected seller endpoint
- return x402 `402 Payment Required` from that endpoint
- let the existing facilitator perform verification and settlement
- only return the final paid payload after `verifyPaidRequest(...)` succeeds

That is the technical contract a seller must satisfy to participate in this marketplace cleanly.
