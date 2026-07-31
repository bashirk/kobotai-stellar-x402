import { createServer } from 'node:http';
import { encodePaymentRequiredHeader, encodePaymentResponseHeader } from '@x402/core/http';
import {
  X402_CONFIG,
  createPaymentRequired,
  explorerUrlForTransaction,
  publishCatalogResource,
  resolveEnv,
  sendJson,
  verifyPaidRequest,
} from '../../packages/seller-sdk/src/index.js';

function marketPriceFor(product, location) {
  const key = `${String(product).toLowerCase()}:${String(location).toLowerCase()}`;
  const table = {
    'tomatoes:lagos': 18500,
    'maize:abuja': 9200,
    'rice:kano': 74000,
  };

  return table[key] || 15000;
}

export function createLocalKobotAiMarketPriceResource(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const url = `${env.demoApiBaseUrl}/api/v1/market-prices`;

  return {
    id: 'kobotai-market-prices',
    type: 'http',
    name: 'KobotAI Market Prices API',
    description: 'KobotAI market price API for agricultural commodity prices in Nigerian markets, including tomato prices in Lagos.',
    url,
    resource: url,
    network: X402_CONFIG.network,
    payTo: env.sellerWalletId,
    asset: X402_CONFIG.assetSymbol,
    price: X402_CONFIG.amountDisplay,
    routeTemplate: '/api/v1/market-prices?product={product}&location={location}',
    parameters: ['product', 'location'],
    tags: ['kobotai', 'market', 'price', 'prices', 'tomato', 'tomatoes', 'lagos', 'agriculture', 'nigeria', 'api'],
    source: 'KobotAI',
    mimeType: 'application/json',
    outputSchema: {
      type: 'object',
      properties: {
        product: { type: 'string' },
        location: { type: 'string' },
        price: { type: 'number' },
        averagePrice: { type: 'number' },
        currency: { type: 'string' },
        unit: { type: 'string' },
        timestamp: { type: 'string' },
        source: { type: 'string' },
        settlementTx: { type: 'string' },
      },
      required: ['product', 'location', 'price', 'averagePrice', 'currency', 'unit', 'timestamp', 'source', 'settlementTx'],
    },
    metadata: {
      resourceType: 'http',
      httpMethod: 'GET',
      parameters: ['product', 'location'],
      parameterDescriptions: {
        product: 'Agricultural product to price, for example tomatoes.',
        location: 'Market or city to price the product in, for example lagos.',
      },
      parameterDefinitions: {
        product: {
          type: 'string',
          description: 'Agricultural product to price, for example tomatoes.',
          required: true,
        },
        location: {
          type: 'string',
          description: 'Market or city to price the product in, for example lagos.',
          required: true,
        },
      },
      tags: ['kobotai', 'market', 'price', 'prices', 'tomato', 'tomatoes', 'lagos', 'agriculture', 'nigeria', 'api'],
      source: 'KobotAI',
      mimeType: 'application/json',
      outputSchema: {
        type: 'object',
        properties: {
          product: { type: 'string' },
          location: { type: 'string' },
          price: { type: 'number' },
          averagePrice: { type: 'number' },
          currency: { type: 'string' },
          unit: { type: 'string' },
          timestamp: { type: 'string' },
          source: { type: 'string' },
          settlementTx: { type: 'string' },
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

export function createLocalMarketPriceApiServer(envOverrides = {}) {
  const env = resolveEnv(envOverrides);

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');

      if (req.method === 'GET' && url.pathname === '/healthz') {
        return sendJson(res, 200, { ok: true, service: 'local-kobotai-market-prices-fixture' });
      }

      if (req.method === 'GET' && url.pathname === '/api/v1/market-prices') {
        const product = url.searchParams.get('product');
        const location = url.searchParams.get('location');
        if (!product || !location) {
          return sendJson(res, 400, { error: 'PRODUCT_AND_LOCATION_REQUIRED' });
        }

        const verification = await verifyPaidRequest({
          paymentHeader: req.headers['payment-signature'],
          settlementHeader: req.headers['x-settlement-tx'],
          expectedRecipient: env.sellerWalletId,
          expectedAmountAtomic: X402_CONFIG.amountAtomic,
          envOverrides: env,
        });

        if (!verification.valid) {
          const resource = createLocalKobotAiMarketPriceResource(envOverrides);
          const paymentRequired = await createPaymentRequired({
            amountDisplay: X402_CONFIG.amountDisplay,
            payTo: env.sellerWalletId,
            resource,
            envOverrides: env,
          });

          return sendJson(
            res,
            402,
            {
              error: 'PAYMENT_REQUIRED',
              paymentRequired,
            },
            {
              'PAYMENT-REQUIRED': encodePaymentRequiredHeader(paymentRequired),
              'x-bazaar-metadata': JSON.stringify(paymentRequired.resource),
            },
          );
        }

        const settleResponse = {
          success: true,
          transaction: verification.settlement.transaction,
          network: verification.settlement.network,
          payer: verification.settlement.payer,
          amount: verification.settlement.amountAtomic,
        };

        return sendJson(
          res,
          200,
          {
            product,
            location,
            price: marketPriceFor(product, location),
            averagePrice: marketPriceFor(product, location),
            currency: 'NGN',
            unit: 'crate',
            timestamp: new Date().toISOString(),
            source: 'KobotAI Market Prices API',
            settlementTx: verification.settlement.transaction,
            explorerUrl: explorerUrlForTransaction(verification.settlement.transaction),
          },
          {
            'PAYMENT-RESPONSE': encodePaymentResponseHeader(settleResponse),
          },
        );
      }

      return sendJson(res, 404, { error: 'NOT_FOUND' });
    } catch (error) {
      return sendJson(res, 500, { error: 'INTERNAL_ERROR', message: error.message });
    }
  });
}

export async function startLocalMarketPriceApiServer(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const server = createLocalMarketPriceApiServer(envOverrides);
  await new Promise((resolve) => server.listen(env.demoApiPort, '127.0.0.1', resolve));
  await publishCatalogResource(createLocalKobotAiMarketPriceResource(envOverrides), {
    bazaarBaseUrl: env.bazaarBaseUrl,
    retries: 12,
    retryDelayMs: 500,
  });
  return server;
}
