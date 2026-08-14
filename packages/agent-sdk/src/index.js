import {
  X402_CONFIG,
  createFacilitatorClient,
  createPaymentRequired,
  createSignedPaymentPayload,
  encodePaymentHeaders,
  explorerUrlForTransaction,
  resolveEnv,
  waitForTransactionOnTestnet,
} from '../../seller-sdk/src/index.js';

function parseJsonHeader(value) {
  if (!value || typeof value !== 'string') return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function parseWwwAuthenticateHeader(value) {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^X402\s+/i.test(trimmed)) return null;
  const pairs = {};
  const matcher = /([A-Za-z0-9_-]+)="([^"]*)"/g;
  let match = matcher.exec(trimmed);
  while (match) {
    pairs[match[1]] = match[2];
    match = matcher.exec(trimmed);
  }
  return Object.keys(pairs).length ? pairs : null;
}

function normalizeParameterDefinitions(parameters, metadata = {}) {
  if (parameters && !Array.isArray(parameters) && typeof parameters === 'object') {
    const definitions = {};
    for (const [key, value] of Object.entries(parameters)) {
      definitions[key] = value && typeof value === 'object'
        ? { type: value.type || 'string', required: Boolean(value.required), description: value.description || '' }
        : { type: 'string', required: false, description: String(value || '') };
    }
    return definitions;
  }
  return metadata.parameterDefinitions || {};
}

function normalizeParameterNames(parameters, metadata = {}) {
  if (Array.isArray(parameters)) return parameters.slice();
  if (parameters && typeof parameters === 'object') return Object.keys(parameters);
  if (Array.isArray(metadata.parameters)) return metadata.parameters.slice();
  return [];
}

function normalizeParameterDescriptions(parameterDefinitions, metadata = {}) {
  if (metadata.parameterDescriptions && typeof metadata.parameterDescriptions === 'object') {
    return metadata.parameterDescriptions;
  }
  const descriptions = {};
  for (const [key, value] of Object.entries(parameterDefinitions || {})) {
    descriptions[key] = value.description || '';
  }
  return descriptions;
}

function normalizeBazaarResource(resourceLike = {}) {
  const metadata = resourceLike.metadata || {};
  const parameters = resourceLike.parameters || metadata.parameters || [];
  const parameterDefinitions = normalizeParameterDefinitions(parameters, metadata);
  const parameterDescriptions = normalizeParameterDescriptions(parameterDefinitions, metadata);
  const parameterNames = normalizeParameterNames(parameters, metadata);
  const payment = resourceLike.payment || {};
  const resourceType = resourceLike.type || resourceLike.resourceType || metadata.resourceType || 'http';
  const httpMethod = resourceLike.method || resourceLike.httpMethod || metadata.httpMethod || 'GET';
  const url = resourceLike.url || resourceLike.resource || '';

  return {
    id: resourceLike.id || 'resource',
    url,
    resource: resourceLike.resource || url,
    type: resourceType,
    name: resourceLike.name || 'HTTP Paid Resource',
    description: resourceLike.description || 'Protected HTTP resource exposed through the x402 marketplace.',
    network: resourceLike.network || payment.network || metadata.paymentNetwork || X402_CONFIG.network,
    payTo: resourceLike.payTo || metadata.payTo || '',
    asset: resourceLike.asset || payment.asset || metadata.paymentAsset || X402_CONFIG.assetSymbol,
    price: resourceLike.price || payment.price || metadata.amountDisplay || X402_CONFIG.amountDisplay,
    routeTemplate: resourceLike.routeTemplate || null,
    parameters: parameterNames,
    tags: resourceLike.tags || metadata.tags || [],
    source: resourceLike.source || metadata.source || 'Example',
    mimeType: resourceLike.mimeType || metadata.mimeType || 'application/json',
    outputSchema: resourceLike.outputSchema || metadata.outputSchema || null,
    metadata: {
      parameters: parameterNames,
      parameterDescriptions,
      parameterDefinitions,
      tags: resourceLike.tags || metadata.tags || [],
      source: resourceLike.source || metadata.source || 'Example',
      httpMethod,
      resourceType,
      mimeType: resourceLike.mimeType || metadata.mimeType || 'application/json',
      outputSchema: resourceLike.outputSchema || metadata.outputSchema || null,
      paymentScheme: payment.scheme || metadata.paymentScheme || X402_CONFIG.scheme,
      paymentNetwork: resourceLike.network || payment.network || metadata.paymentNetwork || X402_CONFIG.network,
      paymentAsset: resourceLike.asset || payment.asset || metadata.paymentAsset || X402_CONFIG.assetSymbol,
      assetAddress: metadata.assetAddress || null,
      amountAtomic: metadata.amountAtomic || null,
      amountDisplay: resourceLike.price || payment.price || metadata.amountDisplay || X402_CONFIG.amountDisplay,
      explorerBaseUrl: metadata.explorerBaseUrl || 'https://stellar.expert/explorer/testnet/tx',
    },
  };
}

