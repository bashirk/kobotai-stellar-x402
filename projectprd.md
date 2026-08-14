# Stellar x402 + Bazaar Prototype PRD

**Document Name:** Stellar x402 Bazaar Product Requirements Document (PRD)
**Purpose:** Technical proof-of-capability for Stellar Community Fund (SCF) #45
**Network:** `stellar:testnet` only
**Status:** Prototype
**License:** Apache-2.0
**Primary Objective:** Demonstrate autonomous AI agent discovery → x402 payment requirement → Stellar testnet settlement → paid resource execution without pre-existing integration.

---

## 1. Prototype Thesis & Core Value Proposition

The Stellar Bazaar prototype proves a single foundational proposition:

> **An AI agent can discover a paid service on a Stellar-native Bazaar, invoke it, receive an x402 payment requirement, pay with USDC on Stellar testnet, and receive the service without having a pre-existing integration with that service.**

### 1.1 Complete Interaction Flow

```text
                         AI AGENT
                            │
                            │ "Find tomato prices in Lagos"
                            ▼
                    ┌─────────────────┐
                    │ Stellar Bazaar  │
                    │                 │
                    │ Search          │
                    │ Resource        │
                    │ Pricing         │
                    └────────┬────────┘
                             │
                             │ select resource
                             ▼
                     Paid HTTP API
                (Example Market Price)
                             │
                             │ GET /api/market-price
                             ▼
                       HTTP 402
                             │
                             │ payment requirements (0.01 USDC)
                             ▼
                         AI Agent
                             │
                             │ sign USDC payment authorization
                             ▼
                   x402 Facilitator
                             │
                             │ verify + settle
                             ▼
                    Stellar Testnet
                             │
                             │ on-chain settlement (sponsored fee)
                             ▼
                     Paid HTTP API
                             │
                             │ retry request with proof
                             ▼
                       API Response
               (₦18,500 / crate market price)
```

---

## 2. Mandatory Capability Matrix (P1 – P6)

The prototype delivers **six core mandatory capabilities**:

| ID | Capability | Description | Verification Criteria |
|---|---|---|---|
| **P1** | **Paid HTTP Resource** | Real HTTP API protected by an x402 payment gate middleware. | Returns HTTP 402 with structured payment headers when invoked without valid payment. |
| **P2** | **Stellar Settlement** | Real-time payment verification and settlement on Stellar Testnet. | On-chain settlement transaction generated and verifiable on Stellar Explorer. |
| **P3** | **Bazaar Discovery** | Centralized catalog discovery endpoint for Stellar-native paid resources. | `GET /discovery/resources` lists active x402 endpoints with pricing and metadata. |
| **P4** | **Natural Language Search** | Semantic vector search enabling agents to query intent in natural language. | `GET /discovery/search?q="Find tomato prices"` resolves `example-market-price` API with high relevance score. |
| **P5** | **Automatic Cataloging** | Zero-friction seller onboarding using x402 payment payload metadata extensions. | Resource cataloging occurs automatically upon x402 request/verification flow without manual forms. |
| **P6** | **Agent/MCP Interface** | Model Context Protocol (MCP) server providing standard tools to LLM agents. | MCP tools (`search_bazaar`, `pay_and_call`) enable complete autonomous search-and-pay workflow. |

---

## 3. Explicit Non-Goals (Out of Scope for Prototype)

To maintain technical credibility and rapid delivery, the following features are explicitly excluded from the prototype and reserved for the full SCF Grant Scope:

* **Stellar Mainnet Deployment** (Testnet only)
* **`upto` Payment Schemes** (Exact payment scheme only)
* **Soroban On-Chain Registry Contracts** (Postgres + pgVector database for prototype catalog)
* **Kubernetes Orchestration & Production Multi-region HA**
* **Complex Multi-tenant Authentication & Authorization**
* **Seller Billing & Multi-tenant Payout Dashboards**
* **Facilitator Marketplace & Multi-facilitator Routing**
* **Multiple Payment Assets** (USDC on Stellar Testnet only)
* **Batch Settlement & Deferred Auth-Capture**
* **Mobile Applications & Native Mobile Wallets**

---

## 4. Codebase Reuse & Asset Sharing Strategy (Reusable Assets)

To ensure rapid prototype bootstrapping without copying monolithic clutter, code assets from an existing application are shared across **three explicit levels of reuse**:

