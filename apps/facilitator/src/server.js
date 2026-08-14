import { createServer } from 'node:http';
import {
  assertFacilitatorConfig,
  X402_CONFIG,
  buildCatalogEntryFromFacilitatorRequest,
  createStellarFacilitator,
  isReplayPayment,
  readJsonBody,
  recordSettlement,
  resolveEnv,
  sendJson,
  waitForTransactionOnTestnet,
  verifyPaidRequest,
} from '../../../packages/seller-sdk/src/index.js';

async function catalogPayment(paymentPayload, paymentRequirements, env) {
  const resource = buildCatalogEntryFromFacilitatorRequest(paymentPayload, paymentRequirements);
  const response = await fetch(new URL('/internal/catalog', env.bazaarBaseUrl), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ resource }),
  });

  return response.ok;
}

function validateFacilitatorRequest(body) {
  if (!body || typeof body !== 'object') {
    return { valid: false, reason: 'REQUEST_INVALID' };
  }

  if (!body.paymentPayload || !body.paymentRequirements) {
    return { valid: false, reason: 'REQUEST_INVALID' };
  }

  return { valid: true };
}

export function createFacilitatorServer(envOverrides = {}) {
  const env = assertFacilitatorConfig(envOverrides);
  const facilitator = createStellarFacilitator(env);

  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://127.0.0.1');

      if (req.method === 'GET' && url.pathname === '/healthz') {
        return sendJson(res, 200, { ok: true, service: 'facilitator' });
      }

      if (req.method === 'GET' && url.pathname === '/supported') {
        return sendJson(res, 200, facilitator.getSupported());
      }

      if (req.method === 'POST' && url.pathname === '/verify') {
        const body = await readJsonBody(req);
        const requestValidation = validateFacilitatorRequest(body);
        if (!requestValidation.valid) {
          return sendJson(res, 400, { error: requestValidation.reason });
        }

        const replay = await isReplayPayment(body.paymentPayload, env);
        if (replay.replayed) {
          return sendJson(res, 200, {
            isValid: false,
            invalidReason: 'payment_replayed',
            payer: replay.record?.payer,
          });
        }

        const result = await facilitator.verify(body.paymentPayload, body.paymentRequirements);
        if (result.isValid) {
          await catalogPayment(body.paymentPayload, body.paymentRequirements, env).catch(() => false);
        }

        return sendJson(res, 200, result);
      }

      if (req.method === 'POST' && url.pathname === '/verify-settlement') {
        const body = await readJsonBody(req);
        if (!body?.paymentSignature || !body?.settlementTransaction) {
          return sendJson(res, 400, { valid: false, reason: 'REQUEST_INVALID' });
        }

        const verification = await verifyPaidRequest({
          paymentHeader: body.paymentSignature,
          settlementHeader: body.settlementTransaction,
          expectedRecipient: env.sellerWalletId,
          expectedAmountAtomic: X402_CONFIG.amountAtomic,
          envOverrides: env,
        });

        if (!verification.valid) {
          return sendJson(res, 200, verification);
        }

        return sendJson(res, 200, {
          valid: true,
          settlement: {
            transaction: verification.settlement.transaction,
            network: verification.settlement.network,
            payer: verification.settlement.payer,
            amountAtomic: verification.settlement.amountAtomic,
          },
        });
      }

      if (req.method === 'POST' && url.pathname === '/settle') {
        const body = await readJsonBody(req);
        const requestValidation = validateFacilitatorRequest(body);
        if (!requestValidation.valid) {
          return sendJson(res, 400, { error: requestValidation.reason });
        }

        const replay = await isReplayPayment(body.paymentPayload, env);
        if (replay.replayed) {
          return sendJson(res, 200, {
            success: false,
            transaction: '',
            network: body.paymentRequirements.network,
            payer: replay.record?.payer,
            errorReason: 'payment_replayed',
          });
        }

        const result = await facilitator.settle(body.paymentPayload, body.paymentRequirements);
        if (result.success) {
          if (!/^[A-Fa-f0-9]{64}$/.test(String(result.transaction || ''))) {
            throw new Error('/settle did not return a real Stellar transaction hash');
          }

          const chainVerification = await waitForTransactionOnTestnet(result.transaction, {
            expectedNetwork: body.paymentRequirements.network,
            expectedAmountAtomic: body.paymentRequirements.amount,
            expectedRecipient: body.paymentRequirements.payTo,
            expectedPayer: result.payer || null,
            envOverrides: env,
          });

          if (!chainVerification.exists || !chainVerification.validations.success || !chainVerification.validations.asset || !chainVerification.validations.amount || !chainVerification.validations.recipient || (result.payer && !chainVerification.validations.payer)) {
            throw new Error(`Submitted settlement transaction ${result.transaction} could not be strictly verified on Stellar testnet`);
          }

          await recordSettlement({
            paymentPayload: body.paymentPayload,
            paymentRequirements: body.paymentRequirements,
            settleResult: result,
          }, env);
          await catalogPayment(body.paymentPayload, body.paymentRequirements, env).catch(() => false);
        }

        return sendJson(res, 200, result);
      }

      return sendJson(res, 404, { error: 'NOT_FOUND' });
    } catch (error) {
      return sendJson(res, 500, { error: 'INTERNAL_ERROR', message: error.message });
    }
  });
}

export async function startFacilitatorServer(envOverrides = {}) {
  const env = assertFacilitatorConfig(envOverrides);
  const server = createFacilitatorServer(env);
  await new Promise((resolve) => server.listen(env.facilitatorPort, '127.0.0.1', resolve));
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startFacilitatorServer()
    .then(() => {
      const env = resolveEnv();
      console.log(`Facilitator listening on ${env.facilitatorBaseUrl}`);
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