async function buildPaymentRequiredFromSellerChallenge(challenge = {}) {
  const discoveryHeaderResource = normalizeBazaarResource({
    ...(challenge.discovery || {}),
    payTo: challenge.payTo || challenge.discovery?.payTo || '',
    asset: challenge.asset || challenge.discovery?.asset,
    price: challenge.amount || challenge.discovery?.price,
  });

  return createPaymentRequired({
    amountDisplay: challenge.amount || challenge.discovery?.payment?.price || discoveryHeaderResource.price || X402_CONFIG.amountDisplay,
    payTo: challenge.payTo || discoveryHeaderResource.payTo,
    resource: discoveryHeaderResource,
    extra: {
      assetSymbol: challenge.asset || challenge.discovery?.payment?.asset || discoveryHeaderResource.asset || X402_CONFIG.assetSymbol,
      areFeesSponsored: Boolean(challenge.feeSponsorship ?? challenge.discovery?.payment?.feeSponsorship ?? true),
    },
  });
}

function buildRetryHeaders({ paymentPayload, settlementTx = null, mode = 'facilitator-settlement' }) {
  const encodedHeaders = encodePaymentHeaders(paymentPayload);

  if (mode === 'seller-verification') {
    const paymentProof = encodedHeaders['PAYMENT-SIGNATURE'];
    return {
      'x-payment': paymentProof,
      authorization: 'X402 ' + paymentProof,
    };
  }

  const headers = {
    ...encodedHeaders,
  };

  if (settlementTx) {
    headers['x-settlement-tx'] = settlementTx;
  }

  return headers;
}

function resultPriceValue(result) {
  const candidate = result?.price ?? result?.averagePrice;
  const numeric = typeof candidate === 'number' ? candidate : Number(candidate);
  return Number.isFinite(numeric) ? numeric : null;
}

function formatFinalResponseStep(result) {
  const numericPrice = resultPriceValue(result);
  if (numericPrice !== null && result?.unit) {
    return '[✓] Final Response: ₦' + numericPrice.toLocaleString('en-NG') + ' / ' + result.unit;
  }

  return '[✓] Final Response: Paid resource executed successfully';
}

export async function searchBazaar(query, { bazaarBaseUrl = resolveEnv().bazaarBaseUrl, limit = 10 } = {}) {
  const url = new URL('/discovery/search', bazaarBaseUrl);
  url.searchParams.set('q', query);
  url.searchParams.set('limit', String(limit));

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Bazaar search failed with status ' + response.status);
  }

  return response.json();
}

