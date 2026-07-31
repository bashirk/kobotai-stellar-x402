# Architecture

## Components

- **Bazaar**: discovery catalog and natural-language search
- **Demo API**: protected HTTP resource returning a 402 challenge until payment is settled
- **Facilitator**: verifies and settles payment payloads
- **Agent SDK / Demo Agent**: executes the search -> pay -> retry flow
- **MCP Server**: exposes the flow to LLM clients over stdio

```mermaid
flowchart TD
  A[Agent Query] --> B[Bazaar Search]
  B --> C[Protected Demo API]
  C --> D[HTTP 402 Challenge]
  D --> E[Agent Signs Payment]
  E --> F[Facilitator Verify]
  F --> G[Facilitator Settle]
  G --> H[Retry Paid API]
  H --> I[Market Price Response]
  F --> J[Bazaar Auto Catalog]
```

## Storage

The prototype persists:

- `data/resources.json`
- `data/settlements.json`

This keeps the repository runnable from an empty state while preserving a migration path to PostgreSQL + pgVector.
