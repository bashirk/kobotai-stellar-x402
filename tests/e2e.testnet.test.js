import 'dotenv/config';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startBazaarServer } from '../apps/bazaar/src/server.js';
import { startFacilitatorServer } from '../apps/facilitator/src/server.js';
import { runAutonomousFlow } from '../packages/agent-sdk/src/index.js';
import { startLocalMarketPriceApiServer } from './fixtures/local-market-price-api.js';
import { assertRealStellarConfig, assertTestnetReadiness, resolveEnv, X402_CONFIG } from '../packages/seller-sdk/src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const runId = Date.now();
const basePort = 4200 + Math.floor(Math.random() * 2000);
const dataDir = path.join(__dirname, '..', '.tmp', `e2e-testnet-${runId}`);
const testEnvOverrides = {
  DATA_DIR: dataDir,
  FACILITATOR_PORT: basePort + 1,
  BAZAAR_PORT: basePort + 2,
  DEMO_API_PORT: basePort + 3,
  DEMO_AGENT_PORT: basePort + 5,
  FACILITATOR_BASE_URL: `http://127.0.0.1:${basePort + 1}`,
  BAZAAR_BASE_URL: `http://127.0.0.1:${basePort + 2}`,
  DEMO_API_BASE_URL: `http://127.0.0.1:${basePort + 3}`,
  DEMO_AGENT_BASE_URL: `http://127.0.0.1:${basePort + 5}`,
};
const baseEnv = resolveEnv(testEnvOverrides);

const servers = [];
let readiness;
let setupPromise;

async function ensureTestStackStarted() {
  if (!setupPromise) {
    setupPromise = (async () => {
      assertRealStellarConfig(testEnvOverrides);
      readiness = await assertTestnetReadiness(testEnvOverrides);

      await rm(dataDir, { recursive: true, force: true });
      await mkdir(dataDir, { recursive: true });
      servers.push(await startBazaarServer(testEnvOverrides));
      servers.push(await startFacilitatorServer(testEnvOverrides));
      servers.push(await startLocalMarketPriceApiServer(testEnvOverrides));
    })();
  }

  return setupPromise;
}

before(async () => {
  await ensureTestStackStarted();
});

after(async () => {
  await Promise.all(
    servers.map(
      (server) => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
    ),
  ).catch(() => undefined);

  await rm(dataDir, { recursive: true, force: true });
});

test('TESTNET-E2E agent -> bazaar -> 402 -> sign -> verify -> settle -> retry -> paid response', async () => {
  await ensureTestStackStarted();

  const result = await runAutonomousFlow({
    query: 'Find an API that provides tomato prices in Lagos.',
    parameters: { product: 'tomatoes', location: 'lagos' },
    bazaarBaseUrl: baseEnv.bazaarBaseUrl,
    facilitatorBaseUrl: baseEnv.facilitatorBaseUrl,
    envOverrides: testEnvOverrides,
  });

  assert.equal(result.resource.id, 'example-market-prices');
  assert.equal(result.resource.name, 'Example Market Prices API');
  assert.ok(result.resource.url.endsWith('/api/v1/market-prices'));
  assert.ok(result.invokedUrl.startsWith(`${testEnvOverrides.DEMO_API_BASE_URL}/api/v1/market-prices`));
  assert.equal(result.payment.asset, 'USDC');
  assert.equal(result.payment.network, 'stellar:testnet');
  assert.equal(result.verificationStatus, 'verified');
  assert.equal(result.settlementStatus, 'settled');
  assert.equal(result.verifiedBeforePaidRetry, true);

  assert.match(result.transactionHash, /^[A-Fa-f0-9]{64}$/);
  assert.ok(result.explorerUrl.includes(result.transactionHash));

  assert.equal(result.transactionVerification.exists, true);
  assert.equal(result.transactionVerification.successful, true);
  assert.equal(result.transactionVerification.network, 'stellar:testnet');
  assert.equal(result.transactionVerification.networkPassphrase, 'Test SDF Network ; September 2015');
  assert.equal(result.transactionVerification.validations.hash, true);
  assert.equal(result.transactionVerification.validations.network, true);
  assert.equal(result.transactionVerification.validations.success, true);
  assert.equal(result.transactionVerification.validations.asset, true);
  assert.equal(result.transactionVerification.validations.amount, true);
  assert.equal(result.transactionVerification.validations.recipient, true);
  assert.equal(result.transactionVerification.validations.payer, true);
  assert.equal(result.transactionVerification.validations.linkedToSettlement, true);

  assert.equal(result.transactionVerification.transferEvent?.asset, readiness.expectedUsdcAsset);
  assert.equal(result.transactionVerification.transferEvent?.amountAtomic, String(X402_CONFIG.amountAtomic));
  assert.equal(result.transactionVerification.transferEvent?.to, readiness.sellerPublicKey);
  assert.equal(result.transactionVerification.transferEvent?.from, readiness.buyerPublicKey);

  assert.equal(result.settlement.transaction, result.transactionHash);
  assert.equal(result.result.settlementTx, result.transactionHash);
  assert.equal(result.result.source, 'Example Market Prices API');
  assert.equal(result.result.averagePrice, 18500);

  console.log(`REAL STELLAR TESTNET TRANSACTION: ${result.transactionHash}`);
  console.log(`EXPLORER: ${result.explorerUrl}`);
});
