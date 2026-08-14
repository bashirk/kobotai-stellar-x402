import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import {
  Address,
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
  rpc,
  scValToNative,
} from '@stellar/stellar-sdk';
import { x402Client } from '@x402/core/client';
import { x402Facilitator } from '@x402/core/facilitator';
import {
  decodePaymentSignatureHeader,
  encodePaymentRequiredHeader,
  encodePaymentSignatureHeader,
} from '@x402/core/http';
import { HTTPFacilitatorClient, x402ResourceServer } from '@x402/core/server';
import {
  convertToTokenAmount,
  createEd25519Signer,
  getNetworkPassphrase,
  getRpcUrl,
  getUsdcAddress,
  STELLAR_TESTNET_CAIP2,
  USDC_TESTNET_ADDRESS,
} from '@x402/stellar';
import { ExactStellarScheme as ClientExactStellarScheme } from '@x402/stellar/exact/client';
import { ExactStellarScheme as FacilitatorExactStellarScheme } from '@x402/stellar/exact/facilitator';
import { ExactStellarScheme as ServerExactStellarScheme } from '@x402/stellar/exact/server';

export const STELLAR_TESTNET_USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

export const X402_CONFIG = Object.freeze({
  x402Version: 2,
  scheme: 'exact',
  network: STELLAR_TESTNET_CAIP2,
  assetSymbol: 'USDC',
  assetAddress: USDC_TESTNET_ADDRESS,
  amountDisplay: '0.01',
  amountAtomic: convertToTokenAmount('0.01', 7),
  maxTimeoutSeconds: 60,
});

const DEFAULT_RESOURCE_ID = 'resource';
const DEFAULT_RESOURCE_NAME = 'HTTP Paid Resource';
const DEFAULT_RESOURCE_DESCRIPTION = 'Protected HTTP resource exposed through the x402 marketplace.';

function safePublicKeyFromSecret(secret) {
  if (!secret) return '';

  try {
    return Keypair.fromSecret(secret).publicKey();
  } catch {
    return '';
  }
}

function normalizeBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }

  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseBalance(balance) {
  return Number.parseFloat(String(balance || 0));
}

function amountAtomicToBigInt(amountAtomic) {
  if (typeof amountAtomic === 'bigint') {
    return amountAtomic;
  }

  if (typeof amountAtomic === 'number' && Number.isFinite(amountAtomic)) {
    return BigInt(Math.trunc(amountAtomic));
  }

  if (typeof amountAtomic === 'string' && amountAtomic.trim()) {
    return BigInt(amountAtomic.trim());
  }

  throw new Error(`Invalid atomic amount: ${amountAtomic}`);
}

function expectedClassicUsdcAsset(env) {
  return `USDC:${env.stellarUsdcIssuer}`;
}

function extractUsdcTrustline(account, env) {
  return account.balances.find(
    (balance) => balance.asset_code === 'USDC' && balance.asset_issuer === env.stellarUsdcIssuer,
  ) || null;
}

function scValToAddressString(value) {
  try {
    return Address.fromScVal(value).toString();
  } catch {
    return null;
  }
}

function scValToReadableValue(value) {
  const address = scValToAddressString(value);
  if (address) {
    return address;
  }

  try {
    const native = scValToNative(value);
    if (typeof native === 'bigint') {
      return native.toString();
    }
    if (Array.isArray(native)) {
      return native.map((item) => (typeof item === 'bigint' ? item.toString() : item));
    }
    return native;
  } catch {
    return null;
  }
}

function extractEventAmountAtomic(value) {
  const native = scValToReadableValue(value);
  return amountAtomicFromNative(native);
}

function amountAtomicFromNative(value) {
  if (typeof value === 'bigint') {
    return value.toString();
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return BigInt(Math.trunc(value)).toString();
  }

  if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    return BigInt(value).toString();
  }

  if (!value || typeof value !== 'object') {
    return null;
  }

  for (const key of ['amount', 'value', 'i128', 'u128']) {
    if (key in value) {
      const extracted = amountAtomicFromNative(value[key]);
      if (extracted !== null) {
        return extracted;
      }
    }
  }

  return null;
}

function flattenContractEvents(contractEventsXdr = []) {
  return contractEventsXdr.flatMap((entry) => (Array.isArray(entry) ? entry : [entry]));
}

function normalizeTransferEvent(contractEvent) {
  const body = contractEvent.body().v0();
  const topics = body.topics().map((topic) => scValToReadableValue(topic));
  const [eventType, from, to, asset] = topics;

  return {
    eventType,
    from,
    to,
    asset,
    amountAtomic: extractEventAmountAtomic(body.data()),
  };
}

function transactionHashLooksValid(transaction) {
  return /^[A-Fa-f0-9]{64}$/.test(String(transaction || ''));
}


function extractNestedErrorMessage(error) {
  const parts = [
    error?.message,
    error?.cause?.message,
    error?.response?.data?.detail,
    error?.response?.data?.title,
    error?.response?.statusText,
    error?.detail,
  ].filter(Boolean);

  return parts.length ? Array.from(new Set(parts)).join(' | ') : 'Unknown upstream error';
}

function wrapUpstreamError(error, context) {
  const message = extractNestedErrorMessage(error);
  const wrapped = new Error(`${context}: ${message}`);
  wrapped.cause = error;
  wrapped.context = context;
  wrapped.upstreamMessage = message;
  wrapped.upstreamStatus = Number(error?.response?.status || error?.status || 0) || null;
  return wrapped;
}

