import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Check, CircleCheck, Clock3, Info, QrCode } from 'lucide-react'
import { DashboardShell } from '@/components/layout/dashboard-shell'
import { PersonalPageHeader, PersonalWorkspace } from '@/components/layout/personal-workspace'
import { personalPlans } from '@/lib/personal-plans'
import { canRenewPix, currentPixAccess, pixAvailable, pixOffers } from '@/lib/payments/pix'
import { requirePersonalAccount } from '../personal-account'
import { PixCheckout } from '../pix-checkout'
import styles from '../page.module.css'

export const metadata: Metadata = { title: 'Contratação de plano · ShapeOS' }

export default async function PlanCheckoutPage({ params }: { params: Promise<{ plano: string }> }) {
  const { plano } = await params
  if (plano !== 'gratuito' && plano !== 'pro' && plano !== 'performance') notFound()

  const plan = personalPlans.find(item => item.id === plano)
  if (!plan) notFound()

  const { user } = await requirePersonalAccount()
  const { access, error } = await currentPixAccess(user.id)
  const paid = plano !== 'gratuito'
  const available = paid && pixAvailable(plano, user.id)
  const current = paid && access?.plan === plano
  const renewal = current && canRenewPix(plano, access.access_until)
  const canPay = !error && available && (!access || renewal)
  const price = paid ? (pixOffers[plano].cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) : 'R$ 0'
  const expires = access?.access_until ? new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
  }).format(new Date(access.access_until)) : null

  const status = error
    ? { Icon: Info, title: 'Consulta indisponível', description: 'Não foi possível consultar seu plano agora. Atualize a página para tentar novamente.' }
    : !paid
      ? { Icon: CircleCheck, title: access ? 'Disponível sem cobrança' : 'Você já está no Gratuito', description: access
        ? 'Se você decidir seguir sem renovar após o vencimento do seu acesso atual, a conta volta ao Gratuito.'
        : 'O plano Gratuito está disponível na sua conta sem necessidade de pagamento.' }
      : current
      ? { Icon: CircleCheck, title: 'Seu plano está ativo', description: `Acesso válido até ${expires}. A renovação fica disponível nos últimos 7 dias do período, quando o Pix estiver habilitado.` }
      : access
        ? { Icon: Info, title: 'Você já tem um plano ativo', description: `Seu plano atual vale até ${expires}. Você poderá escolher outro ao fim desse período.` }
        : { Icon: Clock3, title: 'Pagamento ainda indisponível', description: 'O pagamento por Pix ainda não foi liberado para este plano. Nenhuma cobrança foi gerada.' }

  return (
    <DashboardShell>
      <PersonalWorkspace page="planos" className={styles.page}>
        <PersonalPageHeader
          icon="planos"
          title={renewal ? `Renovar ${plan.name}` : `Plano ${plan.name}`}
          description="Confira o resumo e as condições de pagamento."
          actions={<Link href="/conta/planos" className="personal-command"><ArrowLeft size={16} aria-hidden="true" /> Voltar aos planos</Link>}
        />
        <div className={styles.paymentLayout}>
          <section className={styles.paymentSummary} aria-labelledby="payment-summary">
            <header className={styles.summaryHeading}>
              <h2 id="payment-summary">Resumo do plano</h2>
              <p>{plan.name}</p>
            </header>
            <dl className={styles.summaryDetails}>
              <div><dt>{paid ? 'Valor por período' : 'Valor'}</dt><dd>{price}</dd></div>
              {paid && <><div><dt>Duração</dt><dd>30 dias</dd></div>
                <div><dt>Renovação</dt><dd>Manual por Pix</dd></div></>}
            </dl>
            <p className={styles.capacity}>{plan.capacity}</p>
            <ul className={styles.checklist}>
              {plan.features.map(feature => <li key={feature}><Check size={15} aria-hidden="true" />{feature}</li>)}
            </ul>
          </section>
          <div className={styles.paymentMain}>
            {paid && canPay ? <PixCheckout offers={[{ id: plano, label: plan.name, price }]} renewal={renewal} /> : (
              <section className={styles.checkout} aria-labelledby="payment-status">
                <h2>{paid ? <><QrCode size={21} aria-hidden="true" /> Pagamento via Pix</> : 'Acesso ao Gratuito'}</h2>
                <div className={styles.paymentStatus} data-active={(current || !paid) && !error}>
                  <status.Icon size={19} aria-hidden="true" />
                  <div><h3 id="payment-status">{status.title}</h3><p>{status.description}</p></div>
                </div>
                {current && <Link href={`/conta/planos/comprovante/${access.id}`} className="personal-command">Ver confirmação do pagamento</Link>}
              </section>
            )}
          </div>
        </div>
      </PersonalWorkspace>
    </DashboardShell>
  )
}
