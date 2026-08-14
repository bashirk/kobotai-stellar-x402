import { createServer } from 'node:http';
import {
  X402_CONFIG,
  publishCatalogResource,
  resolveEnv,
  sendJson,
} from '../../../packages/seller-sdk/src/index.js';

const DEFAULT_MARKET_PRICE_URL = 'https://api.example.com/api/v1/market-prices';

export function resolveSellerResourceUrl(envOverrides = {}) {
  const value = envOverrides.SELLER_RESOURCE_URL
    || envOverrides.sellerResourceUrl
    || process.env.SELLER_RESOURCE_URL
    || process.env.sellerResourceUrl
    || DEFAULT_MARKET_PRICE_URL;

  return String(value).trim();
}

export function createExampleMarketPriceResource(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const url = resolveSellerResourceUrl(envOverrides);

  return {
    id: 'example-market-prices',
    url,
    resource: url,
    type: 'http',
    name: 'Example Market Prices API',
    description: 'Paid HTTP API for commodity market intelligence, including tomato prices in Lagos.',
    network: X402_CONFIG.network,
    payTo: env.sellerWalletId,
    asset: X402_CONFIG.assetSymbol,
    price: X402_CONFIG.amountDisplay,
    routeTemplate: '/api/v1/market-prices?product={product}&location={location}',
    parameters: ['product', 'location'],
    tags: ['stellar-x402', 'market', 'price', 'prices', 'tomato', 'tomatoes', 'lagos', 'agriculture', 'nigeria', 'api'],
    source: 'example-seller',
    mimeType: 'application/json',
    outputSchema: {
      type: 'object',
      properties: {
        product: { type: 'string' },
        location: { type: 'string' },
        price: { type: 'number' },
        currency: { type: 'string' },
        unit: { type: 'string' },
        timestamp: { type: 'string' },
      },
      required: ['product', 'location', 'price', 'currency', 'unit', 'timestamp'],
    },
    metadata: {
      resourceType: 'http',
      httpMethod: 'GET',
      parameters: ['product', 'location'],
      parameterDescriptions: {
        product: 'Commodity or produce name to price, for example tomatoes.',
        location: 'Target market or city to price against, for example Lagos.',
      },
      parameterDefinitions: {
        product: {
          type: 'string',
          description: 'Commodity or produce name to price, for example tomatoes.',
          required: true,
        },
        location: {
          type: 'string',
          description: 'Target market or city to price against, for example Lagos.',
          required: true,
        },
      },
      tags: ['stellar-x402', 'market', 'price', 'prices', 'tomato', 'tomatoes', 'lagos', 'agriculture', 'nigeria', 'api'],
      source: 'example-seller',
      mimeType: 'application/json',
      outputSchema: {
        type: 'object',
        properties: {
          product: { type: 'string' },
          location: { type: 'string' },
          price: { type: 'number' },
          currency: { type: 'string' },
          unit: { type: 'string' },
          timestamp: { type: 'string' },
        },
      },
      paymentScheme: X402_CONFIG.scheme,
      paymentNetwork: X402_CONFIG.network,
      paymentAsset: X402_CONFIG.assetSymbol,
      assetAddress: env.stellarUsdcAssetAddress,
      amountAtomic: X402_CONFIG.amountAtomic,
      amountDisplay: X402_CONFIG.amountDisplay,
      explorerBaseUrl: 'https://stellar.expert/explorer/testnet/tx',
    },
  };
}

export async function registerExampleResource(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const resource = createExampleMarketPriceResource(envOverrides);

  await publishCatalogResource(resource, {
    bazaarBaseUrl: env.bazaarBaseUrl,
    retries: 12,
    retryDelayMs: 500,
  });

  return resource;
}

export function createExampleSellerServer(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const resource = createExampleMarketPriceResource(envOverrides);

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');

      if (req.method === 'GET' && url.pathname === '/healthz') {
        return sendJson(res, 200, { ok: true, service: 'example-seller' });
      }

      if (req.method === 'GET' && url.pathname === '/resource') {
        return sendJson(res, 200, { resource, bazaarBaseUrl: env.bazaarBaseUrl });
      }

      return sendJson(res, 404, { error: 'NOT_FOUND' });
    } catch (error) {
      return sendJson(res, 500, { error: 'INTERNAL_ERROR', message: error.message });
    }
  });
}

export async function startExampleSellerServer(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const server = createExampleSellerServer(envOverrides);
  await new Promise((resolve) => server.listen(env.demoApiPort, '127.0.0.1', resolve));
  await registerExampleResource(envOverrides);
  return server;
}

if (import.meta.url === 'file://' + process.argv[1]) {
  startExampleSellerServer()
    .then(() => {
      const env = resolveEnv();
      console.log('Example seller catalog publisher listening on ' + env.demoApiBaseUrl);
      console.log('Publishing resource URL: ' + resolveSellerResourceUrl());
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