export function resolveEnv(overrides = {}) {
  const env = { ...process.env, ...overrides };
  const pick = (...keys) => {
    const overrideKey = keys.find(
      (candidate) => overrides[candidate] !== undefined && overrides[candidate] !== null && overrides[candidate] !== '',
    );
    if (overrideKey) {
      return overrides[overrideKey];
    }

    const key = keys.find((candidate) => env[candidate] !== undefined && env[candidate] !== null && env[candidate] !== '');
    return key ? env[key] : undefined;
  };

  const dataDir = path.resolve(pick('DATA_DIR', 'dataDir') || 'data');
  const facilitatorPort = Number(pick('FACILITATOR_PORT', 'facilitatorPort') || 4001);
  const bazaarPort = Number(pick('BAZAAR_PORT', 'bazaarPort') || 4002);
  const demoApiPort = Number(pick('DEMO_API_PORT', 'demoApiPort') || 4003);
  const demoAgentPort = Number(pick('DEMO_AGENT_PORT', 'demoAgentPort') || 4005);

  const facilitatorBaseUrl = pick('FACILITATOR_BASE_URL', 'facilitatorBaseUrl') || `http://127.0.0.1:${facilitatorPort}`;
  const bazaarBaseUrl = pick('BAZAAR_BASE_URL', 'bazaarBaseUrl') || `http://127.0.0.1:${bazaarPort}`;
  const demoApiBaseUrl = pick('DEMO_API_BASE_URL', 'demoApiBaseUrl') || `http://127.0.0.1:${demoApiPort}`;
  const demoAgentBaseUrl = pick('DEMO_AGENT_BASE_URL', 'demoAgentBaseUrl') || `http://127.0.0.1:${demoAgentPort}`;

  const stellarNetwork = STELLAR_TESTNET_CAIP2;
  const stellarRpcUrl = pick('STELLAR_RPC_URL', 'stellarRpcUrl') || getRpcUrl(stellarNetwork);
  const stellarHorizonUrl = pick('STELLAR_HORIZON_URL', 'stellarHorizonUrl') || 'https://horizon-testnet.stellar.org';
  const stellarUsdcAssetAddress = pick('STELLAR_USDC_ASSET_ADDRESS', 'stellarUsdcAssetAddress') || getUsdcAddress(stellarNetwork);

  const sellerWalletSecret = pick('SELLER_WALLET_SECRET', 'sellerWalletSecret') || '';
  const sellerWalletId = pick('SELLER_WALLET_ID', 'sellerWalletId') || safePublicKeyFromSecret(sellerWalletSecret);

  const buyerWalletSecret = pick('BUYER_WALLET_SECRET', 'buyerWalletSecret') || '';
  const buyerWalletId = pick('BUYER_WALLET_ID', 'buyerWalletId') || safePublicKeyFromSecret(buyerWalletSecret);

  const facilitatorSettlementSecret = pick(
    'FACILITATOR_SETTLEMENT_SECRET',
    'FACILITATOR_PRIVATE_KEY',
    'facilitatorSettlementSecret',
    'facilitatorPrivateKey',
  ) || '';
  const facilitatorSettlementId = pick(
    'FACILITATOR_SETTLEMENT_ID',
    'FACILITATOR_ADDRESS',
    'facilitatorSettlementId',
    'facilitatorAddress',
  ) || safePublicKeyFromSecret(facilitatorSettlementSecret);

  const facilitatorFeeBumpSecret = pick(
    'FACILITATOR_FEE_BUMP_SECRET',
    'FACILITATOR_SPONSOR_SECRET',
    'FACILITATOR_SPONSOR_PRIVATE_KEY',
    'facilitatorFeeBumpSecret',
  ) || facilitatorSettlementSecret;
  const facilitatorFeeBumpId = pick(
    'FACILITATOR_FEE_BUMP_ID',
    'FACILITATOR_SPONSOR_WALLET',
    'FACILITATOR_SPONSOR_ADDRESS',
    'facilitatorFeeBumpId',
  ) || safePublicKeyFromSecret(facilitatorFeeBumpSecret) || facilitatorSettlementId;

  return {
    dataDir,
    facilitatorPort,
    bazaarPort,
    demoApiPort,
    demoAgentPort,
    facilitatorBaseUrl,
    bazaarBaseUrl,
    demoApiBaseUrl,
    demoAgentBaseUrl,
    stellarNetwork,
    stellarRpcUrl,
    stellarHorizonUrl,
    stellarUsdcIssuer: STELLAR_TESTNET_USDC_ISSUER,
    stellarUsdcAssetAddress,
    sellerWalletId,
    sellerWalletSecret,
    buyerWalletId,
    buyerWalletSecret,
    facilitatorSettlementSecret,
    facilitatorSettlementId,
    facilitatorFeeBumpSecret,
    facilitatorFeeBumpId,
    useMockStellar: normalizeBoolean(pick('USE_MOCK_STELLAR', 'useMockStellar'), false),
  };
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }

  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

export function hashValue(value) {
  return createHash('sha256').update(typeof value === 'string' ? value : stableStringify(value)).digest('hex');
}

export function hashPaymentPayload(paymentPayload) {
  return hashValue(paymentPayload);
}

export function explorerUrlForTransaction(transaction) {
  return `https://stellar.expert/explorer/testnet/tx/${transaction}`;
}

export function createWallet({ id, secret }) {
  return { id, secret };
}

