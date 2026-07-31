# Testnet Notes

This prototype now uses **real Stellar testnet settlement**.

## Network

- Network: `stellar:testnet`
- Asset symbol: `USDC`
- SEP-41 contract: `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
- Classic issuer (trustline setup): `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`

## Required accounts

- buyer
- seller
- facilitator settlement signer
- facilitator fee-bump signer

The buyer and seller need USDC trustlines. The buyer needs testnet USDC. The facilitator accounts only need XLM.

## Setup flow

1. Run `npm run setup:testnet`
2. Copy the generated env block into `.env`
3. Request Stellar Testnet USDC for the buyer wallet from https://faucet.circle.com
4. Start the services with `npm run dev:all`
5. Run `npm run test:testnet` or open the reviewer UI

## Verification requirement

The prototype is only considered complete when the returned transaction hash can be found on Stellar testnet.
