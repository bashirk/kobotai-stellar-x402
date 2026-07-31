import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  X402_CONFIG,
  buildCatalogEntryFromFacilitatorRequest,
  createPaymentRequired,
  defaultDemoResource,
  ensureDataFiles,
  searchResources,
  upsertResource,
} from '../packages/seller-sdk/src/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('TEST-01 createPaymentRequired emits Stellar x402 v2 exact USDC requirements', async () => {
  const paymentRequired = await createPaymentRequired({
    payTo: 'GTESTSELLERPAYTO1234567890',
    resource: {
      id: 'demo',
      name: 'Demo Resource',
      description: 'Demo',
      resource: 'http://127.0.0.1:4103/api/demo',
      url: 'http://127.0.0.1:4103/api/demo',
    },
  });

  assert.equal(paymentRequired.x402Version, 2);
  assert.equal(paymentRequired.accepts[0].scheme, 'exact');
  assert.equal(paymentRequired.accepts[0].network, 'stellar:testnet');
  assert.equal(paymentRequired.accepts[0].amount, X402_CONFIG.amountAtomic);
  assert.equal(paymentRequired.accepts[0].payTo, 'GTESTSELLERPAYTO1234567890');
  assert.equal(paymentRequired.accepts[0].extra.assetSymbol, 'USDC');
  assert.equal(paymentRequired.accepts[0].extra.areFeesSponsored, true);
});

test('TEST-02 Bazaar search continues to resolve the default KobotAI resource', async () => {
  const dataDir = path.join(__dirname, '..', '.tmp', `unit-${Date.now()}`);
  const env = {
    DATA_DIR: dataDir,
    DEMO_API_BASE_URL: 'http://127.0.0.1:4103',
    SELLER_WALLET_ID: 'GDEFAULTSELLER1234567890',
  };

  await rm(dataDir, { recursive: true, force: true });
  await mkdir(dataDir, { recursive: true });
  await ensureDataFiles(env);
  await upsertResource(defaultDemoResource(env), env);

  const results = await searchResources({ query: 'Find an API for tomato prices in Lagos', limit: 5, offset: 0 }, env);
  assert.equal(results[0].id, 'kobotai-market-price');
  assert.ok(results[0].relevance >= 0.8);

  await rm(dataDir, { recursive: true, force: true });
});

test('TEST-03 catalog conversion preserves resource metadata for Bazaar auto-registration', () => {
  const resource = buildCatalogEntryFromFacilitatorRequest(
    {
      resource: {
        id: 'okra-api',
        url: 'https://example.com/api/okra',
        name: 'Okra Price API',
        description: 'Okra prices',
        routeTemplate: '/api/okra?location={location}',
        parameters: ['location'],
        tags: ['okra', 'prices'],
        source: 'Custom Demo',
      },
    },
    {
      network: 'stellar:testnet',
      payTo: 'GSELLER123',
      asset: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
      amount: '100000',
      extra: {
        assetSymbol: 'USDC',
        amountDisplay: '0.01',
      },
    },
  );

  assert.equal(resource.id, 'okra-api');
  assert.equal(resource.asset, 'USDC');
  assert.equal(resource.price, '0.01');
  assert.equal(resource.payTo, 'GSELLER123');
  assert.equal(resource.metadata.assetAddress, 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA');
});