export function assertFacilitatorConfig(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const missing = [];

  if (!env.sellerWalletId) missing.push('SELLER_WALLET_ID');
  if (!env.facilitatorSettlementSecret) missing.push('FACILITATOR_SETTLEMENT_SECRET');
  if (!env.facilitatorFeeBumpSecret) missing.push('FACILITATOR_FEE_BUMP_SECRET');

  if (missing.length) {
    throw new Error(`Missing Stellar facilitator configuration: ${missing.join(', ')}`);
  }

  if (env.useMockStellar) {
    throw new Error('USE_MOCK_STELLAR must be disabled for live Stellar testnet flows');
  }

  return env;
}

export function assertRealStellarConfig(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const missing = [];

  if (!env.sellerWalletId) missing.push('SELLER_WALLET_ID');
  if (!env.buyerWalletSecret) missing.push('BUYER_WALLET_SECRET');
  if (!env.facilitatorSettlementSecret) missing.push('FACILITATOR_SETTLEMENT_SECRET');
  if (!env.facilitatorFeeBumpSecret) missing.push('FACILITATOR_FEE_BUMP_SECRET');

  if (missing.length) {
    throw new Error(`Missing real Stellar configuration: ${missing.join(', ')}`);
  }

  if (env.useMockStellar) {
    throw new Error('USE_MOCK_STELLAR must be disabled for live Stellar testnet flows');
  }

  return env;
}

export async function createPaymentRequired({
  amountDisplay = X402_CONFIG.amountDisplay,
  payTo,
  resource,
  extra = {},
  envOverrides = {},
} = {}) {
  const env = resolveEnv(envOverrides);
  const scheme = new ServerExactStellarScheme();
  const parsed = await scheme.parsePrice(`$${amountDisplay}`, env.stellarNetwork);

  return {
    x402Version: X402_CONFIG.x402Version,
    resource,
    accepts: [
      {
        scheme: X402_CONFIG.scheme,
        network: env.stellarNetwork,
        asset: parsed.asset,
        amount: parsed.amount,
        payTo,
        maxTimeoutSeconds: X402_CONFIG.maxTimeoutSeconds,
        extra: {
          ...parsed.extra,
          areFeesSponsored: true,
          assetSymbol: X402_CONFIG.assetSymbol,
          amountDisplay,
          ...extra,
        },
      },
    ],
  };
}

export function createFacilitatorClient({ facilitatorBaseUrl = resolveEnv().facilitatorBaseUrl } = {}) {
  return new HTTPFacilitatorClient({ url: facilitatorBaseUrl });
}

export function createResourceServer(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const facilitatorClient = createFacilitatorClient({ facilitatorBaseUrl: env.facilitatorBaseUrl });

  return new x402ResourceServer(facilitatorClient).register(env.stellarNetwork, new ServerExactStellarScheme());
}

export function createStellarPaymentClient(envOverrides = {}) {
  const env = assertRealStellarConfig(envOverrides);
  const signer = createEd25519Signer(env.buyerWalletSecret, env.stellarNetwork);

  return new x402Client().register(
    'stellar:*',
    new ClientExactStellarScheme(signer, { url: env.stellarRpcUrl }),
  );
}

export async function createSignedPaymentPayload(paymentRequired, envOverrides = {}) {
  const env = assertRealStellarConfig(envOverrides);
  const client = createStellarPaymentClient(env);
  let paymentPayload = await client.createPaymentPayload(paymentRequired);

  const networkPassphrase = getNetworkPassphrase(env.stellarNetwork);
  const tx = new Transaction(paymentPayload.payload.transaction, networkPassphrase);
  const sorobanData = tx.toEnvelope().v1()?.tx()?.ext()?.sorobanData();

  if (sorobanData) {
    paymentPayload = {
      ...paymentPayload,
      payload: {
        ...paymentPayload.payload,
        transaction: TransactionBuilder.cloneFrom(tx, {
          fee: '1',
          sorobanData,
          networkPassphrase,
        })
          .build()
          .toXDR(),
      },
    };
  }

  return paymentPayload;
}

export function createStellarFacilitator(envOverrides = {}) {
  const env = assertRealStellarConfig(envOverrides);
  const settlementSigner = createEd25519Signer(env.facilitatorSettlementSecret, env.stellarNetwork);
  const feeBumpSigner = createEd25519Signer(env.facilitatorFeeBumpSecret, env.stellarNetwork);

  return new x402Facilitator().register(
    env.stellarNetwork,
    new FacilitatorExactStellarScheme([settlementSigner], {
      rpcConfig: { url: env.stellarRpcUrl },
      areFeesSponsored: true,
      feeBumpSigner,
    }),
  );
}

export async function ensureDataFiles(envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  await fs.mkdir(env.dataDir, { recursive: true });

  const resourcesPath = path.join(env.dataDir, 'resources.json');
  const settlementsPath = path.join(env.dataDir, 'settlements.json');

  try {
    await fs.access(resourcesPath);
  } catch {
    await fs.writeFile(resourcesPath, JSON.stringify([], null, 2));
  }

  try {
    await fs.access(settlementsPath);
  } catch {
    await fs.writeFile(settlementsPath, JSON.stringify([], null, 2));
  }

  return { resourcesPath, settlementsPath };
}



