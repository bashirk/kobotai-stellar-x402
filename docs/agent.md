# Agent Guide

The agent flow implemented in `packages/agent-sdk/src/index.js` is:

1. Search Bazaar
2. Select a resource
3. Call the protected API
4. Receive HTTP 402 challenge
5. Sign payment payload
6. Verify with facilitator
7. Settle with facilitator
8. Retry the API with payment proof

You can run the CLI entrypoint with:

```sh
npm run demo:cli
```
