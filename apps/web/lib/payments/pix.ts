import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

export const demoPersonal = 'f0291878-1c10-4fc8-b4cb-4a2db7a717e8'
const dayMs = 86_400_000
const renewalWindowMs = 7 * dayMs
export const pixOffers = {
  pro: { cents: 1990, name: 'Pro' },
  performance: { cents: 2990, name: 'Performance' },
  demo: { cents: 1, name: 'Teste Pix' },
} as const

export type PixPlan = keyof typeof pixOffers
export type PixCharge = {
  id: string
  personal_id: string
  plan: PixPlan
  amount_cents: number
  payer_email: string
  state: 'creating' | 'pending' | 'approved' | 'closed' | 'reversed'
  provider_id: string | null
  access_until: string | null
  renew_access_from: string | null
  expires_at: string
  qr_code: string | null
  qr_image: string | null
}

type ProviderPayment = {
  id: number | string
  external_reference: string
  transaction_amount: number
  transaction_amount_refunded?: number
  currency_id: string
  payment_method_id: string
  live_mode?: boolean
  status: string
  date_approved: string | null
  date_of_expiration?: string
  date_last_updated: string
  point_of_interaction?: { transaction_data?: { qr_code?: string; qr_code_base64?: string } }
}

export function billingDatabase() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!key) return null
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

export function pixDemoEnabledFor(personalId: string) {
  return personalId === demoPersonal && process.env.SHAPEOS_PIX_DEMO_ENABLED === 'true'
}

export function pixAvailable(plan: PixPlan, personalId: string) {
  if (!process.env.MERCADO_PAGO_ACCESS_TOKEN || !process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.MERCADO_PAGO_WEBHOOK_SECRET) return false
  return plan === 'demo'
    ? pixDemoEnabledFor(personalId)
    : process.env.SHAPEOS_PIX_ENABLED === 'true'
}

export function canRenewPix(plan: PixPlan, accessUntil: string | null, now = Date.now()) {
  if (plan === 'demo' || !accessUntil) return false
  const remaining = Date.parse(accessUntil) - now
  return remaining > 0 && remaining <= renewalWindowMs
}

export async function currentPixAccess(personalId: string) {
  const db = billingDatabase()
  if (!db) return { access: null, error: false }
  const { data, error } = await db.from('personal_pix_payments').select('id,plan,access_until')
    .eq('personal_id', personalId).eq('state', 'approved').gt('access_until', new Date().toISOString())
    .order('access_until', { ascending: false }).limit(1).maybeSingle()
  return { access: data as Pick<PixCharge, 'id' | 'plan' | 'access_until'> | null, error: Boolean(error) }
}

export async function personalStudentLimit(personalId: string) {
  const db = billingDatabase()
  if (!db) return null
  const { data, error } = await db.rpc('personal_student_limit', { p_personal: personalId })
  return !error && typeof data === 'number' ? data : null
}

export async function personalPixConfirmation(personalId: string, chargeId: string) {
  const db = billingDatabase()
  if (!db) return null
  const { data, error } = await db.from('personal_pix_payments')
    .select('id,plan,amount_cents,provider_id,access_until')
    .eq('id', chargeId).eq('personal_id', personalId).eq('state', 'approved').maybeSingle()
  if (error) throw error
  return data as Pick<PixCharge, 'id' | 'plan' | 'amount_cents' | 'provider_id' | 'access_until'> | null
}

export class PixProviderError extends Error {
  constructor(readonly status: number) { super('O Mercado Pago não conseguiu processar o Pix.') }
}

