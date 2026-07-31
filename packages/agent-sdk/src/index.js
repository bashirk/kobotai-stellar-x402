import {
  X402_CONFIG,
  createFacilitatorClient,
  createSignedPaymentPayload,
  encodePaymentHeaders,
  explorerUrlForTransaction,
  resolveEnv,
  verifyTransactionOnTestnet,
} from '../../seller-sdk/src/index.js';

export async function searchBazaar(query, { bazaarBaseUrl = resolveEnv().bazaarBaseUrl, limit = 10 } = {}) {
  const url = new URL('/discovery/search', bazaarBaseUrl);
  url.searchParams.set('q', query);
  url.searchParams.set('limit', String(limit));

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Bazaar search failed with status ${response.status}`);
  }

  return response.json();
}

export async function getResource(resourceId, { bazaarBaseUrl = resolveEnv().bazaarBaseUrl } = {}) {
  const url = new URL('/discovery/resources', bazaarBaseUrl);
  url.searchParams.set('id', resourceId);

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Resource lookup failed with status ${response.status}`);
  }

  const payload = await response.json();
  return payload.items?.[0] || null;
}

export async function invokeProtectedResource(resource, parameters, headers = {}) {
  const url = new URL(resource.url);
  for (const [key, value] of Object.entries(parameters || {})) {
    url.searchParams.set(key, String(value));
  }

  const response = await fetch(url, { method: 'GET', headers });
  const body = await response.json().catch(() => ({}));
  return { response, body, url: url.toString() };
}

export function getPaymentRequiredFromResponse({ response, body }) {
  const paymentRequiredHeader = response.headers.get('PAYMENT-REQUIRED');
  if (paymentRequiredHeader) {
    const raw = Buffer.from(paymentRequiredHeader, 'base64').toString('utf8');
    return JSON.parse(raw);
  }

  if (body?.paymentRequired) {
    return body.paymentRequired;
  }

  throw new Error('Protected API did not return a PAYMENT-REQUIRED challenge');
}

export async function verifyWithFacilitator(paymentPayload, paymentRequirements, { facilitatorBaseUrl = resolveEnv().facilitatorBaseUrl } = {}) {
  const facilitator = createFacilitatorClient({ facilitatorBaseUrl });
  return facilitator.verify(paymentPayload, paymentRequirements);
}

export async function settleWithFacilitator(paymentPayload, paymentRequirements, { facilitatorBaseUrl = resolveEnv().facilitatorBaseUrl } = {}) {
  const facilitator = createFacilitatorClient({ facilitatorBaseUrl });
  return facilitator.settle(paymentPayload, paymentRequirements);
}

export async function retryPaidResource({ url, paymentPayload, settlementTx }) {
  const response = await fetch(url, {
    method: 'GET',
    headers: {
      ...encodePaymentHeaders(paymentPayload),
      'x-settlement-tx': settlementTx,
    },
  });

  const body = await response.json().catch(() => ({}));
  return { response, body };
}

export async function payAndCall({
  resource,
  parameters,
  facilitatorBaseUrl = resolveEnv().facilitatorBaseUrl,
  envOverrides = {},
}) {
  const env = resolveEnv(envOverrides);
  const steps = [];

  const initial = await invokeProtectedResource(resource, parameters);
  if (initial.response.status !== 402) {
    throw new Error(`Expected HTTP 402, received ${initial.response.status}`);
  }

  const paymentRequired = getPaymentRequiredFromResponse(initial);
  const paymentRequirements = paymentRequired.accepts?.[0];
  if (!paymentRequirements) {
    throw new Error('PAYMENT-REQUIRED response did not contain an acceptable payment requirement');
  }

  steps.push(`[✓] API Invocation: Received HTTP 402 (${paymentRequirements.extra?.amountDisplay || X402_CONFIG.amountDisplay} ${paymentRequirements.extra?.assetSymbol || X402_CONFIG.assetSymbol} required)`);

  const paymentPayload = await createSignedPaymentPayload(paymentRequired, env);
  steps.push('[✓] Stellar Signing: Signed Stellar USDC authorization entries');

  const verification = await verifyWithFacilitator(paymentPayload, paymentRequirements, { facilitatorBaseUrl });
  if (!verification.isValid) {
    throw new Error(`Facilitator verification failed: ${verification.invalidReason || 'UNKNOWN'}`);
  }
  steps.push(`[✓] Facilitator Verification: Valid for payer ${verification.payer}`);

  const settlement = await settleWithFacilitator(paymentPayload, paymentRequirements, { facilitatorBaseUrl });
  if (!settlement.success) {
    throw new Error(`Settlement failed: ${settlement.errorReason || 'UNKNOWN'}`);
  }
  steps.push(`[✓] Facilitator Settlement: ${settlement.transaction}`);

  const txVerification = await verifyTransactionOnTestnet(settlement.transaction, env);
  if (!txVerification.exists) {
    throw new Error(`Transaction ${settlement.transaction} was not found on Stellar testnet`);
  }
  steps.push('[✓] Testnet Verification: Transaction confirmed on Stellar testnet');

  const retried = await retryPaidResource({
    url: initial.url,
    paymentPayload,
    settlementTx: settlement.transaction,
  });
  if (!retried.response.ok) {
    throw new Error(`Paid API retry failed with status ${retried.response.status}`);
  }

  steps.push(`[✓] Final Response: ₦${Number(retried.body.averagePrice).toLocaleString('en-NG')} / ${retried.body.unit}`);

  return {
    steps,
    paymentRequired,
    paymentRequirements,
    paymentPayload,
    verification,
    settlement,
    transactionVerification: txVerification,
    result: retried.body,
    payment: {
      amount: paymentRequirements.extra?.amountDisplay || X402_CONFIG.amountDisplay,
      amountAtomic: paymentRequirements.amount,
      asset: paymentRequirements.extra?.assetSymbol || X402_CONFIG.assetSymbol,
      assetAddress: paymentRequirements.asset,
      network: paymentRequirements.network,
    },
  };
}

export async function runAutonomousFlow({
  query,
  parameters,
  bazaarBaseUrl = resolveEnv().bazaarBaseUrl,
  facilitatorBaseUrl = resolveEnv().facilitatorBaseUrl,
  envOverrides = {},
}) {
  const search = await searchBazaar(query, { bazaarBaseUrl, limit: 1 });
  const resource = search.items?.[0];
  if (!resource) {
    throw new Error('No resource found for query');
  }

  const searchStep = `[✓] Bazaar Search: Resolved ${resource.id}`;
  const execution = await payAndCall({
    resource,
    parameters,
    facilitatorBaseUrl,
    envOverrides,
  });

  const explorerUrl = explorerUrlForTransaction(execution.settlement.transaction);

  return {
    query,
    resource,
    steps: [searchStep, ...execution.steps],
    payment: execution.payment,
    verificationStatus: execution.verification.isValid ? 'verified' : 'rejected',
    settlementStatus: execution.settlement.success ? 'settled' : 'failed',
    verification: execution.verification,
    settlement: execution.settlement,
    transactionVerification: execution.transactionVerification,
    transactionHash: execution.settlement.transaction,
    explorerUrl,
    result: execution.result,
  };
}
