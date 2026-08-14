# RFP Mapping

| Requirement | Implementation |
|---|---|
| x402 facilitator | `apps/facilitator/src/server.js` |
| Testnet settlement flow | `POST /settle` + settlement records |
| Sponsored fees | `GET /supported` returns `areFeesSponsored: true` |
| Bazaar discovery | `apps/bazaar/src/server.js` |
| Natural language search | token-based semantic-ish ranking in `searchResources` |
| Automatic resource cataloging | seller publisher and facilitator both use generic `/internal/catalog` |
| Example seller publisher | `apps/example-seller/src/server.js` |
| Strict protected HTTP test fixture | `tests/fixtures/local-market-price-api.js` |
| MCP interface | `apps/mcp-server/src/server.js` |
| Open source license | `LICENSE` |
