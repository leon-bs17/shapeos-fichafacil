import { createClient } from '@/lib/supabase/server'
import {
  billingDatabase, createProviderPix, getProviderPix, pixAvailable, pixOffers, PixProviderError,
  publicPixCharge, syncPix, type PixCharge, type PixPlan,
} from '@/lib/payments/pix'

function error(message: string, status: number) {
  return Response.json({ error: message }, { status })
}

async function getPersonal() {
  const auth = await createClient()
  const { data: { user } } = await auth.auth.getUser()
  if (!user?.email) return null
  const { data: profile } = await auth.from('usuarios').select('tipo,status_conta').eq('id', user.id).single()
  return profile?.tipo === 'PERSONAL' && profile.status_conta === 'ATIVO' ? { id: user.id, email: user.email } : null
}

export async function POST(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return error('Origem inválida.', 403)
  const personal = await getPersonal()
  if (!personal) return error('Entre com uma conta de personal ativa.', 403)
  const body = await request.json().catch(() => null)
  const candidate = body?.plan
  if (typeof candidate !== 'string' || !Object.hasOwn(pixOffers, candidate)) return error('Plano inválido.', 400)
  const plan = candidate as PixPlan
  const db = billingDatabase()
  if (!db || !pixAvailable(plan, personal.id)) return error('Plano indisponível para esta conta.', 403)

  try {
    const { data, error: dbError } = await db.rpc('reserve_personal_pix', {
      p_personal: personal.id, p_plan: plan, p_cents: pixOffers[plan].cents, p_email: personal.email,
    })
    if (dbError) throw dbError
    if (!data?.id) return error('O plano atual pode ser renovado nos últimos 7 dias de acesso.', 409)
    let charge = data as PixCharge
    if (charge.plan !== plan) return error('Já existe uma cobrança Pix em aberto para outro plano.', 409)
    if (charge.provider_id) {
      charge = await syncPix(db, charge, await getProviderPix(charge.provider_id))
    } else {
      try {
        charge = await syncPix(db, charge, await createProviderPix(charge))
      } catch (cause) {
        if (cause instanceof PixProviderError && [400, 422].includes(cause.status)) {
          const { error: writeError } = await db.from('personal_pix_payments').update({ state: 'closed' })
            .eq('id', charge.id).eq('state', 'creating').is('provider_id', null)
          if (writeError) throw writeError
          const hint = charge.plan === 'demo' ? ' Verifique se a sua conta Mercado Pago aceita Pix de R$ 0,01.' : ''
          return error('O Mercado Pago recusou a criação da cobrança.' + hint, 422)
        }
        throw cause
      }
    }
    return Response.json({ charge: publicPixCharge(charge) })
  } catch {
    return error('Não foi possível gerar o Pix. Tente novamente em instantes.', 502)
  }
}

export async function GET(request: Request) {
  const personal = await getPersonal()
  if (!personal) return error('Entre com uma conta de personal ativa.', 403)
  const db = billingDatabase()
  if (!db) return error('Pix indisponível.', 503)
  const id = new URL(request.url).searchParams.get('id')
  if (id && !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) return error('Cobrança inválida.', 400)

  try {
    let query = db.from('personal_pix_payments').select().eq('personal_id', personal.id)
    query = id ? query.eq('id', id) : query.in('state', ['creating', 'pending'])
    const { data, error: dbError } = await query.maybeSingle()
    if (dbError) throw dbError
    if (!data) return id ? error('Cobrança não encontrada.', 404) : Response.json({ charge: null })
    let charge = data as PixCharge
    if (charge.provider_id && charge.state === 'pending') {
      charge = await syncPix(db, charge, await getProviderPix(charge.provider_id))
    }
    return Response.json({ charge: publicPixCharge(charge) })
  } catch {
    return error('Não foi possível verificar a cobrança agora.', 502)
  }
}