async function readJsonFile(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJsonFile(filePath, data) {
  await fs.writeFile(filePath, JSON.stringify(data, null, 2));
}

export async function listResources(envOverrides = {}) {
  const { resourcesPath } = await ensureDataFiles(envOverrides);
  return readJsonFile(resourcesPath, []);
}

export async function getResourceById(id, envOverrides = {}) {
  const resources = await listResources(envOverrides);
  return resources.find((resource) => resource.id === id) || null;
}

export function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '') || `resource-${randomUUID().slice(0, 8)}`;
}

function tokenize(value) {
  const stopWords = new Set(['a', 'an', 'the', 'for', 'in', 'on', 'to', 'of', 'find']);

  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      if (token.endsWith('ies')) return `${token.slice(0, -3)}y`;
      if (token.endsWith('oes')) return token.slice(0, -2);
      if (token.endsWith('ces')) return token.slice(0, -1);
      if (token.endsWith('ses') || token.endsWith('xes')) return token.slice(0, -2);
      if (token.endsWith('s') && token.length > 3) return token.slice(0, -1);
      return token;
    })
    .filter((token) => !stopWords.has(token));
}

function expandQueryTokens(tokens) {
  const expansions = {
    tomato: ['tomatoes'],
    tomatoes: ['tomato'],
    price: ['market', 'prices'],
    prices: ['price', 'market'],
    lagos: ['nigeria'],
    api: ['service', 'endpoint'],
  };

  const expanded = new Set(tokens);
  for (const token of tokens) {
    for (const synonym of expansions[token] || []) {
      expanded.add(synonym);
    }
  }
  return [...expanded];
}

function searchScore(query, resource) {
  const baseQueryTokens = tokenize(query);
  const queryTokens = expandQueryTokens(baseQueryTokens);
  const haystackTokens = new Set(
    tokenize([
      resource.id,
      resource.name,
      resource.description,
      resource.asset,
      resource.network,
      resource.price,
      ...(resource.metadata?.tags || []),
      ...(resource.metadata?.parameters || []),
    ].join(' ')),
  );

  const overlap = queryTokens.filter((token) => haystackTokens.has(token)).length;
  const denominator = Math.max(baseQueryTokens.length, 1);
  const base = Math.min(1, overlap / denominator);
  const queryLower = String(query || '').toLowerCase();
  const exactBonus = resource.name.toLowerCase().includes(queryLower) || resource.description.toLowerCase().includes(queryLower) ? 0.15 : 0;
  const apiBonus = queryLower.includes('api') && resource.type === 'http' ? 0.05 : 0;
  const capped = Math.min(0.99, Number((base + exactBonus + apiBonus).toFixed(2)));
  return capped;
}

export async function searchResources({ query, limit = 20, offset = 0 }, envOverrides = {}) {
  const resources = await listResources(envOverrides);
  const scored = resources
    .map((resource) => ({ resource, relevance: searchScore(query, resource) }))
    .filter((entry) => entry.relevance > 0)
    .sort((left, right) => right.relevance - left.relevance || left.resource.name.localeCompare(right.resource.name));

  return scored.slice(offset, offset + limit).map(({ resource, relevance }) => ({
    id: resource.id,
    name: resource.name,
    description: resource.description,
    relevance,
    network: resource.network,
    asset: resource.asset,
    price: resource.price,
    metadata: resource.metadata,
    url: resource.url,
    type: resource.type,
    payTo: resource.payTo,
  }));
}

export function buildCatalogEntryFromFacilitatorRequest(paymentPayload, paymentRequirements) {
  const resource = paymentPayload?.resource || {};
  const metadata = resource.metadata || {};
  const parameterDefinitions = metadata.parameterDefinitions || {};
  const id = resource.id || slugify(resource.name || resource.resource || DEFAULT_RESOURCE_NAME);

  return {
    id,
    url: resource.url || resource.resource || '',
    type: resource.type || 'http',
    name: resource.name || DEFAULT_RESOURCE_NAME,
    description: resource.description || DEFAULT_RESOURCE_DESCRIPTION,
    network: paymentRequirements.network,
    payTo: paymentRequirements.payTo,
    asset: paymentRequirements.extra?.assetSymbol || X402_CONFIG.assetSymbol,
    price: paymentRequirements.extra?.amountDisplay || X402_CONFIG.amountDisplay,
    routeTemplate: resource.routeTemplate || null,
    metadata: {
      parameters: resource.parameters || metadata.parameters || [],
      parameterDescriptions: metadata.parameterDescriptions || {},
      parameterDefinitions,
      tags: resource.tags || metadata.tags || [],
      source: resource.source || metadata.source || 'x402 metadata catalog',
      httpMethod: metadata.httpMethod || 'GET',
      resourceType: resource.type || metadata.resourceType || 'http',
      mimeType: resource.mimeType || metadata.mimeType || 'application/json',
      outputSchema: resource.outputSchema || metadata.outputSchema || null,
      paymentScheme: paymentRequirements.scheme,
      paymentNetwork: paymentRequirements.network,
      paymentAsset: paymentRequirements.extra?.assetSymbol || X402_CONFIG.assetSymbol,
      assetAddress: paymentRequirements.asset,
      amountAtomic: paymentRequirements.amount,
      explorerBaseUrl: metadata.explorerBaseUrl || 'https://stellar.expert/explorer/testnet/tx',
    },
    embedding: null,
  };
}

export function validateCatalogEntry(entry) {
  const required = ['id', 'url', 'type', 'name', 'description', 'network', 'payTo', 'asset', 'price'];
  for (const field of required) {
    if (!entry[field]) {
      return { valid: false, reason: `${field.toUpperCase()}_REQUIRED` };
    }
  }
  return { valid: true };
}

