# Build a compatible paid API

This is the exact contract for adding x402 v2 Stellar testnet payment protection to an HTTP API served separately from this facilitator.

A complete Next.js App Router implementation is checked in at:

```text
examples/nextjs-compatible-api/.env.example
examples/nextjs-compatible-api/src/lib/x402.ts
examples/nextjs-compatible-api/src/app/api/v1/market-prices/route.ts
```

Copy `src/lib/x402.ts` into your application, then adapt the example route. The library has no Stellar secret and does not submit transactions; it creates challenges and verifies settled retries through the facilitator.

## 1. Prerequisites

You need:

- a deployed facilitator from `docs/deployment.md`
- a Stellar **testnet** seller account with an active USDC trustline
- testnet XLM on accounts that sign or sponsor transactions
- a buyer account with a USDC trustline and at least the requested testnet USDC
- Node.js/Next.js server runtime with `Buffer`, `fetch`, and `AbortSignal.timeout`

Get `X402_SELLER_STELLAR_ADDRESS` from the seller account's public key (`G...`). If you use this repository's bootstrap:

```sh
npm run setup:testnet
```

read `SELLER_WALLET_ID` from `.tmp/generated-testnet-wallets.env`. Set the same public key in both places:

```text
facilitator SELLER_WALLET_ID == API X402_SELLER_STELLAR_ADDRESS
```

Never copy `SELLER_WALLET_SECRET`, facilitator secrets, or buyer secrets into the API deployment.

## 2. Configure the API

Set server-side environment variables:

```env
X402_FACILITATOR_URL=https://payments.example.com
X402_SELLER_STELLAR_ADDRESS=G_REPLACE_WITH_SELLER_TESTNET_PUBLIC_KEY
```

Copy:

```sh
cp examples/nextjs-compatible-api/src/lib/x402.ts <your-next-app>/src/lib/x402.ts
```

The checked-in library is configured for:

```text
x402 version:  2
scheme:        exact
network:       stellar:testnet
asset:         CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA
amount:        100000 atomic units (0.01 USDC)
fee sponsored: true
```

In `createResourceMetadata()`, replace the canonical URL, ID, name, description, parameters, and tags. Keep the canonical resource URL stable: the payment payload and persisted settlement are cryptographically/logically bound to the exact challenge content.

If you change `X402_PRICE_ATOMIC`, recipient, network, or asset in the API, the facilitator's policy must be changed to accept and verify the identical values. The current facilitator's `/verify-settlement` enforces its configured `SELLER_WALLET_ID` and `X402_CONFIG.amountAtomic`; it is intentionally not an open multi-recipient verifier.

## 3. Protect the route

Start from:

```text
examples/nextjs-compatible-api/src/app/api/v1/market-prices/route.ts
```

The route order matters:

1. parse and validate request parameters
2. return `400`/`404` for invalid or unavailable resources **before charging**
3. return `503` if payment configuration is missing
4. if payment proof is absent/malformed, return the `402` challenge
5. call facilitator `/verify-settlement`
6. only return protected data when it returns `valid: true`
7. include base64 `PAYMENT-RESPONSE` on success

The proof consists of both headers:

```text
PAYMENT-SIGNATURE: <base64 x402 payment payload>
x-settlement-tx: <64-hex Stellar transaction hash>
```

`extractPaidRequestProof()` rejects missing headers, oversized payment signatures, and malformed transaction hashes. `verifySettledPayment()` imposes a 15-second timeout and treats network/facilitator errors as unpaid.

## 4. Unpaid challenge contract

An unpaid valid resource request returns HTTP `402` with:

```text
PAYMENT-REQUIRED: <base64-encoded JSON below>
x-bazaar-metadata: <JSON resource metadata>
Cache-Control: no-store
```

Decoded `PAYMENT-REQUIRED` shape:

```json
{
  "x402Version": 2,
  "resource": {
    "id": "example-market-prices",
    "url": "https://api.example.com/api/v1/market-prices",
    "resource": "https://api.example.com/api/v1/market-prices",
    "type": "http",
    "network": "stellar:testnet",
    "payTo": "G...",
    "asset": "USDC",
    "price": "0.01"
  },
  "accepts": [
    {
      "scheme": "exact",
      "network": "stellar:testnet",
      "asset": "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
      "amount": "100000",
      "payTo": "G...",
      "maxTimeoutSeconds": 60,
      "extra": {
        "areFeesSponsored": true,
        "assetSymbol": "USDC",
        "amountDisplay": "0.01"
      }
    }
  ]
}
```

The JSON response body also includes `paymentRequired` for debugging/compatibility, but clients should support the standard `PAYMENT-REQUIRED` header.

## 5. Buyer/facilitator protocol

After decoding the challenge, the buyer uses `@x402/stellar` to create and sign `paymentPayload` for `paymentRequired.accepts[0]`. The repository's concrete buyer implementation is `packages/agent-sdk/src/index.js`.

Call `POST /verify`:

```json
{
  "paymentPayload": "<signed x402 v2 payment payload object>",
  "paymentRequirements": "<the selected accepts[0] object>"
}
```

