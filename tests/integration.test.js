import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  X402_CONFIG,
  buildCatalogEntryFromFacilitatorRequest,
  createPaymentRequired,
  ensureDataFiles,
  searchResources,
  upsertResource,
} from '../packages/seller-sdk/src/index.js';
import { startBazaarServer } from '../apps/bazaar/src/server.js';
import { createKobotAiMarketPriceResource, startKobotAiSellerServer } from '../apps/kobotai-seller/src/server.js';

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

test('TEST-02 Bazaar search resolves the KobotAI resource from seller-published discovery metadata', async () => {
  const dataDir = path.join(__dirname, '..', '.tmp', `unit-${Date.now()}`);
  const env = {
    DATA_DIR: dataDir,
    BAZAAR_PORT: 4312,
    DEMO_API_PORT: 4313,
    BAZAAR_BASE_URL: 'http://127.0.0.1:4312',
    DEMO_API_BASE_URL: 'http://127.0.0.1:4313',
    SELLER_WALLET_ID: 'GDEFAULTSELLER1234567890',
    KOBOTAI_RESOURCE_URL: 'https://kobotai.co/api/v1/market-prices',
  };

  const servers = [];
  await rm(dataDir, { recursive: true, force: true });
  await mkdir(dataDir, { recursive: true });

  try {
    servers.push(await startBazaarServer(env));
    servers.push(await startKobotAiSellerServer(env));

    const results = await searchResources({ query: 'Find an API that provides tomato prices in Lagos.', limit: 5, offset: 0 }, env);
    assert.equal(results[0].id, 'kobotai-market-price');
    assert.equal(results[0].name, 'KobotAI Market Price API');
    assert.equal(results[0].url, 'https://kobotai.co/api/v1/market-prices');
    assert.equal(results[0].type, 'http');
    assert.equal(results[0].price, '0.01');
    assert.equal(results[0].asset, 'USDC');
    assert.equal(results[0].metadata.httpMethod, 'GET');
    assert.equal(results[0].metadata.parameterDescriptions.product, 'Agricultural product to price, for example tomatoes.');
    assert.equal(results[0].metadata.parameterDescriptions.location, 'Market or city to price the product in, for example lagos.');
    assert.ok(results[0].relevance >= 0.8);
  } finally {
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve)))).catch(() => undefined);
    await rm(dataDir, { recursive: true, force: true });
  }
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
        metadata: {
          httpMethod: 'GET',
          parameterDescriptions: {
            location: 'Target market or city.',
          },
        },
      },
    },
    {
      network: 'stellar:testnet',
      payTo: 'GSELLER123',
      asset: 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA',
      amount: '100000',
      scheme: 'exact',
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
  assert.equal(resource.metadata.httpMethod, 'GET');
  assert.equal(resource.metadata.parameterDescriptions.location, 'Target market or city.');
});

test('TEST-04 KobotAI resource metadata can be inserted generically without Bazaar hardcoding', async () => {
  const dataDir = path.join(__dirname, '..', '.tmp', `unit-resource-${Date.now()}`);
  const env = {
    DATA_DIR: dataDir,
    SELLER_WALLET_ID: 'GDEFAULTSELLER1234567890',
    KOBOTAI_RESOURCE_URL: 'https://kobotai.co/api/v1/market-prices',
  };

  await rm(dataDir, { recursive: true, force: true });
  await mkdir(dataDir, { recursive: true });

  try {
    await ensureDataFiles(env);
    const resource = createKobotAiMarketPriceResource(env);
    const inserted = await upsertResource(resource, env);

    assert.equal(inserted.valid, true);
    assert.equal(inserted.resource.url, 'https://kobotai.co/api/v1/market-prices');
    assert.equal(inserted.resource.routeTemplate, '/api/v1/market-prices?product={product}&location={location}');
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
