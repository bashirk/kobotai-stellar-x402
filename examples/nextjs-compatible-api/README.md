# Compatible Next.js API example

Copy these files into a Next.js App Router project:

```text
src/lib/x402.ts
src/app/api/v1/market-prices/route.ts
```

Change the canonical URL, resource metadata, price, query validation, and protected response for your API. Keep the payment protocol fields and remote `/verify-settlement` check intact.

The application requires server-side environment variables:

```env
X402_FACILITATOR_URL=https://payments.example.com
X402_SELLER_STELLAR_ADDRESS=<seller Stellar testnet public key>
```

See `../../docs/compatible-api.md` for the full integration and deployment process.