Require a response with `isValid: true`. Then call `POST /settle` with the **same body**. Require:

```json
{
  "success": true,
  "transaction": "<64-hex Stellar transaction hash>",
  "network": "stellar:testnet",
  "payer": "G..."
}
```

Retry the original API URL with:

```text
PAYMENT-SIGNATURE: <base64 encoding of the exact signed paymentPayload>
x-settlement-tx: <transaction returned by /settle>
```

Do not rebuild, normalize, or mutate `paymentPayload` between settlement and retry. The facilitator hashes the exact stable JSON structure and binds that digest to the settlement record.

## 6. Seller-side settlement verification

The API sends the retry proof to:

```http
POST https://payments.example.com/verify-settlement
Content-Type: application/json
```

```json
{
  "paymentSignature": "<PAYMENT-SIGNATURE header>",
  "settlementTransaction": "<x-settlement-tx header>"
}
```

The facilitator returns HTTP `200` with either `valid: false` and a reason, or:

```json
{
  "valid": true,
  "settlement": {
    "transaction": "<64-hex hash>",
    "network": "stellar:testnet",
    "payer": "G...",
    "amountAtomic": "100000"
  }
}
```

A valid result means the facilitator has checked all of these invariants:

- signed payload parses as x402 v2, `exact`, `stellar:testnet`
- asset, amount, and recipient match policy
- transaction exists in facilitator settlement storage
- stored payment digest equals the exact retried payment payload digest
- transaction exists and succeeded on Stellar testnet
- transfer asset, amount, recipient, and payer match the settlement

Never accept a transaction merely because a 64-hex hash exists on-chain. Without payload-digest, recipient, amount, asset, network, and payer binding, one payment can unlock unrelated requests.

## 7. Successful API response

After `valid: true`, return the protected payload and:

```text
PAYMENT-RESPONSE: <base64 JSON>
Cache-Control: no-store
```

Decoded example:

```json
{
  "success": true,
  "transaction": "<64-hex hash>",
  "network": "stellar:testnet",
  "payer": "G...",
  "amount": "100000"
}
```

If settlement verification fails or times out, return a fresh `402`; do not expose the resource. If the API's own configuration is absent, use `503`, not `402`, so clients do not attempt an impossible payment.

## 8. Deploy safely

Deploy the Next.js API wherever you normally host it (VM, container platform, or serverless platform) as long as it has outbound HTTPS access to the facilitator and a Node-compatible runtime.

Deploy this repository separately for the stateful facilitator. Its `DATA_DIR` must persist. The API itself is stateless and stores no wallet secret.

Public paths must not require browser sessions, CSRF tokens, CAPTCHA, or bot/user-agent challenges:

```text
GET  <protected API route>
GET  <facilitator>/healthz
GET  <facilitator>/supported
POST <facilitator>/verify
POST <facilitator>/settle
POST <facilitator>/verify-settlement
```

Use HTTPS. Add body/header size limits, rate limiting, request timeouts, structured logs, and alerts. Avoid caching `402` challenges and paid responses.

## 9. Smoke tests

Check facilitator reachability:

```sh
curl --fail https://payments.example.com/healthz
curl --fail https://payments.example.com/supported
```

Check the challenge:

```sh
curl -sS -D /tmp/x402-headers.txt -o /tmp/x402-body.json \
  'https://api.example.com/api/v1/market-prices?product=tomatoes&location=lagos'
cat /tmp/x402-headers.txt
cat /tmp/x402-body.json
```

Decode `PAYMENT-REQUIRED` with Node after copying its header value:

```sh
node -e "console.log(JSON.stringify(JSON.parse(Buffer.from(process.argv[1], 'base64').toString('utf8')), null, 2))" '<header-value>'
```

Verify the decoded recipient is non-empty and exactly your seller public key. Verify network, asset, amount, URL, and sponsored-fee flag.

Malformed settlement verification must fail closed:

```sh
curl -sS https://payments.example.com/verify-settlement \
  -H 'content-type: application/json' \
  --data '{"paymentSignature":"invalid","settlementTransaction":"invalid"}'
```

## 10. Real testnet E2E checklist

1. facilitator `/healthz` and `/supported` are public
2. seller and buyer accounts have testnet USDC trustlines
3. buyer has at least `0.01` testnet USDC
4. settlement and fee-bump accounts have testnet XLM
5. initial API call returns `402` and decodable `PAYMENT-REQUIRED`
6. agent signs the exact challenge
7. `/verify` returns `isValid: true`
8. `/settle` returns `success: true` and a 64-hex transaction
9. transaction appears at `https://stellar.expert/explorer/testnet/tx/<hash>`
10. paid retry sends both proof headers
11. API's `/verify-settlement` call returns `valid: true`
12. API returns `200`, protected data, and decodable `PAYMENT-RESPONSE`
13. replay attempts are rejected by the facilitator

The repository's live flow can be run with configured testnet credentials using:

```sh
npm run test:testnet
```
