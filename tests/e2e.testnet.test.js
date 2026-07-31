import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startBazaarServer } from '../apps/bazaar/src/server.js';
import { startDemoApiServer } from '../apps/demo-api/src/server.js';
import { startFacilitatorServer } from '../apps/facilitator/src/server.js';
import { runAutonomousFlow } from '../packages/agent-sdk/src/index.js';
import { resolveEnv } from '../packages/seller-sdk/src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, '..', '.tmp', `e2e-testnet-${Date.now()}`);
const baseEnv = resolveEnv({
  DATA_DIR: dataDir,
  FACILITATOR_PORT: 4201,
  BAZAAR_PORT: 4202,
  DEMO_API_PORT: 4203,
  DEMO_AGENT_PORT: 4205,
  FACILITATOR_BASE_URL: 'http://127.0.0.1:4201',
  BAZAAR_BASE_URL: 'http://127.0.0.1:4202',
  DEMO_API_BASE_URL: 'http://127.0.0.1:4203',
  DEMO_AGENT_BASE_URL: 'http://127.0.0.1:4205',
});

const hasRealConfig = Boolean(
  baseEnv.sellerWalletId &&
  baseEnv.buyerWalletSecret &&
  baseEnv.facilitatorSettlementSecret &&
  baseEnv.facilitatorFeeBumpSecret,
);

const servers = [];

before(async () => {
  if (!hasRealConfig) {
    return;
  }

  await rm(dataDir, { recursive: true, force: true });
  await mkdir(dataDir, { recursive: true });
  servers.push(await startBazaarServer(baseEnv));
  servers.push(await startFacilitatorServer(baseEnv));
  servers.push(await startDemoApiServer(baseEnv));
});

after(async () => {
  await Promise.all(
    servers.map(
      (server) => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
    ),
  ).catch(() => undefined);

  await rm(dataDir, { recursive: true, force: true });
});

test('TESTNET-E2E agent -> bazaar -> 402 -> sign -> verify -> settle -> retry -> paid response', { skip: !hasRealConfig }, async () => {
  const result = await runAutonomousFlow({
    query: 'Find an API for tomato prices in Lagos',
    parameters: { product: 'tomatoes', location: 'lagos' },
    bazaarBaseUrl: baseEnv.bazaarBaseUrl,
    facilitatorBaseUrl: baseEnv.facilitatorBaseUrl,
    envOverrides: baseEnv,
  });

  assert.equal(result.resource.id, 'kobotai-market-price');
  assert.equal(result.payment.asset, 'USDC');
  assert.equal(result.payment.network, 'stellar:testnet');
  assert.equal(result.verificationStatus, 'verified');
  assert.equal(result.settlementStatus, 'settled');
  assert.equal(result.transactionVerification.exists, true);
  assert.equal(result.result.averagePrice, 18500);
  assert.match(result.transactionHash, /^[A-Fa-f0-9]{64}$/);
  assert.ok(result.explorerUrl.includes(result.transactionHash));
});