export async function upsertResource(entry, envOverrides = {}) {
  const validation = validateCatalogEntry(entry);
  if (!validation.valid) {
    return validation;
  }

  const { resourcesPath } = await ensureDataFiles(envOverrides);
  const resources = await readJsonFile(resourcesPath, []);
  const now = new Date().toISOString();
  const existingIndex = resources.findIndex((resource) => resource.id === entry.id);
  const record = {
    ...entry,
    metadata: entry.metadata || {},
    updatedAt: now,
    createdAt: existingIndex >= 0 ? resources[existingIndex].createdAt : now,
  };

  if (existingIndex >= 0) {
    resources[existingIndex] = record;
  } else {
    resources.push(record);
  }

  await writeJsonFile(resourcesPath, resources);
  return { valid: true, resource: record };
}

export async function publishCatalogResource(
  resource,
  {
    bazaarBaseUrl = resolveEnv().bazaarBaseUrl,
    retries = 8,
    retryDelayMs = 500,
  } = {},
) {
  let lastError = null;

  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(new URL('/internal/catalog', bazaarBaseUrl), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ resource }),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        throw new Error(`Bazaar catalog request failed with status ${response.status}${body ? `: ${body}` : ''}`);
      }

      return response.json().catch(() => ({ ok: true, resource }));
    } catch (error) {
      lastError = error;
      if (attempt < retries) {
        await sleep(retryDelayMs);
        continue;
      }
    }
  }

  throw lastError || new Error('Failed to publish catalog resource');
}

export async function getSettlements(envOverrides = {}) {
  const { settlementsPath } = await ensureDataFiles(envOverrides);
  return readJsonFile(settlementsPath, []);
}

export async function getSettlementByTransaction(transaction, envOverrides = {}) {
  const settlements = await getSettlements(envOverrides);
  return settlements.find((entry) => entry.transaction === transaction) || null;
}

export async function getSettlementByPaymentDigest(paymentDigest, envOverrides = {}) {
  const settlements = await getSettlements(envOverrides);
  return settlements.find((entry) => entry.paymentDigest === paymentDigest) || null;
}

export async function inspectTransactionOnTestnet(
  transaction,
  {
    expectedNetwork = X402_CONFIG.network,
    expectedAsset = null,
    expectedAmountAtomic = null,
    expectedRecipient = null,
    expectedPayer = null,
    expectedSourceAccount = null,
    envOverrides = {},
  } = {},
) {
  const env = resolveEnv(envOverrides);
  const horizon = new Horizon.Server(env.stellarHorizonUrl);
  const rpcServer = new rpc.Server(env.stellarRpcUrl);
  let network;

  try {
    network = await rpcServer.getNetwork();
  } catch (error) {
    throw wrapUpstreamError(
      error,
      `Failed to query Stellar RPC network metadata from ${env.stellarRpcUrl}`,
    );
  }

  let horizonRecord;
  try {
    horizonRecord = await horizon.transactions().transaction(transaction).call();
  } catch (error) {
    const status = Number(error?.response?.status || error?.status || 0);
    if (status === 404) {
      return {
        exists: false,
        successful: false,
        networkPassphrase: network.passphrase,
        network: env.stellarNetwork,
        record: null,
        rpcRecord: null,
        transferEvent: null,
        validations: {
          hash: transactionHashLooksValid(transaction),
          network: false,
          success: false,
          asset: false,
          amount: false,
          recipient: false,
          payer: false,
          sourceAccount: false,
          linkedToSettlement: false,
        },
      };
    }

    throw wrapUpstreamError(
      error,
      `Failed to fetch Stellar transaction ${transaction} from Horizon ${env.stellarHorizonUrl}`,
    );
  }

  let rpcRecord;
  try {
    rpcRecord = await rpcServer.getTransaction(transaction);
  } catch (error) {
    throw wrapUpstreamError(
      error,
      `Failed to fetch Stellar transaction ${transaction} from RPC ${env.stellarRpcUrl}`,
    );
  }
  const contractEvents = flattenContractEvents(rpcRecord?.events?.contractEventsXdr || []);
  const transferEvents = contractEvents
    .map((event) => normalizeTransferEvent(event))
    .filter((event) => event.eventType === 'transfer');

  const expectedAssetValue = expectedAsset || expectedClassicUsdcAsset(env);
  const expectedAmountValue = expectedAmountAtomic === null ? null : amountAtomicToBigInt(expectedAmountAtomic).toString();
  const matchingTransfer = transferEvents.find((event) => {
    const assetMatches = !expectedAssetValue || event.asset === expectedAssetValue;
    const amountMatches = expectedAmountValue === null || event.amountAtomic === expectedAmountValue;
    const recipientMatches = !expectedRecipient || event.to === expectedRecipient;
    const payerMatches = !expectedPayer || event.from === expectedPayer;
    return assetMatches && amountMatches && recipientMatches && payerMatches;
  }) || null;

  const sourceAccount = horizonRecord.source_account || null;
  const validations = {
    hash: transactionHashLooksValid(transaction),
    network: expectedNetwork ? network.passphrase === Networks.TESTNET : true,
    success: horizonRecord.successful === true && rpcRecord.status === 'SUCCESS',
    asset: expectedAssetValue ? matchingTransfer?.asset === expectedAssetValue : Boolean(matchingTransfer?.asset),
    amount: expectedAmountValue !== null ? matchingTransfer?.amountAtomic === expectedAmountValue : Boolean(matchingTransfer?.amountAtomic),
    recipient: expectedRecipient ? matchingTransfer?.to === expectedRecipient : Boolean(matchingTransfer?.to),
    payer: expectedPayer ? matchingTransfer?.from === expectedPayer : Boolean(matchingTransfer?.from),
    sourceAccount: expectedSourceAccount ? sourceAccount === expectedSourceAccount : Boolean(sourceAccount),
    linkedToSettlement: Boolean(matchingTransfer),
  };

  return {
    exists: true,
    successful: validations.success,
    network: env.stellarNetwork,
    networkPassphrase: network.passphrase,
    record: horizonRecord,
    rpcRecord,
    sourceAccount,
    feeAccount: horizonRecord.fee_account || null,
    transferEvent: matchingTransfer,
    transferEvents,
    validations,
  };
}

