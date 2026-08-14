import { NextResponse } from 'next/server'
import {
  create402Response,
  createPaymentResponseHeader,
  extractPaidRequestProof,
  getX402ConfigurationError,
  verifySettledPayment,
} from '@/lib/x402'

export const dynamic = 'force-dynamic'

const prices: Record<string, number> = {
  'tomatoes:lagos': 18500,
  'maize:abuja': 9200,
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const product = url.searchParams.get('product')?.trim().toLowerCase()
  const location = url.searchParams.get('location')?.trim().toLowerCase()

  if (!product || !location) {
    return NextResponse.json({ error: 'product and location are required' }, { status: 400 })
  }

  const price = prices[`${product}:${location}`]
  if (!price) {
    return NextResponse.json({ error: 'market price not found' }, { status: 404 })
  }

  const configurationError = getX402ConfigurationError()
  if (configurationError) {
    return NextResponse.json(
      { error: 'X402_NOT_CONFIGURED', message: configurationError },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    )
  }

  const proof = extractPaidRequestProof(request)
  if (!proof) return create402Response()

  const verification = await verifySettledPayment(proof)
  if (!verification.valid) {
    return create402Response(verification.reason || 'PAYMENT_NOT_SETTLED')
  }

  return NextResponse.json(
    {
      product,
      location,
      price,
      currency: 'NGN',
      unit: 'crate',
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        'PAYMENT-RESPONSE': createPaymentResponseHeader(verification),
        'Cache-Control': 'no-store',
      },
    }
  )
}
