# Facilitator deployment

Deploy this repository when you want to operate the Stellar testnet payment facilitator. The protected API is a separate deployment; it only needs the facilitator URL and seller public address.

## 1. Create the testnet wallets

The roles are deliberately separate:

- **seller**: receives USDC; its public key becomes both `SELLER_WALLET_ID` and the API's `X402_SELLER_STELLAR_ADDRESS`
- **settlement signer**: submits the Soroban settlement
- **fee-bump signer**: sponsors transaction fees
- **buyer**: belongs to the client/agent, never the deployed facilitator

For local/test credentials, run from this repository:

```sh
npm ci
npm run setup:testnet
```

The script creates and funds testnet accounts, establishes the required testnet USDC trustlines, and writes generated values to `.tmp/generated-testnet-wallets.env`. Copy the **seller public key**, not its secret, into the protected API:

```env
X402_SELLER_STELLAR_ADDRESS=G...
```

Fund the buyer with testnet USDC at <https://faucet.circle.com> (asset `USDC`, network `Stellar Testnet`). The seller and buyer must have USDC trustlines; all transaction-signing/sponsoring accounts need testnet XLM.

For a long-lived deployment, generate and custody the seller, settlement, and fee-bump keys using your normal secret manager/HSM process instead of committing the generated file. This repository is testnet-only.

## 2. Install the facilitator

Install the repository at `/opt/stellar-x402` and dependencies as the service user:

```sh
cd /opt/stellar-x402
npm ci --omit=dev
```

Create `/etc/stellar-x402.env`, owned by root and mode `0600`:

```env
NODE_ENV=production
FACILITATOR_PORT=4001
FACILITATOR_BASE_URL=https://payments.example.com
DATA_DIR=/var/lib/stellar-x402

SELLER_WALLET_ID=<seller testnet public key>
FACILITATOR_SETTLEMENT_ID=<settlement signer public key>
FACILITATOR_SETTLEMENT_SECRET=<settlement signer secret>
FACILITATOR_FEE_BUMP_ID=<fee sponsor public key>
FACILITATOR_FEE_BUMP_SECRET=<fee sponsor secret>

STELLAR_RPC_URL=https://soroban-testnet.stellar.org
STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org
USE_MOCK_STELLAR=false
```

`SELLER_WALLET_SECRET` and `BUYER_WALLET_SECRET` are not required by the deployed facilitator. The seller web application must never receive any wallet secret.

Create durable storage:

```sh
sudo install -d -o stellar-x402 -g stellar-x402 -m 0700 /var/lib/stellar-x402
sudo chown root:root /etc/stellar-x402.env
sudo chmod 0600 /etc/stellar-x402.env
```

`DATA_DIR/settlements.json` binds a signed payment payload to its settled transaction. Losing it makes previous paid retries unverifiable. Do not use ephemeral container/serverless storage. Do not run multiple replicas against independent files; use one instance or replace the file store with shared transactional storage.

## 3. Run under systemd

Create `/etc/systemd/system/stellar-x402-facilitator.service`:

```ini
[Unit]
Description=Stellar x402 facilitator
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=stellar-x402
Group=stellar-x402
WorkingDirectory=/opt/stellar-x402
EnvironmentFile=/etc/stellar-x402.env
ExecStart=/usr/bin/node apps/facilitator/src/server.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/stellar-x402

[Install]
WantedBy=multi-user.target
```

Use the actual output of `command -v node` if Node is not `/usr/bin/node`, then start it:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now stellar-x402-facilitator
sudo systemctl status stellar-x402-facilitator --no-pager
curl --fail http://127.0.0.1:4001/healthz
```

## 4. Expose it through nginx

This example gives the facilitator its own hostname, `payments.example.com`:

```nginx
server {
    listen 443 ssl http2;
    server_name payments.example.com;

    # Configure your normal TLS certificate directives here.

    location / {
        proxy_pass http://127.0.0.1:4001;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 5s;
        proxy_read_timeout 90s;
        client_max_body_size 128k;
    }
}
```

Alternatively, mount it below a path and strip the prefix:

```nginx
location = /x402-facilitator {
    return 308 /x402-facilitator/;
}

location /x402-facilitator/ {
    proxy_pass http://127.0.0.1:4001/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 90s;
    client_max_body_size 128k;
}
```

The following routes must be publicly callable without browser authentication, cookies, CSRF checks, CAPTCHA, user-agent blocking, or bot challenges:

```text
GET  /healthz
GET  /supported
POST /verify
POST /settle
POST /verify-settlement
```

Apply TLS, request-size limits, rate limits, timeouts, and observability, but allow non-browser agents. Validate and reload:

```sh
sudo nginx -t
sudo systemctl reload nginx
curl --fail https://payments.example.com/healthz
curl --fail https://payments.example.com/supported
```

## 5. Configure the protected API

Set these server-side values in the API deployment:

```env
X402_FACILITATOR_URL=https://payments.example.com
X402_SELLER_STELLAR_ADDRESS=<same public key as facilitator SELLER_WALLET_ID>
```

The current facilitator instance enforces its configured seller address and the repository's configured price (`100000` atomic units, or `0.01 USDC`). APIs using a different recipient or price need a separately configured instance or a deliberate multi-tenant policy/storage extension.

Build the API using `docs/compatible-api.md` and `examples/nextjs-compatible-api/`.
