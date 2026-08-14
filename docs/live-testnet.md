# Live Stellar Testnet Runbook

This runbook is for the **real** `npm run test:testnet` acceptance path.

It is intentionally strict:

- it requires real wallet configuration
- it must settle on `stellar:testnet`
- it must use real testnet USDC
- it independently verifies the resulting on-chain transaction before the paid API response is accepted

## Current payment parameters

- Network: `stellar:testnet`
- Asset: `USDC`
- Amount: `0.01 USDC`
- Stellar testnet USDC issuer: `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`
- Stellar testnet USDC contract address: `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`

## 1. Generate wallets

Generate the four required wallets with:

```sh
npm run setup:testnet
```

This script will:

- generate wallets if they are missing
- friendbot-fund the accounts with testnet XLM
- establish the seller and buyer USDC trustlines
- write a suggested env block to:

```text
.tmp/generated-testnet-wallets.env
```

Required accounts:

- buyer
- seller
- facilitator settlement signer
- facilitator fee-bump signer

## 2. Establish trustlines

`npm run setup:testnet` already establishes the required USDC trustlines for:

- buyer
- seller

If you prefer to verify manually, inspect each account on testnet and confirm a `USDC` trustline exists with issuer:

```text
GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
```

## 3. Fund the buyer with Stellar testnet USDC

The buyer must hold at least `0.01 USDC` on Stellar testnet before `npm run test:testnet` will proceed.

Get testnet USDC for the **buyer** account from the Circle faucet:

- Faucet: `https://faucet.circle.com`
- Network: `Stellar Testnet`
- Asset: `USDC`

Use the generated buyer public key shown by `npm run setup:testnet` or the `BUYER_WALLET_ID` in your local `.env`.

## 4. Required `.env` variables

Put these values in your local `.env`:

```env
SELLER_WALLET_SECRET=
SELLER_WALLET_ID=
BUYER_WALLET_SECRET=
BUYER_WALLET_ID=
FACILITATOR_SETTLEMENT_SECRET=
FACILITATOR_SETTLEMENT_ID=
FACILITATOR_FEE_BUMP_SECRET=
FACILITATOR_FEE_BUMP_ID=
```

Optional overrides:

```env
STELLAR_RPC_URL=https://soroban-testnet.stellar.org
STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org
```

Important:

- do **not** enable `USE_MOCK_STELLAR`
- `npm run test:testnet` will fail if the real config is missing
- `npm run test:testnet` will fail if the buyer does not have the required testnet USDC balance
- `npm run test:testnet` will fail if the buyer or seller trustline is missing

## 5. Run the strict live E2E test

Run:

```sh
npm run test:testnet
```

The test will:

1. load the real wallet configuration
2. fail fast if the live testnet prerequisites are missing
3. request the protected resource and receive `402 Payment Required`
4. sign the real Stellar x402 payload with the buyer wallet
5. call facilitator `/verify`
6. call facilitator `/settle`
7. require `/settle` to return a real Stellar transaction hash
8. independently query Stellar testnet
9. verify all of the following before the paid retry is accepted:
   - transaction exists
   - transaction is successful
   - correct network
   - correct asset
   - expected payment amount
   - expected seller recipient
   - expected buyer payer/source of funds
   - settlement result is linked to the actual transaction
10. retry the protected API only after the real settlement has been verified

At the moment, the strict testnet acceptance path uses the local Example-style protected fixture in `tests/fixtures/local-market-price-api.js` while the real `https://api.example.com/api/v1/market-prices` endpoint is still being deployed. The Stellar settlement itself is still fully real on testnet.

Successful output includes:

```text
REAL STELLAR TESTNET TRANSACTION: <hash>
EXPLORER: <url>
```

## 6. Verify the resulting transaction manually

After the test prints the transaction hash, open the explorer URL or inspect manually in Stellar Expert:

```text
https://stellar.expert/explorer/testnet/tx/<hash>
```

Verify:

- the transaction is on **testnet**
- the transaction status is successful
- the transfer is for `0.01 USDC`
- the recipient is the configured seller account
- the payer/source of funds is the configured buyer account

## 7. Optional: check the ledger manually with Horizon / RPC

You can also inspect the transaction programmatically.

Example Horizon query:

```text
https://horizon-testnet.stellar.org/transactions/<hash>
```

Example RPC endpoint:

```text
https://soroban-testnet.stellar.org
```

The acceptance criterion is **not** just “a hash was returned.”
The transaction must be found on Stellar testnet and must match the expected x402 settlement details.