```text
               ┌──────────────────────────────────────────────┐
               │    LEVEL 1: Definitely Reuse                 │
               │    Tooling, Docker, DB, CI/CD, TS Config     │
               └──────────────────────┬───────────────────────┘
                                      │
               ┌──────────────────────▼───────────────────────┐
               │    LEVEL 2: Reuse Selectively                 │
               │    Generic Packages (@stellar-x402/database, etc) │
               └──────────────────────┬───────────────────────┘
                                      │
               ┌──────────────────────▼───────────────────────┐
               │    LEVEL 3: Don't Reuse                      │
               │    Decouple Auth, CRM, Billing, Sales Logic  │
               └──────────────────────────────────────────────┘
```

### 4.1 Level 1: Definitely Reuse (Infrastructure, Tooling & Configs)
Re-use exactly existing configurations, scripts, and infrastructure directly so there is zero need to reinvent established developer experience patterns:

* **TypeScript Conventions:** Copy compiler strict mode & path aliases directly from [tsconfig.json](file:///Users/bashirk/Documents/code/stellar-x402/tsconfig.json).
* **Node & Package Manager:** Lock Node version (v20 LTS) and pnpm workspace structure from [package.json](file:///Users/bashirk/Documents/code/stellar-x402/package.json) and [pnpm-lock.yaml](file:///Users/bashirk/Documents/code/stellar-x402/pnpm-lock.yaml).
* **PostgreSQL & Vector Infrastructure:** Copy PostgreSQL pool configuration & pgVector extensions from [src/lib/prisma.ts](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/prisma.ts) and [prisma/schema.prisma](file:///Users/bashirk/Documents/code/stellar-x402/prisma/schema.prisma).
* **Redis Client:** Copy Redis connection & key locking mechanisms from [src/lib/redis.ts](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/redis.ts).
* **Docker & Orchestration:** Copy multi-stage build setup from [Dockerfile](file:///Users/bashirk/Documents/code/stellar-x402/Dockerfile) and container setup from [docker-compose.yml](file:///Users/bashirk/Documents/code/stellar-x402/docker-compose.yml).
* **Deployment & Health Checks:** Leverage operational setup guides [AZURE_PROXY_SETUP.md](file:///Users/bashirk/Documents/code/stellar-x402/AZURE_PROXY_SETUP.md), [DEPLOYMENT_SETUP.md](file:///Users/bashirk/Documents/code/stellar-x402/DEPLOYMENT_SETUP.md), and [healthcheck.sh](file:///Users/bashirk/Documents/code/stellar-x402/healthcheck.sh).
* **CI/CD & Environment Patterns:** Mirror environment secret definitions from [.env.prod.template](file:///Users/bashirk/Documents/code/stellar-x402/.env.prod.template) and [.env.sample](file:///Users/bashirk/Documents/code/stellar-x402/.env.sample).
* **Structured Logging:** Adapt lightweight logger utility from [src/lib/logger.ts](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/logger.ts).

### 4.2 Level 2: Reuse Selectively (Generic Utilities & Libraries)
Extract generic, decoupled utility wrappers into clean internal workspace packages without pulling in application code:

* **`@stellar-x402/database`**: Extracted from [src/lib/prisma.ts](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/prisma.ts) to manage connection pooling and vector migrations.
* **`@stellar-x402/ai`**: Extracted from [src/lib/openai.ts](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/openai.ts), [src/lib/azure-openai.ts](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/azure-openai.ts), and [src/lib/ai/](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/ai/) to provide standardized OpenAI/Azure OpenAI embeddings and completions.
* **`@stellar-x402/stellar`**: Shared Stellar Horizon RPC client and transaction helper library.

### 4.3 Level 3: Don't Reuse (Decoupled Application Logic)
To maintain a lean, RFP-focused prototype, strictly isolate the prototype from product-specific logic:

* **No User & Organization Auth:** Exclude multi-tenant user models, Clerk auth middleware ([src/middleware.ts](file:///Users/bashirk/Documents/code/stellar-x402/src/middleware.ts), [src/lib/auth.ts](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/auth.ts), [clerk-user-mapping.json](file:///Users/bashirk/Documents/code/stellar-x402/clerk-user-mapping.json)).
* **No Billing & Subscriptions:** Exclude Stripe checkout and subscription management ([src/lib/checkout/](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/checkout/)).
* **No CRM & Email Autopilot:** Exclude nurture workers, sequence schedulers, and email generators ([src/lib/nurture-sequence-utils.ts](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/nurture-sequence-utils.ts), [scripts/nurture-sequence-worker.ts](file:///Users/bashirk/Documents/code/stellar-x402/scripts/nurture-sequence-worker.ts)).
* **No Third-Party Messaging Platforms:** Exclude WhatsApp / Baileys integration ([src/lib/whatsapp-automation.ts](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/whatsapp-automation.ts)), TikTok publisher ([src/lib/tiktok.ts](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/tiktok.ts)), and Gmail OAuth ([src/lib/gmail-auth.ts](file:///Users/bashirk/Documents/code/stellar-x402/src/lib/gmail-auth.ts)).
* **No Proprietary Sales Engines:** Exclude LinkedIn scrapers and abandoned checkout processing ([workers/linkedin-scraper-worker.ts](file:///Users/bashirk/Documents/code/stellar-x402/workers/linkedin-scraper-worker.ts), [workers/abandoned-checkout-worker.ts](file:///Users/bashirk/Documents/code/stellar-x402/workers/abandoned-checkout-worker.ts)).

---

## 5. Repository & Monorepo Topology

```text
stellar-x402/
├── apps/
│   ├── facilitator/       # Stellar x402 Facilitator (@x402/stellar wrapper)
│   ├── bazaar/            # Discovery & semantic search engine (Postgres + pgVector)
│   ├── demo-api/          # Example Market Intelligence API (x402 protected)
│   ├── mcp-server/        # Model Context Protocol server for AI agents
│   └── demo-agent/        # CLI & Web demo execution agent
├── packages/
│   ├── seller-sdk/        # Seller x402 middleware & discovery registration helper
│   └── agent-sdk/         # Agent x402 signing & facilitator client helper
├── examples/
│   └── market-price-api/  # Standalone example integration
├── docs/
│   ├── architecture.md    # System architecture details
│   ├── seller.md          # Seller integration guide
│   ├── agent.md           # Agent developer guide
│   ├── rfp-mapping.md     # SCF #45 RFP mapping matrix
│   └── testnet.md         # Testnet wallet setup & faucet guide
├── docker-compose.yml     # Local orchestration (DB, Redis, Services)
├── .env.example
├── LICENSE                # Apache-2.0
└── README.md
```

---

## 6. System Components Specification

### 6.1 Component 1: Stellar x402 Facilitator

Built as a thin wrapper leveraging `@x402/stellar` without re-implementing core Stellar cryptography or transaction construction.

#### Core Facilitator Endpoints

##### 1. `GET /supported`
Returns capabilities conforming strictly to x402 protocol specification v2:
```json
{
  "kinds": [
    {
      "x402Version": 2,
      "scheme": "exact",
      "network": "stellar:testnet",
      "asset": "USDC",
      "extra": {
        "areFeesSponsored": true
      }
    }
  ]
}
```

##### 2. `POST /verify`
Validates signed payment payload prior to on-chain execution.

* **Validations Required:** `x402Version`, `scheme`, `network`, `asset`, `amount`, `recipient`, `authorization`, `signature`, `expiration`.
* **Success Response:**
  ```json
  { "valid": true }
  ```
* **Failure Response:**
  ```json
  {
    "valid": false,
    "reason": "PAYMENT_INVALID"
  }
  ```
  *(Note: `reason` must never be null or empty).*

##### 3. `POST /settle`
Submits signed transaction payload to Stellar Testnet horizon/rpc server.

* **Success Response:**
  ```json
  {
    "success": true,
    "transaction": "3389e9f0f73b644f..."
  }
  ```

#### Fee Sponsorship & Wallets
* **Sponsored Fees:** The facilitator sponsors transaction fees in XLM. The buyer agent holds USDC only and requires zero XLM balances to execute purchases.
* **Testnet Accounts:**
  * `Facilitator Wallet`: Holds XLM for fee sponsorship and transaction submission.
  * `Seller Wallet`: Holds Stellar USDC trustline to receive payments.
  * `Agent / Buyer Wallet`: Funded with Testnet USDC to execute requests.

---

### 6.2 Component 2: Demo Paid API (Example Market Intelligence)

A commercial API connecting the prototype directly to **the example application's commerce & market intelligence thesis**.

#### Service Endpoint
`GET /api/market-price`

#### Request Parameters
* `product` (string, required): e.g., `"tomatoes"`
* `location` (string, required): e.g., `"lagos"`

#### Pricing & Payment Specifications
* **Price:** `0.01 USDC`
* **Network:** `stellar:testnet`
* **Scheme:** `exact`

#### Execution Workflow
1. Unauthenticated Request:
   ```http
   GET /api/market-price?product=tomatoes&location=lagos HTTP/1.1
   Host: demo.kobot.ai
   ```
2. Gate Middleware Intercepts & Returns HTTP 402:
   ```http
   HTTP/1.1 402 Payment Required
   Content-Type: application/json
   WWW-Authenticate: X402 scheme="exact", network="stellar:testnet", asset="USDC", amount="0.01", payTo="GSELLER..."
   ```
3. Paid Request (Includes payment header/token verified by Facilitator):
   ```http
   HTTP/1.1 200 OK
   Content-Type: application/json

   {
     "product": "tomatoes",
     "location": "lagos",
     "averagePrice": 18500,
     "currency": "NGN",
     "unit": "crate",
     "source": "Example Demo Market Data",
     "settlementTx": "3389e9f0f73b644f..."
   }
   ```

---

### 6.3 Component 3: Stellar Bazaar & Automatic Cataloging

A minimal discovery engine providing cataloging and natural language search.

#### Automatic Cataloging Protocol (P5)
Sellers do not complete manual dashboard forms. When a client invokes an x402-protected endpoint:
1. The x402 payment header includes embedded Bazaar metadata annotations (`name`, `description`, `parameters`, `tags`).
2. Upon processing `/verify`, the Facilitator automatically passes discovery metadata to the Bazaar catalog pipeline.
3. The Bazaar verifies metadata schema, computes text embeddings, and updates the `resources` table.

#### Database Schema (`resources` table in PostgreSQL)
```sql
CREATE TABLE resources (
  id VARCHAR(64) PRIMARY KEY,
  url TEXT NOT NULL,
  type VARCHAR(32) NOT NULL DEFAULT 'http',
  name VARCHAR(128) NOT NULL,
  description TEXT NOT NULL,
  network VARCHAR(64) NOT NULL,
  pay_to VARCHAR(64) NOT NULL,
  asset VARCHAR(32) NOT NULL,
  price VARCHAR(32) NOT NULL,
  route_template TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  embedding vector(1536),
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
```

#### Bazaar Endpoints

##### 1. `GET /discovery/resources`
List active resources on testnet.
```json
{
  "items": [
    {
      "id": "example-market-price",
      "type": "http",
      "name": "Example Market Price API",
      "description": "Provides market price information for agricultural products in Nigerian cities.",
      "network": "stellar:testnet",
      "asset": "USDC",
      "price": "0.01"
    }
  ],
  "pagination": { "limit": 20, "offset": 0 }
}
```

##### 2. `GET /discovery/search`
Semantic query execution endpoint.
```http
GET /discovery/search?q=Find an API for tomato prices in Lagos HTTP/1.1
```
Response:
```json
{
  "items": [
    {
      "id": "example-market-price",
      "name": "Example Market Price API",
      "description": "Provides market price information for agricultural products in Nigerian cities.",
      "relevance": 0.94,
      "network": "stellar:testnet",
      "asset": "USDC",
      "price": "0.01"
    }
  ],
  "partialResults": false
}
```

---

### 6.4 Component 4: Model Context Protocol (MCP) Server

Exposes two primary tools to LLM agents:

#### Tool 1: `search_bazaar`
* **Input Schema:**
  ```json
  {
    "type": "object",
    "properties": {
      "query": { "type": "string", "description": "Natural language query describing required data/service." }
    },
    "required": ["query"]
  }
  ```
* **Function:** Queries Bazaar `/discovery/search` and returns candidate resources with pricing, schemas, and resource IDs.

#### Tool 2: `pay_and_call`
* **Input Schema:**
  ```json
  {
    "type": "object",
    "properties": {
      "resourceId": { "type": "string" },
      "parameters": { "type": "object" }
    },
    "required": ["resourceId", "parameters"]
  }
  ```
* **Function:** Encapsulates end-to-end execution:
  `Resolve Resource -> Call API -> Receive HTTP 402 -> Sign USDC Auth -> Submit to Facilitator Settle -> Re-query API -> Return Final Data Payload`.

---

## 7. Reviewer UI & Verification Experience

### 7.1 Interactive Search & Execution Page
A simple single-page web UI allowing reviewers to run the end-to-end agent flow directly in browser:
* Search input bar pre-populated with: `"Find an API for tomato prices in Lagos"`.
* Card displaying discovery result: `Example Market Price API`, `$0.01 USDC`, `Stellar Testnet`.
* Single-click **"Run Autonomous Agent"** action button.

### 7.2 Transaction Verification View
Displays real-time step-by-step telemetry as the agent executes:
1. `[✓] Bazaar Search: Resolved example-market-price`
2. `[✓] API Invocation: Received HTTP 402 (0.01 USDC required)`
3. `[✓] Stellar Signing: Signed USDC payment payload`
4. `[✓] Facilitator Verification: Verified signature & funds`
5. `[✓] Stellar Settlement: Tx 3389e9f0f73b644f...`
6. `[✓] Final Response: ₦18,500 / crate`
7. Direct clickable link: **[View Settlement on Stellar Expert Testnet Explorer](https://stellar.expert/explorer/testnet/tx/3389e9f0f73b644f...)**

---

## 8. Conformance Test Suite (Automated Verification)

The prototype includes an automated integration test suite confirming protocol strictness:

| Test ID | Scenario | Expected Outcome |
|---|---|---|
| **TEST-01** | Valid Payment Payload Verification | `/verify` returns `{ "valid": true }` |
| **TEST-02** | Modified Amount Tampering | `/verify` returns `{ "valid": false, "reason": "PAYMENT_INVALID" }` |
| **TEST-03** | Recipient Address Tampering | `/verify` returns `{ "valid": false, "reason": "PAYMENT_INVALID" }` |
| **TEST-04** | Expired Payment Authorization | `/verify` returns `{ "valid": false, "reason": "PAYMENT_EXPIRED" }` |
| **TEST-05** | On-Chain Settlement Submission | `/settle` returns `{ "success": true, "transaction": "<hash>" }` |
| **TEST-06** | Natural Language Bazaar Discovery | Query `"tomato prices"` returns `example-market-price` API |
| **TEST-07** | Automatic Cataloging from Payload | Payment metadata dynamically registers new endpoint in Bazaar DB |
| **TEST-08** | End-to-End Autonomous Agent Flow | Agent query → discovery → 402 → Stellar payment → settled API response |

---

## 9. RFP Conformance & Grant Scope Boundary

### 9.1 RFP Requirement Mapping Matrix

| Stellar Community Fund RFP Requirement | Prototype Implementation Evidence | Prototype Scope vs. Grant Scope |
|---|---|---|
| **x402 Stellar Facilitator** | `/supported`, `/verify`, `/settle` endpoints | **Prototype:** Basic v2 facilitator<br>**Grant:** Multi-asset, high-throughput, redundant RPC |
| **Stellar Testnet Settlement** | Real-time Horizon settlement | **Prototype:** Testnet USDC<br>**Grant:** Mainnet USDC, Soroban, custom assets |
| **Sponsored Transaction Fees** | Facilitator XLM fee sponsorship | **Prototype:** Single facilitator sponsorship<br>**Grant:** Dynamic fee market & pool sponsorship |
| **Bazaar Discovery Engine** | `/discovery/resources` endpoint | **Prototype:** Postgres catalog<br>**Grant:** Decentralized Soroban registry & P2P network |
| **Semantic Natural Language Search** | `/discovery/search` (pgVector) | **Prototype:** Single-node vector search<br>**Grant:** Multi-index hybrid search & ranking models |
| **Automatic Resource Cataloging** | x402 metadata extraction | **Prototype:** Payment header metadata indexing<br>**Grant:** Continuous crawler & automatic health monitoring |
| **Protected HTTP Resources** | Example Market Price API | **Prototype:** Single demo market API<br>**Grant:** Seller SDK package for Next.js, Express, Fastify |
| **MCP Server Interface** | `search_bazaar`, `pay_and_call` | **Prototype:** 2 core MCP tools<br>**Grant:** Complete MCP toolset & LangChain/LlamaIndex plugins |
| **Open Source Licensing** | Apache-2.0 License | **Prototype:** Complete open repository<br>**Grant:** Maintenance, community governance & docs |

---

## 10. Next Steps & Implementation Roadmap

1. **Phase 1: Facilitator & Wallet Setup** — Configure `@x402/stellar`, set up testnet accounts for Facilitator, Seller, and Agent.
2. **Phase 2: Demo Paid API & x402 Middleware** — Implement `GET /api/market-price` and attach 402 middleware with discovery metadata.
3. **Phase 3: Stellar Bazaar & Vector Search** — Initialize Postgres + pgVector schema, implement `/discovery/resources` and `/discovery/search`.
4. **Phase 4: MCP Server & Agent Runner** — Build MCP tools (`search_bazaar`, `pay_and_call`) and wrap in CLI / Web runner.
5. **Phase 5: Conformance Tests & Verifiable Demo UI** — Execute TEST-01 through TEST-08 and build the transaction verification UI.