export async function getResource(resourceId, { bazaarBaseUrl = resolveEnv().bazaarBaseUrl } = {}) {
  const url = new URL('/discovery/resources', bazaarBaseUrl);
  url.searchParams.set('id', resourceId);

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error('Resource lookup failed with status ' + response.status);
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

export async function getPaymentRequiredFromResponse({ response, body }) {
  const paymentRequiredHeader = response.headers.get('PAYMENT-REQUIRED');
  if (paymentRequiredHeader) {
    const raw = Buffer.from(paymentRequiredHeader, 'base64').toString('utf8');
    return {
      mode: 'facilitator-settlement',
      paymentRequired: JSON.parse(raw),
    };
  }

  if (body?.paymentRequired) {
    return {
      mode: 'facilitator-settlement',
      paymentRequired: body.paymentRequired,
    };
  }

  if (body?.payment) {
    return {
      mode: 'seller-verification',
      paymentRequired: await buildPaymentRequiredFromSellerChallenge(body.payment),
      rawChallenge: body.payment,
    };
  }

  const discoveryHeader = parseJsonHeader(response.headers.get('X402-Discovery')) || parseJsonHeader(response.headers.get('x-bazaar-metadata'));
  const wwwAuthenticate = parseWwwAuthenticateHeader(response.headers.get('WWW-Authenticate'));

  if (discoveryHeader && wwwAuthenticate) {
    const challenge = {
      x402Version: Number(wwwAuthenticate['x402-version'] || X402_CONFIG.x402Version),
      scheme: wwwAuthenticate.scheme || X402_CONFIG.scheme,
      network: wwwAuthenticate.network || X402_CONFIG.network,
      asset: wwwAuthenticate.asset || discoveryHeader.payment?.asset || X402_CONFIG.assetSymbol,
      amount: wwwAuthenticate.amount || discoveryHeader.payment?.price || X402_CONFIG.amountDisplay,
      payTo: wwwAuthenticate.payTo || '',
      facilitator: wwwAuthenticate.facilitator || '',
      discovery: discoveryHeader,
    };

    return {
      mode: 'seller-verification',
      paymentRequired: await buildPaymentRequiredFromSellerChallenge(challenge),
      rawChallenge: challenge,
    };
  }

  throw new Error('Protected API did not return a supported x402 payment challenge');
}

export async function verifyWithFacilitator(paymentPayload, paymentRequirements, { facilitatorBaseUrl = resolveEnv().facilitatorBaseUrl } = {}) {
  const facilitator = createFacilitatorClient({ facilitatorBaseUrl });
  return facilitator.verify(paymentPayload, paymentRequirements);
}

export async function settleWithFacilitator(paymentPayload, paymentRequirements, { facilitatorBaseUrl = resolveEnv().facilitatorBaseUrl } = {}) {
  const facilitator = createFacilitatorClient({ facilitatorBaseUrl });
  return facilitator.settle(paymentPayload, paymentRequirements);
}

export async function retryPaidResource({ url, paymentPayload, settlementTx = null, mode = 'facilitator-settlement' }) {
  const response = await fetch(url, {
    method: 'GET',
    headers: buildRetryHeaders({ paymentPayload, settlementTx, mode }),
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
    throw new Error('Expected HTTP 402, received ' + initial.response.status);
  }

  const challenge = await getPaymentRequiredFromResponse(initial);
  const paymentRequired = challenge.paymentRequired;
  const paymentRequirements = paymentRequired.accepts?.[0];
  if (!paymentRequirements) {
    throw new Error('x402 challenge did not contain an acceptable payment requirement');
  }

  steps.push('[✓] API Invocation: Received HTTP 402 (' + (paymentRequirements.extra?.amountDisplay || X402_CONFIG.amountDisplay) + ' ' + (paymentRequirements.extra?.assetSymbol || X402_CONFIG.assetSymbol) + ' required)');

  const paymentPayload = await createSignedPaymentPayload(paymentRequired, env);
  steps.push('[✓] Stellar Signing: Signed Stellar USDC authorization entries');

  if (challenge.mode === 'seller-verification') {
    const retried = await retryPaidResource({
      url: initial.url,
      paymentPayload,
      mode: 'seller-verification',
    });

    if (!retried.response.ok) {
      throw new Error('Seller-managed paid API retry failed with status ' + retried.response.status);
    }

    steps.push('[✓] Seller Verification: Seller accepted the x402 payment proof');
    steps.push(formatFinalResponseStep(retried.body));

    return {
      steps,
      paymentRequired,
      paymentRequirements,
      paymentPayload,
      verification: null,
      settlement: null,
      invokedUrl: initial.url,
      transactionVerification: null,
      verifiedBeforePaidRetry: false,
      result: retried.body,
      integrationMode: 'seller-verification',
      payment: {
        amount: paymentRequirements.extra?.amountDisplay || X402_CONFIG.amountDisplay,
        amountAtomic: paymentRequirements.amount,
        asset: paymentRequirements.extra?.assetSymbol || X402_CONFIG.assetSymbol,
        assetAddress: paymentRequirements.asset,
        network: paymentRequirements.network,
      },
    };
  }

  const verification = await verifyWithFacilitator(paymentPayload, paymentRequirements, { facilitatorBaseUrl });
  if (!verification.isValid) {
    throw new Error('Facilitator verification failed: ' + (verification.invalidReason || 'UNKNOWN'));
  }
  steps.push('[✓] Facilitator Verification: Valid for payer ' + verification.payer);

  const settlement = await settleWithFacilitator(paymentPayload, paymentRequirements, { facilitatorBaseUrl });
  if (!settlement.success) {
    throw new Error('Settlement failed: ' + (settlement.errorReason || 'UNKNOWN'));
  }
  if (!/^[A-Fa-f0-9]{64}$/.test(String(settlement.transaction || ''))) {
    throw new Error('/settle did not return a real Stellar transaction hash');
  }
  steps.push('[✓] Facilitator Settlement: ' + settlement.transaction);

  const txVerification = await waitForTransactionOnTestnet(settlement.transaction, {
    expectedNetwork: paymentRequirements.network,
    expectedAmountAtomic: paymentRequirements.amount,
    expectedRecipient: paymentRequirements.payTo,
    expectedPayer: settlement.payer || env.buyerWalletId,
    envOverrides: env,
  });
  if (!txVerification.exists) {
    throw new Error('Transaction ' + settlement.transaction + ' was not found on Stellar testnet');
  }
  if (!txVerification.validations.success) {
    throw new Error('Transaction ' + settlement.transaction + ' was found but did not execute successfully');
  }
  if (!txVerification.validations.network) {
    throw new Error('Transaction ' + settlement.transaction + ' was not verified on Stellar testnet');
  }
  if (!txVerification.validations.asset) {
    throw new Error('Transaction ' + settlement.transaction + ' did not transfer the expected asset');
  }
  if (!txVerification.validations.amount) {
    throw new Error('Transaction ' + settlement.transaction + ' did not transfer the expected amount');
  }
  if (!txVerification.validations.recipient) {
    throw new Error('Transaction ' + settlement.transaction + ' did not pay the expected recipient');
  }
  if (!(settlement.payer ? txVerification.validations.payer : txVerification.transferEvent?.from === env.buyerWalletId)) {
    throw new Error('Transaction ' + settlement.transaction + ' did not debit the expected buyer account');
  }
  if (!txVerification.validations.linkedToSettlement) {
    throw new Error('Transaction ' + settlement.transaction + ' could not be linked to the expected x402 settlement transfer');
  }
  steps.push('[✓] Testnet Verification: Verified successful USDC transfer on Stellar testnet');

  const retried = await retryPaidResource({
    url: initial.url,
    paymentPayload,
    settlementTx: settlement.transaction,
    mode: 'facilitator-settlement',
  });
  if (!retried.response.ok) {
    throw new Error('Paid API retry failed with status ' + retried.response.status);
  }

  steps.push(formatFinalResponseStep(retried.body));

  return {
    steps,
    paymentRequired,
    paymentRequirements,
    paymentPayload,
    verification,
    settlement,
    invokedUrl: initial.url,
    transactionVerification: txVerification,
    verifiedBeforePaidRetry: true,
    integrationMode: 'facilitator-settlement',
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

  const searchStep = '[✓] Bazaar Search: Resolved ' + resource.id;
  const execution = await payAndCall({
    resource,
    parameters,
    facilitatorBaseUrl,
    envOverrides,
  });

  const transactionHash = execution.settlement?.transaction || execution.result?.settlementTx || null;
  const explorerUrl = transactionHash ? explorerUrlForTransaction(transactionHash) : null;

  return {
    query,
    resource,
    steps: [searchStep, ...execution.steps],
    payment: execution.payment,
    integrationMode: execution.integrationMode,
    verificationStatus: execution.verification ? (execution.verification.isValid ? 'verified' : 'rejected') : 'seller-managed',
    settlementStatus: execution.settlement ? (execution.settlement.success ? 'settled' : 'failed') : 'seller-managed',
    verification: execution.verification,
    settlement: execution.settlement,
    invokedUrl: execution.invokedUrl,
    transactionVerification: execution.transactionVerification,
    verifiedBeforePaidRetry: execution.verifiedBeforePaidRetry,
    transactionHash,
    explorerUrl,
    result: execution.result,
  };
}
