# KobotAI Seller

This app is the KobotAI seller-side resource publisher for the prototype.

It does **not** perform Stellar verification or settlement itself.
Those remain in the generic facilitator.

## What it does

- defines the KobotAI Market Prices API resource metadata
- points Bazaar discovery at `https://kobotai.co/api/v1/market-prices`
- publishes that resource to Bazaar through the generic catalog API

## Notes

- The actual KobotAI endpoint is being deployed separately.
- Until that endpoint is live and returns x402 `402 Payment Required`, the full KobotAI live E2E cannot complete against production.
- Bazaar and facilitator remain generic and reusable by other sellers.
