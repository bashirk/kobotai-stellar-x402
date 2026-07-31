# Seller Guide

A seller exposes a protected endpoint by:

1. Returning HTTP `402` with a challenge built from `createPaymentChallenge`
2. Embedding Bazaar metadata (`name`, `description`, `parameters`, `tags`, `url`)
3. Verifying `x-payment` and `x-settlement-tx` on the paid retry

The demo implementation is in `apps/demo-api/src/server.js`.
