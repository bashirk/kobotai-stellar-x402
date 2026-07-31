# Facilitator

Implements the PRD facilitator endpoints:

- `GET /supported`
- `POST /verify`
- `POST /settle`

This service now uses `@x402/stellar` + Stellar SDK integration for real Stellar testnet verification and settlement.

## Behavior

- `GET /supported` advertises x402 v2 / `exact` / `stellar:testnet`
- `POST /verify` validates a real Stellar x402 payment payload
- `POST /settle` submits a real Stellar testnet transaction and returns the actual transaction hash
- settlement uses a fee-bump signer so the buyer only needs the payment asset
- successful settlements are persisted for replay protection and paid-resource retries
