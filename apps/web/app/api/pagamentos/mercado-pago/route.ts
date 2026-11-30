import { billingDatabase, getProviderPix, syncPix, verifyPixNotification, type PixCharge } from '@/lib/payments/pix'

export async function POST(request: Request) {
  const url = new URL(request.url)
  const id = url.searchParams.get('data.id')
  if (!id || !/^\d{1,25}$/.test(id) || !verifyPixNotification(request, id)) return new Response(null, { status: 401 })

  const body = await request.json().catch(() => null)
  if (body?.type && body.type !== 'payment') return new Response(null, { status: 200 })

  const db = billingDatabase()
  if (!db) return new Response(null, { status: 503 })
  try {
    const payment = await getProviderPix(id)
    if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(payment.external_reference ?? '')) {
      return new Response(null, { status: 200 })
    }
    const { data, error } = await db.from('personal_pix_payments').select()
      .eq('id', payment.external_reference).maybeSingle()
    if (error) throw error
    if (data) await syncPix(db, data as PixCharge, payment)
    return new Response(null, { status: 200 })
  } catch {
    return new Response(null, { status: 503 })
  }
}