async function providerRequest(path: string, init?: RequestInit): Promise<ProviderPayment> {
  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN
  if (!token) throw new Error('Mercado Pago indisponível.')
  const response = await fetch('https://api.mercadopago.com/v1/payments' + path, {
    ...init,
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...init?.headers },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new PixProviderError(response.status)
  return response.json()
}

export function createProviderPix(charge: PixCharge) {
  return providerRequest('', {
    method: 'POST',
    headers: { 'X-Idempotency-Key': charge.id },
    body: JSON.stringify({
      transaction_amount: charge.amount_cents / 100,
      description: 'ShapeOS · ' + pixOffers[charge.plan].name,
      payment_method_id: 'pix',
      payer: { email: charge.payer_email },
      date_of_expiration: new Date(charge.expires_at).toISOString(),
      external_reference: charge.id,
    }),
  })
}

export function getProviderPix(id: string) {
  if (!/^\d+$/.test(id)) throw new Error('Identificador Pix inválido.')
  return providerRequest('/' + id)
}

export async function syncPix(db: NonNullable<ReturnType<typeof billingDatabase>>, charge: PixCharge, payment: ProviderPayment) {
  const providerId = String(payment.id)
  const updateTime = Date.parse(payment.date_last_updated)
  if (payment.external_reference !== charge.id || (charge.provider_id && charge.provider_id !== providerId) ||
      !/^\d+$/.test(providerId) || Math.round(payment.transaction_amount * 100) !== charge.amount_cents ||
      (charge.plan !== 'demo' && process.env.VERCEL_ENV === 'production' && payment.live_mode !== true) ||
      payment.currency_id !== 'BRL' || payment.payment_method_id !== 'pix' || !Number.isFinite(updateTime)) {
    throw new Error('O pagamento não corresponde à cobrança.')
  }

  const reversed = ['refunded', 'charged_back'].includes(payment.status) || (payment.transaction_amount_refunded ?? 0) > 0
  const state = reversed ? 'reversed' : payment.status === 'approved' ? 'approved'
    : ['cancelled', 'rejected'].includes(payment.status) ? 'closed' : 'pending'
  const approvedAt = Date.parse(payment.date_approved ?? '')
  if (state === 'approved' && !Number.isFinite(approvedAt)) throw new Error('Data de aprovação indisponível.')
  const renewalBase = Date.parse(charge.renew_access_from ?? '')
  const accessStart = Number.isFinite(renewalBase) && charge.plan !== 'demo'
    ? Math.max(approvedAt, renewalBase) : approvedAt

  const timestamp = new Date(updateTime).toISOString()
  const expiration = Date.parse(payment.date_of_expiration ?? '')
  let update = db.from('personal_pix_payments').update({
    provider_id: providerId,
    provider_updated_at: timestamp,
    state,
    expires_at: Number.isFinite(expiration) ? new Date(expiration).toISOString() : charge.expires_at,
    access_until: state === 'approved'
      ? new Date(accessStart + (charge.plan === 'demo' ? 1 : 30) * dayMs).toISOString() : null,
    qr_code: state === 'pending' ? payment.point_of_interaction?.transaction_data?.qr_code ?? charge.qr_code : null,
    qr_image: state === 'pending' ? payment.point_of_interaction?.transaction_data?.qr_code_base64 ?? charge.qr_image : null,
  }).eq('id', charge.id).or('provider_id.is.null,provider_id.eq.' + providerId)
    .or('provider_updated_at.is.null,provider_updated_at.lte.' + timestamp).neq('state', 'reversed')
  if (state === 'pending' || state === 'closed') update = update.neq('state', 'approved')
  if (state === 'pending') update = update.neq('state', 'closed')
  const { data, error } = await update.select().maybeSingle()
  if (error) throw error
  if (data) return data as PixCharge
  const latest = await db.from('personal_pix_payments').select().eq('id', charge.id).single()
  if (latest.error) throw latest.error
  return latest.data as PixCharge
}

export function verifyPixNotification(request: Request, id: string) {
  const secret = process.env.MERCADO_PAGO_WEBHOOK_SECRET
  const rid = request.headers.get('x-request-id')
  const pairs = new Map((request.headers.get('x-signature') ?? '').split(',').map(part => {
    const [key, value] = part.trim().split('=')
    return [key, value] as const
  }))
  const ts = pairs.get('ts')
  const signature = pairs.get('v1')
  if (!secret || !rid || !ts || !/^\d+$/.test(ts) || !signature || !/^[a-f\d]{64}$/i.test(signature)) return false
  const expected = createHmac('sha256', secret).update(`id:${id};request-id:${rid};ts:${ts};`).digest()
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'))
}

export function publicPixCharge(charge: PixCharge) {
  const showCode = charge.state === 'pending' && Date.parse(charge.expires_at) > Date.now()
  return {
    id: charge.id, plan: charge.plan, state: charge.state,
    qrCode: showCode ? charge.qr_code : null,
    qrImage: showCode ? charge.qr_image : null,
    expiresAt: charge.expires_at,
  }
}
