# Demo API

`GET /api/market-price` is the protected paid HTTP resource for the prototype.

## Behavior

- Without payment, it returns a genuine x402 v2 `402 Payment Required` declaration in the `PAYMENT-REQUIRED` header.
- The buyer signs real Stellar USDC auth entries off the challenge.
- The facilitator verifies and settles that payload on Stellar testnet.
- The paid retry succeeds only when the settlement transaction exists on Stellar testnet and matches the signed payload.
