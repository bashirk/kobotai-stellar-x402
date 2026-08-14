import { NextResponse } from 'next/server'

export const X402_VERSION = 2 as const
export const X402_SCHEME = 'exact' as const
export const X402_NETWORK = 'stellar:testnet' as const
export const X402_ASSET_SYMBOL = 'USDC' as const
export const X402_USDC_CONTRACT = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA' as const
export const X402_PRICE_DISPLAY = '0.01' as const
export const X402_PRICE_ATOMIC = '100000' as const

export type ResourceMetadata = {
  id: string
  name: string
  description: string
  url: string
  resource: string
  type: 'http'
  resourceType: 'http'
  method: 'GET'
  network: typeof X402_NETWORK
  payTo: string
  asset: typeof X402_ASSET_SYMBOL
  price: typeof X402_PRICE_DISPLAY
  parameters: Record<string, { type: 'string'; required: boolean; description: string }>
  tags: string[]
}

type PaidRequestProof = {
  paymentSignature: string
  settlementTransaction: string
}

type SettlementVerification = {
  valid: boolean
  reason?: string
  settlement?: {
    transaction: string
    network: string
    payer?: string
    amountAtomic: string
  }
}

function encodeBase64Json(value: unknown) {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64')
}

function facilitatorBaseUrl() {
  return process.env.X402_FACILITATOR_URL?.trim().replace(/\/$/, '') || ''
}

function sellerAddress() {
  return process.env.X402_SELLER_STELLAR_ADDRESS?.trim() || ''
}

function isStellarAccount(value: string) {
  return /^G[A-Z2-7]{55}$/.test(value)
}

export function getX402ConfigurationError() {
  if (!facilitatorBaseUrl()) return 'X402_FACILITATOR_URL is not configured'
  if (!isStellarAccount(sellerAddress())) {
    return 'X402_SELLER_STELLAR_ADDRESS is not a valid Stellar account'
  }
  return null
}

export function createResourceMetadata(): ResourceMetadata {
  const url = 'https://api.example.com/api/v1/market-prices'

  return {
    id: 'example-market-prices',
    name: 'Example Market Prices API',
    description: 'Paid commodity market-price data.',
    url,
    resource: url,
    type: 'http',
    resourceType: 'http',
    method: 'GET',
    network: X402_NETWORK,
    payTo: sellerAddress(),
    asset: X402_ASSET_SYMBOL,
    price: X402_PRICE_DISPLAY,
    parameters: {
      product: { type: 'string', required: true, description: 'Product to price.' },
      location: { type: 'string', required: true, description: 'Market location.' },
    },
    tags: ['market', 'prices', 'api'],
  }
}

export function createPaymentRequired(resource = createResourceMetadata()) {
  return {
    x402Version: X402_VERSION,
    resource,
    accepts: [
      {
        scheme: X402_SCHEME,
        network: X402_NETWORK,
        asset: X402_USDC_CONTRACT,
        amount: X402_PRICE_ATOMIC,
        payTo: sellerAddress(),
        maxTimeoutSeconds: 60,
        extra: {
          areFeesSponsored: true,
          assetSymbol: X402_ASSET_SYMBOL,
          amountDisplay: X402_PRICE_DISPLAY,
        },
      },
    ],
  }
}

export function create402Response(reason = 'PAYMENT_REQUIRED') {
  const resource = createResourceMetadata()
  const paymentRequired = createPaymentRequired(resource)

  return NextResponse.json(
    { error: reason, paymentRequired },
    {
      status: 402,
      headers: {
        'PAYMENT-REQUIRED': encodeBase64Json(paymentRequired),
        'x-bazaar-metadata': JSON.stringify(resource),
        'Cache-Control': 'no-store',
      },
    }
  )
}

export function extractPaidRequestProof(request: Request): PaidRequestProof | null {
  const paymentSignature = request.headers.get('payment-signature')?.trim()
  const settlementTransaction = request.headers.get('x-settlement-tx')?.trim()

  if (!paymentSignature || !settlementTransaction) return null
  if (paymentSignature.length > 64_000) return null
  if (!/^[A-Fa-f0-9]{64}$/.test(settlementTransaction)) return null

  return { paymentSignature, settlementTransaction }
}

export async function verifySettledPayment(proof: PaidRequestProof): Promise<SettlementVerification> {
  const baseUrl = facilitatorBaseUrl()
  if (!baseUrl) return { valid: false, reason: 'X402_FACILITATOR_URL is not configured' }

  try {
    const response = await fetch(`${baseUrl}/verify-settlement`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(proof),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })

    if (!response.ok) {
      return { valid: false, reason: `Facilitator returned HTTP ${response.status}` }
    }

    const result = (await response.json()) as SettlementVerification
    if (!result.valid || !result.settlement?.transaction) {
      return { valid: false, reason: result.reason || 'PAYMENT_NOT_SETTLED' }
    }

    return result
  } catch (error) {
    return {
      valid: false,
      reason: error instanceof Error ? `Facilitator request failed: ${error.message}` : 'Facilitator request failed',
    }
  }
}

export function createPaymentResponseHeader(verification: SettlementVerification) {
  return encodeBase64Json({
    success: true,
    transaction: verification.settlement?.transaction,
    network: verification.settlement?.network || X402_NETWORK,
    payer: verification.settlement?.payer,
    amount: verification.settlement?.amountAtomic || X402_PRICE_ATOMIC,
  })
}
