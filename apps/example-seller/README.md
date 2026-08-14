# Example seller catalog publisher

This app publishes generic market-price resource metadata into the prototype Bazaar catalog. It is a discovery example, not the protected API implementation.

It does **not** verify or settle Stellar payments. Those responsibilities remain in the facilitator.

- configure the endpoint with `SELLER_RESOURCE_URL`
- inspect the published metadata at `/resource`
- use `examples/nextjs-compatible-api/` for a complete protected Next.js endpoint
- follow `docs/compatible-api.md` for the wire contract
