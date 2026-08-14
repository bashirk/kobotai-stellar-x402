# Facilitator

Implements the Stellar testnet x402 endpoints:

- `GET /healthz`
- `GET /supported`
- `POST /verify`
- `POST /settle`
- `POST /verify-settlement`

`POST /verify` and `POST /settle` accept:

```json
{
  "paymentPayload": { "x402Version": 2, "accepted": {}, "payload": {} },
  "paymentRequirements": {
    "scheme": "exact",
    "network": "stellar:testnet",
    "asset": "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    "amount": "100000",
    "payTo": "G..."
  }
}
```

A protected API calls `POST /verify-settlement` after a paid retry:

```json
{
  "paymentSignature": "<PAYMENT-SIGNATURE header>",
  "settlementTransaction": "<64-hex Stellar transaction hash>"
}
```

Success returns `valid: true` plus transaction, network, payer, and `amountAtomic`.

The service uses `@x402/stellar` for signed-payload verification and settlement, sponsors fees with a fee-bump signer, rejects replays, and verifies the resulting Stellar transfer. `/verify-settlement` binds the exact payment-payload digest to the persisted settlement and rechecks success, network, asset, amount, recipient, and payer on-chain.

`DATA_DIR/settlements.json` is security-critical persistent state. Do not use ephemeral storage or replicas with independent files.

See `../../docs/deployment.md` and `../../docs/compatible-api.md`.
