import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import {
  ArrowLeft, ArrowUpRight, CalendarDays, ChartNoAxesCombined, CircleCheck, Clock3, FileText,
  Gauge, Info, Layers3, LayoutTemplate, Leaf, ListChecks, MessageSquareText, ScanLine,
  Sparkles, UsersRound, Wallet, Zap,
} from 'lucide-react'
import { DashboardShell } from '@/components/layout/dashboard-shell'
import { PersonalPageHeader, PersonalWorkspace } from '@/components/layout/personal-workspace'
import { personalPlans } from '@/lib/personal-plans'
import { canRenewPix, currentPixAccess, pixAvailable, pixOffers } from '@/lib/payments/pix'
import { requirePersonalAccount } from '../personal-account'
import { PixCheckout } from '../pix-checkout'
import styles from '../page.module.css'
import detail from './plan-detail.module.css'

export const metadata: Metadata = { title: 'Contratação de plano · ShapeOS' }

const presentation = {
  gratuito: { Icon: Leaf, features: [UsersRound, CalendarDays, ListChecks, MessageSquareText] },
  pro: { Icon: Layers3, features: [Layers3, LayoutTemplate, ChartNoAxesCombined, CalendarDays] },
  performance: { Icon: Gauge, features: [Layers3, ChartNoAxesCombined, Sparkles, FileText] },
}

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
  const selected = presentation[plano]
  const isCurrent = !error && (current || (!paid && !access))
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
          description={paid ? 'Benefícios, limites e pagamento do plano.' : 'Benefícios e limites do acesso gratuito.'}
          actions={<Link href="/conta/planos" className="personal-command"><ArrowLeft size={16} aria-hidden="true" /> Voltar aos planos</Link>}
        />
        <div className={detail.layout} data-plan={plano}>
          <section className={detail.hero} aria-labelledby="payment-summary">
            <div className={detail.heroTop}>
              <div className={detail.identity}>
                <span className={detail.planIcon}><selected.Icon size={28} strokeWidth={1.6} aria-hidden="true" /></span>
                <div>
                  <h2 id="payment-summary">{plan.name}</h2>
                  {isCurrent && <p className={detail.current}><CircleCheck size={15} aria-hidden="true" /> Plano atual</p>}
                </div>
              </div>
              <div>
                <p className={detail.price}>{price}</p>
                <p className={detail.priceCaption}>{paid ? 'por 30 dias de acesso' : 'acesso gratuito'}</p>
              </div>
            </div>
            <div className={detail.planTerms}>
              <span><UsersRound size={18} aria-hidden="true" /> {plan.capacity}</span>
              {paid && <span><Zap size={17} aria-hidden="true" /> Renovação manual por Pix</span>}
            </div>
          </section>

          <div className={detail.body}>
            <section className={detail.panel} aria-labelledby="plan-benefits">
              <h2 id="plan-benefits" className={detail.heading}>Benefícios do plano</h2>
              <ul className={detail.features}>
                {plan.features.map((feature, index) => {
                  const Icon = selected.features[index] ?? CircleCheck
                  return <li key={feature}><span><Icon size={18} strokeWidth={1.75} aria-hidden="true" /></span>{feature}</li>
                })}
              </ul>
            </section>

            {paid && canPay ? <div className={detail.payment}>
              <PixCheckout offers={[{ id: plano, label: plan.name, price }]} renewal={renewal} />
            </div> : (
              <section className={detail.panel} aria-labelledby="plan-payment">
                <h2 id="plan-payment" className={detail.heading}>
                  {paid ? <ScanLine size={20} aria-hidden="true" /> : <Wallet size={20} aria-hidden="true" />}
                  {paid ? 'Pagamento via Pix' : 'Acesso ao Gratuito'}
                </h2>
                <div className={detail.status} data-active={isCurrent}>
                  <status.Icon size={17} strokeWidth={1.8} aria-hidden="true" />
                  <h3>{status.title}</h3>
                </div>
                <p className={detail.statusDescription}>{status.description}</p>
                {current && <Link href={`/conta/planos/comprovante/${access.id}`} className={`personal-command ${detail.action}`}>
                  Ver confirmação do pagamento <ArrowUpRight size={15} aria-hidden="true" />
                </Link>}
                {!paid && isCurrent && <Link href="/alunos" className={`personal-command ${detail.action}`}>
                  Ver meus alunos <ArrowUpRight size={15} aria-hidden="true" />
                </Link>}
              </section>
            )}
          </div>
        </div>
      </PersonalWorkspace>
    </DashboardShell>
  )
}
