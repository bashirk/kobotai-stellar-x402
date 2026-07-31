# RFP Mapping

| Requirement | Implementation |
|---|---|
| x402 facilitator | `apps/facilitator/src/server.js` |
| Testnet settlement flow | `POST /settle` + settlement records |
| Sponsored fees | `GET /supported` returns `areFeesSponsored: true` |
| Bazaar discovery | `apps/bazaar/src/server.js` |
| Natural language search | token-based semantic-ish ranking in `searchResources` |
| Automatic resource cataloging | facilitator posts metadata to `/internal/catalog` |
| Protected HTTP resource | `apps/demo-api/src/server.js` |
| MCP interface | `apps/mcp-server/src/server.js` |
| Open source license | `LICENSE` |