export async function waitForTransactionOnTestnet(
  transaction,
  {
    timeoutMs = 20000,
    intervalMs = 1500,
    ...options
  } = {},
) {
  const startedAt = Date.now();
  let latestResult = null;

  while (Date.now() - startedAt <= timeoutMs) {
    latestResult = await inspectTransactionOnTestnet(transaction, options);
    if (
      latestResult.exists
      && latestResult.validations.hash
      && latestResult.validations.network
      && latestResult.validations.success
      && latestResult.validations.asset
      && latestResult.validations.amount
      && latestResult.validations.recipient
      && latestResult.validations.payer
      && latestResult.validations.linkedToSettlement
      && (!options.expectedSourceAccount || latestResult.validations.sourceAccount)
    ) {
      return latestResult;
    }

    await sleep(intervalMs);
  }

  return latestResult || inspectTransactionOnTestnet(transaction, options);
}

export async function verifyTransactionOnTestnet(transaction, envOverrides = {}) {
  const inspection = await inspectTransactionOnTestnet(transaction, { envOverrides });
  return { exists: inspection.exists, record: inspection.record, inspection };
}

export async function recordSettlement({ paymentPayload, paymentRequirements, settleResult }, envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const { settlementsPath } = await ensureDataFiles(env);
  const settlements = await readJsonFile(settlementsPath, []);
  const paymentDigest = hashPaymentPayload(paymentPayload);
  const verification = await inspectTransactionOnTestnet(settleResult.transaction, {
    expectedNetwork: paymentRequirements.network,
    expectedAsset: expectedClassicUsdcAsset(env),
    expectedAmountAtomic: paymentRequirements.amount,
    expectedRecipient: paymentRequirements.payTo,
    expectedPayer: settleResult.payer || null,
    envOverrides: env,
  });
  const createdAt = new Date().toISOString();

  const record = {
    transaction: settleResult.transaction,
    createdAt,
    paymentDigest,
    payer: settleResult.payer || null,
    recipient: paymentRequirements.payTo,
    amountAtomic: paymentRequirements.amount,
    amountDisplay: paymentRequirements.extra?.amountDisplay || X402_CONFIG.amountDisplay,
    assetAddress: paymentRequirements.asset,
    assetSymbol: paymentRequirements.extra?.assetSymbol || X402_CONFIG.assetSymbol,
    network: paymentRequirements.network,
    resourceId: paymentPayload?.resource?.id || null,
    resourceUrl: paymentPayload?.resource?.url || paymentPayload?.resource?.resource || null,
    explorerUrl: explorerUrlForTransaction(settleResult.transaction),
    confirmedOnTestnet: verification.exists,
    verifiedSuccessful: verification.validations?.success || false,
    verifiedRecipient: verification.transferEvent?.to || null,
    verifiedPayer: verification.transferEvent?.from || null,
    verifiedAmountAtomic: verification.transferEvent?.amountAtomic || null,
    verifiedAsset: verification.transferEvent?.asset || null,
  };

  const existingIndex = settlements.findIndex((entry) => entry.transaction === record.transaction || entry.paymentDigest === paymentDigest);
  if (existingIndex >= 0) {
    settlements[existingIndex] = { ...settlements[existingIndex], ...record };
  } else {
    settlements.push(record);
  }

  await writeJsonFile(settlementsPath, settlements);
  return record;
}

export async function isReplayPayment(paymentPayload, envOverrides = {}) {
  const paymentDigest = hashPaymentPayload(paymentPayload);
  const existing = await getSettlementByPaymentDigest(paymentDigest, envOverrides);
  return { replayed: Boolean(existing), record: existing };
}

export function encodePaymentRequired(paymentRequired) {
  return encodePaymentRequiredHeader(paymentRequired);
}

export function encodePaymentHeaders(paymentPayload) {
  return { 'PAYMENT-SIGNATURE': encodePaymentSignatureHeader(paymentPayload) };
}

export function parsePaymentHeader(headerValue) {
  if (!headerValue || typeof headerValue !== 'string') {
    return null;
  }

  try {
    return decodePaymentSignatureHeader(headerValue);
  } catch {
    return null;
  }
}

