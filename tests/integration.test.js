import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  X402_CONFIG,
  assertFacilitatorConfig,
  buildCatalogEntryFromFacilitatorRequest,
  createPaymentRequired,
  ensureDataFiles,
  searchResources,
  upsertResource,
} from '../packages/seller-sdk/src/index.js';
import { getPaymentRequiredFromResponse } from '../packages/agent-sdk/src/index.js';
import { startBazaarServer } from '../apps/bazaar/src/server.js';
import { createFacilitatorServer } from '../apps/facilitator/src/server.js';
import { createExampleMarketPriceResource, startExampleSellerServer } from '../apps/example-seller/src/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test('facilitator configuration does not require a buyer wallet', () => {
  const env = assertFacilitatorConfig({
    SELLER_WALLET_ID: 'GSELLER',
    FACILITATOR_SETTLEMENT_SECRET: 'SSETTLEMENT',
    FACILITATOR_FEE_BUMP_SECRET: 'SFEEBUMP',
    BUYER_WALLET_ID: '',
    BUYER_WALLET_SECRET: '',
    USE_MOCK_STELLAR: 'false',
  });

  assert.equal(env.buyerWalletSecret, '');
  assert.equal(env.sellerWalletId, 'GSELLER');
});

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

test('TEST-02 Bazaar search resolves the Example resource from seller-published discovery metadata', async () => {
  const dataDir = path.join(__dirname, '..', '.tmp', `unit-${Date.now()}`);
  const env = {
    DATA_DIR: dataDir,
    BAZAAR_PORT: 4312,
    DEMO_API_PORT: 4313,
    BAZAAR_BASE_URL: 'http://127.0.0.1:4312',
    DEMO_API_BASE_URL: 'http://127.0.0.1:4313',
    SELLER_WALLET_ID: 'GDEFAULTSELLER1234567890',
    SELLER_RESOURCE_URL: 'https://api.example.com/api/v1/market-prices',
  };

  const servers = [];
  await rm(dataDir, { recursive: true, force: true });
  await mkdir(dataDir, { recursive: true });

  try {
    servers.push(await startBazaarServer(env));
    servers.push(await startExampleSellerServer(env));

    const results = await searchResources({ query: 'Find an API that provides tomato prices in Lagos.', limit: 5, offset: 0 }, env);
    assert.equal(results[0].id, 'example-market-prices');
    assert.equal(results[0].name, 'Example Market Prices API');
    assert.equal(results[0].url, 'https://api.example.com/api/v1/market-prices');
    assert.equal(results[0].type, 'http');
    assert.equal(results[0].price, '0.01');
    assert.equal(results[0].asset, 'USDC');
    assert.equal(results[0].metadata.httpMethod, 'GET');
    assert.equal(results[0].metadata.parameterDescriptions.product, 'Commodity or produce name to price, for example tomatoes.');
    assert.equal(results[0].metadata.parameterDescriptions.location, 'Target market or city to price against, for example Lagos.');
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

test('TEST-04 Example resource metadata can be inserted generically without Bazaar hardcoding', async () => {
  const dataDir = path.join(__dirname, '..', '.tmp', `unit-resource-${Date.now()}`);
  const env = {
    DATA_DIR: dataDir,
    SELLER_WALLET_ID: 'GDEFAULTSELLER1234567890',
    SELLER_RESOURCE_URL: 'https://api.example.com/api/v1/market-prices',
  };

  await rm(dataDir, { recursive: true, force: true });
  await mkdir(dataDir, { recursive: true });

  try {
    await ensureDataFiles(env);
    const resource = createExampleMarketPriceResource(env);
    const inserted = await upsertResource(resource, env);

    assert.equal(inserted.valid, true);
    assert.equal(inserted.resource.url, 'https://api.example.com/api/v1/market-prices');
    assert.equal(inserted.resource.routeTemplate, '/api/v1/market-prices?product={product}&location={location}');
    assert.equal(inserted.resource.id, 'example-market-prices');
    assert.equal(inserted.resource.name, 'Example Market Prices API');
    assert.equal(inserted.resource.outputSchema.properties.price.type, 'number');
    assert.equal(inserted.resource.outputSchema.properties.timestamp.type, 'string');
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});


test('TEST-05 agent SDK normalizes the live Example x402 challenge into a signable payment requirement', async () => {
  const discovery = {
    id: 'example-market-prices',
    name: 'Example Market Prices API',
    description: 'Paid HTTP API for commodity market intelligence, including tomato prices in Lagos.',
    url: 'https://api.example.com/api/v1/market-prices',
    resourceType: 'http',
    method: 'GET',
    network: 'stellar:testnet',
    payment: {
      x402Version: 2,
      scheme: 'exact',
      asset: 'USDC',
      price: '0.01',
      feeSponsorship: true,
    },
    parameters: {
      product: {
        type: 'string',
        required: true,
        description: 'Commodity or produce name to price, for example tomatoes.',
      },
      location: {
        type: 'string',
        required: true,
        description: 'Target market or city to price against, for example Lagos.',
      },
    },
    tags: ['market-intelligence', 'agriculture', 'pricing', 'nigeria', 'tomatoes'],
  };

  const response = new Response(JSON.stringify({
    error: 'X402 payment required',
    payment: {
      x402Version: 2,
      scheme: 'exact',
      network: 'stellar:testnet',
      asset: 'USDC',
      amount: '0.01',
      feeSponsorship: true,
      facilitator: 'https://facilitator.example/verify',
      payTo: 'GSELLERTESTNETACCOUNTEXAMPLE1234567890',
      discovery,
    },
  }), {
    status: 402,
    headers: {
      'content-type': 'application/json',
      'X402-Discovery': JSON.stringify(discovery),
      'WWW-Authenticate': 'X402 x402-version="2", scheme="exact", network="stellar:testnet", asset="USDC", amount="0.01", resource="https://api.example.com/api/v1/market-prices", facilitator="https://facilitator.example/verify", payTo="GSELLERTESTNETACCOUNTEXAMPLE1234567890"',
    },
  });

  const body = await response.json();
  const challenge = await getPaymentRequiredFromResponse({ response, body });

  assert.equal(challenge.mode, 'seller-verification');
  assert.equal(challenge.paymentRequired.x402Version, 2);
  assert.equal(challenge.paymentRequired.resource.id, 'example-market-prices');
  assert.equal(challenge.paymentRequired.resource.name, 'Example Market Prices API');
  assert.equal(challenge.paymentRequired.resource.metadata.httpMethod, 'GET');
  assert.equal(challenge.paymentRequired.resource.metadata.parameterDefinitions.product.description, 'Commodity or produce name to price, for example tomatoes.');
  assert.equal(challenge.paymentRequired.resource.metadata.parameterDefinitions.location.description, 'Target market or city to price against, for example Lagos.');
  assert.equal(challenge.paymentRequired.accepts[0].scheme, 'exact');
  assert.equal(challenge.paymentRequired.accepts[0].network, 'stellar:testnet');
  assert.equal(challenge.paymentRequired.accepts[0].payTo, 'GSELLERTESTNETACCOUNTEXAMPLE1234567890');
  assert.equal(challenge.paymentRequired.accepts[0].extra.assetSymbol, 'USDC');
  assert.equal(challenge.paymentRequired.accepts[0].extra.amountDisplay, '0.01');
});


test('TEST-06 facilitator rejects malformed remote settlement verification requests', async () => {
  const server = createFacilitatorServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  try {
    const address = server.address();
    const response = await fetch('http://127.0.0.1:' + address.port + '/verify-settlement', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ paymentSignature: 'missing-settlement' }),
    });

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { valid: false, reason: 'REQUEST_INVALID' });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
