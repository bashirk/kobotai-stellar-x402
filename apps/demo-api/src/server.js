import { createServer } from 'node:http';
import { encodePaymentRequiredHeader, encodePaymentResponseHeader } from '@x402/core/http';
import {
  X402_CONFIG,
  createPaymentRequired,
  explorerUrlForTransaction,
  resolveEnv,
  sendJson,
  verifyPaidRequest,
} from '../../../packages/seller-sdk/src/index.js';

function marketPriceFor(product, location) {
  const key = `${String(product).toLowerCase()}:${String(location).toLowerCase()}`;
  const table = {
    'tomatoes:lagos': 18500,
    'maize:abuja': 9200,
    'rice:kano': 74000,
  };

  return table[key] || 15000;
}

function createResourceInfo(env) {
  return {
    id: 'kobotai-market-price',
    type: 'http',
    name: 'KobotAI Market Price API',
    description: 'Provides market price information for agricultural products in Nigerian cities.',
    url: `${env.demoApiBaseUrl}/api/market-price`,
    resource: `${env.demoApiBaseUrl}/api/market-price`,
    routeTemplate: '/api/market-price?product={product}&location={location}',
    parameters: ['product', 'location'],
    tags: ['tomato', 'tomatoes', 'lagos', 'agriculture', 'market-price', 'prices', 'nigeria'],
    source: 'KobotAI Demo Market Data',
    mimeType: 'application/json',
    outputSchema: {
      type: 'object',
      properties: {
        product: { type: 'string' },
        location: { type: 'string' },
        averagePrice: { type: 'number' },
        currency: { type: 'string' },
        unit: { type: 'string' },
        source: { type: 'string' },
        settlementTx: { type: 'string' },
      },
      required: ['product', 'location', 'averagePrice', 'currency', 'unit', 'source', 'settlementTx'],
    },
    metadata: {
      asset: X402_CONFIG.assetSymbol,
      network: X402_CONFIG.network,
      amountDisplay: X402_CONFIG.amountDisplay,
      amountAtomic: X402_CONFIG.amountAtomic,
    },
  };
}

export function createDemoApiServer(envOverrides = {}) {
  const env = resolveEnv(envOverrides);

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');

      if (req.method === 'GET' && url.pathname === '/healthz') {
        return sendJson(res, 200, { ok: true, service: 'demo-api' });
      }

      if (req.method === 'GET' && url.pathname === '/api/market-price') {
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
          const paymentRequired = await createPaymentRequired({
            amountDisplay: X402_CONFIG.amountDisplay,
            payTo: env.sellerWalletId,
            resource: createResourceInfo(env),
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
            averagePrice: marketPriceFor(product, location),
            currency: 'NGN',
            unit: 'crate',
            source: 'KobotAI Demo Market Data',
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

export async function startDemoApiServer(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const server = createDemoApiServer(env);
  await new Promise((resolve) => server.listen(env.demoApiPort, '127.0.0.1', resolve));
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startDemoApiServer()
    .then(() => {
      const env = resolveEnv();
      console.log(`Demo API listening on ${env.demoApiBaseUrl}`);
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