export function validatePaymentPayload(paymentPayload, { expectedRecipient, expectedAmountAtomic, envOverrides = {} } = {}) {
  const env = resolveEnv(envOverrides);
  if (!paymentPayload || typeof paymentPayload !== 'object') {
    return { valid: false, reason: 'PAYMENT_INVALID' };
  }

  if (paymentPayload.x402Version !== X402_CONFIG.x402Version) {
    return { valid: false, reason: 'INVALID_X402_VERSION' };
  }

  if (!paymentPayload.accepted || typeof paymentPayload.accepted !== 'object') {
    return { valid: false, reason: 'PAYMENT_INVALID' };
  }

  if (paymentPayload.accepted.scheme !== X402_CONFIG.scheme) {
    return { valid: false, reason: 'INVALID_SCHEME' };
  }

  if (paymentPayload.accepted.network !== env.stellarNetwork) {
    return { valid: false, reason: 'INVALID_NETWORK' };
  }

  if (paymentPayload.accepted.asset !== env.stellarUsdcAssetAddress) {
    return { valid: false, reason: 'INVALID_ASSET' };
  }

  if (expectedRecipient && paymentPayload.accepted.payTo !== expectedRecipient) {
    return { valid: false, reason: 'INVALID_RECIPIENT' };
  }

  if (expectedAmountAtomic && paymentPayload.accepted.amount !== expectedAmountAtomic) {
    return { valid: false, reason: 'INVALID_AMOUNT' };
  }

  if (!paymentPayload.payload || typeof paymentPayload.payload.transaction !== 'string') {
    return { valid: false, reason: 'PAYMENT_INVALID' };
  }

  return { valid: true };
}

export async function verifyPaidRequest({
  paymentHeader,
  settlementHeader,
  expectedRecipient,
  expectedAmountAtomic = X402_CONFIG.amountAtomic,
  envOverrides = {},
} = {}) {
  const paymentPayload = typeof paymentHeader === 'string' ? parsePaymentHeader(paymentHeader) : paymentHeader;
  if (!paymentPayload) {
    return { valid: false, reason: 'PAYMENT_INVALID' };
  }

  const validation = validatePaymentPayload(paymentPayload, {
    expectedRecipient,
    expectedAmountAtomic,
    envOverrides,
  });
  if (!validation.valid) {
    return validation;
  }

  if (!settlementHeader) {
    return { valid: false, reason: 'PAYMENT_NOT_SETTLED' };
  }

  const settlement = await getSettlementByTransaction(settlementHeader, envOverrides);
  if (!settlement) {
    return { valid: false, reason: 'PAYMENT_NOT_SETTLED' };
  }

  const paymentDigest = hashPaymentPayload(paymentPayload);
  if (settlement.paymentDigest !== paymentDigest) {
    return { valid: false, reason: 'PAYMENT_MISMATCH' };
  }

  const verification = await inspectTransactionOnTestnet(settlement.transaction, {
    expectedNetwork: settlement.network,
    expectedAsset: expectedClassicUsdcAsset(resolveEnv(envOverrides)),
    expectedAmountAtomic,
    expectedRecipient,
    expectedPayer: settlement.payer || null,
    envOverrides,
  });
  if (!verification.exists) {
    return { valid: false, reason: 'TRANSACTION_NOT_FOUND' };
  }

  if (!verification.validations.success) {
    return { valid: false, reason: 'TRANSACTION_FAILED' };
  }

  if (!verification.validations.network) {
    return { valid: false, reason: 'INVALID_NETWORK' };
  }

  if (!verification.validations.asset) {
    return { valid: false, reason: 'INVALID_ASSET' };
  }

  if (!verification.validations.amount) {
    return { valid: false, reason: 'INVALID_AMOUNT' };
  }

  if (!verification.validations.recipient) {
    return { valid: false, reason: 'INVALID_RECIPIENT' };
  }

  if (settlement.payer && !verification.validations.payer) {
    return { valid: false, reason: 'INVALID_PAYER' };
  }

  return {
    valid: true,
    paymentPayload,
    settlement,
    transactionRecord: verification.record,
    transactionVerification: verification,
  };
}

export async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }

  if (!chunks.length) {
    return {};
  }

  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload, null, 2);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

export function extractSearchParams(req) {
  return new URL(req.url, 'http://127.0.0.1').searchParams;
}

export async function fundWithFriendbot(publicKey) {
  const url = new URL('https://friendbot.stellar.org');
  url.searchParams.set('addr', publicKey);
  const response = await fetch(url);
  if (!response.ok) {
    const message = await response.text();
    throw new Error(`Friendbot funding failed for ${publicKey}: ${response.status} ${message}`);
  }

  return response.json();
}

export async function loadAccount(publicKey, envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const server = new Horizon.Server(env.stellarHorizonUrl);

  try {
    return await server.loadAccount(publicKey);
  } catch (error) {
    const status = Number(error?.response?.status || error?.status || 0);
    if (status === 404) {
      throw error;
    }

    throw wrapUpstreamError(
      error,
      `Failed to load Stellar account ${publicKey} from Horizon ${env.stellarHorizonUrl}`,
    );
  }
}

