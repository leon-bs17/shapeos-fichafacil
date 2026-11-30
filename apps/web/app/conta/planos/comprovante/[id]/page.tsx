import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { personalPixConfirmation, pixOffers } from '@/lib/payments/pix'
import { PrintConfirmation } from './print-confirmation'
import styles from './receipt.module.css'

export const metadata: Metadata = {
  title: 'Confirmação de pagamento Pix · ShapeOS',
  robots: { index: false, follow: false },
}

export default async function PixConfirmationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) notFound()

  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) redirect('/login')
  const { data: profile } = await db.from('usuarios').select('tipo,status_conta').eq('id', user.id).single()
  if (profile?.tipo !== 'PERSONAL' || profile.status_conta !== 'ATIVO') notFound()

  const payment = await personalPixConfirmation(user.id, id)
  if (!payment) notFound()

  const amount = (payment.amount_cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
  const validUntil = payment.access_until ? new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
  }).format(new Date(payment.access_until)) : null

  return (
    <main className={styles.page}>
      <article className={styles.receipt}>
        <p className={styles.brand}>ShapeOS · Ficha Fácil</p>
        <h1>Confirmação de pagamento Pix</h1>
        <p>Pagamento aprovado pelo Mercado Pago. O comprovante bancário está disponível no aplicativo do seu banco.</p>
        <dl>
          <div><dt>Plano</dt><dd>{pixOffers[payment.plan].name}</dd></div>
          <div><dt>Valor pago</dt><dd>{amount}</dd></div>
          {validUntil && <div><dt>Fim do período de acesso</dt><dd>{validUntil} (horário de Brasília)</dd></div>}
          <div><dt>ID do pagamento no Mercado Pago</dt><dd>{payment.provider_id}</dd></div>
          <div><dt>Referência ShapeOS</dt><dd>{payment.id}</dd></div>
        </dl>
        <div className={styles.actions}>
          <Link href="/conta/planos">Voltar aos planos</Link>
          <PrintConfirmation />
        </div>
      </article>
    </main>
  )
}