export async function inspectTestnetReadiness(envOverrides = {}) {
  const env = assertRealStellarConfig(envOverrides);
  const requiredAmountAtomic = amountAtomicToBigInt(X402_CONFIG.amountAtomic);

  async function inspectAccount(label, publicKey) {
    try {
      const account = await loadAccount(publicKey, env);
      const nativeBalance = parseBalance(account.balances.find((balance) => balance.asset_type === 'native')?.balance || '0');
      const usdcTrustline = extractUsdcTrustline(account, env);

      return {
        label,
        publicKey,
        exists: true,
        nativeBalance,
        usdcTrustline: usdcTrustline ? {
          balance: usdcTrustline.balance,
          limit: usdcTrustline.limit,
          assetCode: usdcTrustline.asset_code,
          assetIssuer: usdcTrustline.asset_issuer,
        } : null,
      };
    } catch (error) {
      const status = Number(error?.response?.status || error?.status || 0);
      if (status === 404) {
        return {
          label,
          publicKey,
          exists: false,
          nativeBalance: 0,
          usdcTrustline: null,
        };
      }

      throw wrapUpstreamError(
        error,
        `Stellar testnet readiness check failed while inspecting ${label} account ${publicKey}`,
      );
    }
  }

  const [buyer, seller, facilitatorSettlement, facilitatorFeeBump] = await Promise.all([
    inspectAccount('buyer', env.buyerWalletId),
    inspectAccount('seller', env.sellerWalletId),
    inspectAccount('facilitator-settlement', env.facilitatorSettlementId),
    inspectAccount('facilitator-fee-bump', env.facilitatorFeeBumpId),
  ]);

  const buyerUsdcBalanceAtomic = buyer.usdcTrustline
    ? amountAtomicToBigInt(convertToTokenAmount(buyer.usdcTrustline.balance, 7))
    : 0n;

  return {
    buyer,
    seller,
    facilitatorSettlement,
    facilitatorFeeBump,
    buyerPublicKey: env.buyerWalletId,
    sellerPublicKey: env.sellerWalletId,
    facilitatorFeeBumpPublicKey: env.facilitatorFeeBumpId,
    expectedUsdcIssuer: env.stellarUsdcIssuer,
    expectedUsdcAsset: expectedClassicUsdcAsset(env),
    requiredAmountAtomic: requiredAmountAtomic.toString(),
    requiredAmountDisplay: X402_CONFIG.amountDisplay,
    checks: {
      buyerExists: buyer.exists,
      buyerHasSufficientXlm: buyer.nativeBalance > 0,
      buyerHasUsdcTrustline: Boolean(buyer.usdcTrustline),
      buyerUsdcIssuerMatches: buyer.usdcTrustline?.assetIssuer === env.stellarUsdcIssuer,
      buyerHasRequiredUsdcBalance: buyerUsdcBalanceAtomic >= requiredAmountAtomic,
      sellerExists: seller.exists,
      sellerHasUsdcTrustline: Boolean(seller.usdcTrustline),
      sellerUsdcIssuerMatches: seller.usdcTrustline?.assetIssuer === env.stellarUsdcIssuer,
      facilitatorFeeBumpExists: facilitatorFeeBump.exists,
      facilitatorFeeBumpHasSufficientXlm: facilitatorFeeBump.nativeBalance > 0,
    },
  };
}

export async function assertTestnetReadiness(envOverrides = {}) {
  let readiness;
  try {
    readiness = await inspectTestnetReadiness(envOverrides);
  } catch (error) {
    throw wrapUpstreamError(
      error,
      'Live Stellar testnet readiness check could not complete due to upstream network failure',
    );
  }
  const failures = [];

  if (!readiness.checks.buyerExists) failures.push('Buyer account does not exist on Stellar testnet');
  if (!readiness.checks.buyerHasSufficientXlm) failures.push('Buyer account does not have sufficient testnet XLM');
  if (!readiness.checks.buyerHasUsdcTrustline) failures.push('Buyer account is missing the Stellar testnet USDC trustline');
  if (!readiness.checks.buyerUsdcIssuerMatches) failures.push('Buyer USDC trustline issuer does not match the expected Stellar testnet USDC issuer');
  if (!readiness.checks.buyerHasRequiredUsdcBalance) failures.push(`Buyer account does not have the required ${readiness.requiredAmountDisplay} testnet USDC balance`);
  if (!readiness.checks.sellerExists) failures.push('Seller account does not exist on Stellar testnet');
  if (!readiness.checks.sellerHasUsdcTrustline) failures.push('Seller account is missing the Stellar testnet USDC trustline');
  if (!readiness.checks.sellerUsdcIssuerMatches) failures.push('Seller USDC trustline issuer does not match the expected Stellar testnet USDC issuer');
  if (!readiness.checks.facilitatorFeeBumpExists) failures.push('Facilitator fee-bump account does not exist on Stellar testnet');
  if (!readiness.checks.facilitatorFeeBumpHasSufficientXlm) failures.push('Facilitator fee-bump account does not have sufficient testnet XLM');

  if (failures.length) {
    throw new Error(`Live Stellar testnet readiness check failed: ${failures.join('; ')}`);
  }

  return readiness;
}

export async function ensureUsdcTrustline(secret, envOverrides = {}) {
  const env = resolveEnv(envOverrides);
  const keypair = Keypair.fromSecret(secret);
  const server = new Horizon.Server(env.stellarHorizonUrl);
  const account = await server.loadAccount(keypair.publicKey());
  const hasTrustline = account.balances.some(
    (balance) => balance.asset_code === 'USDC' && balance.asset_issuer === env.stellarUsdcIssuer,
  );

  if (hasTrustline) {
    return { changed: false, account: keypair.publicKey() };
  }

  const usdc = new Asset('USDC', env.stellarUsdcIssuer);
  const tx = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.changeTrust({ asset: usdc }))
    .setTimeout(30)
    .build();

  tx.sign(keypair);
  await server.submitTransaction(tx);
  return { changed: true, account: keypair.publicKey() };
}

export async function getAccountBalances(publicKey, envOverrides = {}) {
  const account = await loadAccount(publicKey, envOverrides);
  return account.balances;
}
