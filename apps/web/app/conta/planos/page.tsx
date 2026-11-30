import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, CreditCard, Users } from 'lucide-react'
import { DashboardShell } from '@/components/layout/dashboard-shell'
import { PersonalPageHeader, PersonalWorkspace } from '@/components/layout/personal-workspace'
import { PersonalBannerArt } from '@/components/layout/personal-banner-art'
import { ShapeosBanner } from '@/components/layout/shapeos-banner'
import { personalPlans } from '@/lib/personal-plans'
import { canRenewPix, currentPixAccess, demoPersonal, personalStudentLimit, pixAvailable, pixOffers } from '@/lib/payments/pix'
import { requirePersonalAccount } from './personal-account'
import { PixCheckout } from './pix-checkout'
import styles from './page.module.css'

export const metadata: Metadata = { title: 'Planos do Personal · ShapeOS' }

export default async function PersonalPlansPage() {
  const { db, user } = await requirePersonalAccount()

  const [{ count: activeStudents, error: countError }, { access, error: accessError }, studentLimit] = await Promise.all([
    db.from('personal_alunos').select('id', { count: 'exact', head: true })
      .eq('personal_id', user.id).eq('status', 'ATIVO'),
    currentPixAccess(user.id),
    personalStudentLimit(user.id),
  ])
  const expires = access?.access_until ? new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
  }).format(new Date(access.access_until)) : null
  const canDemo = !access && !accessError && user.id === demoPersonal && pixAvailable('demo', user.id)

  return (
    <DashboardShell>
      <PersonalWorkspace page="planos" className={styles.page}>
        <PersonalPageHeader
          icon="planos"
          title="Planos"
          description="Consulte seu acesso atual e compare os planos do ShapeOS."
          actions={<Link href="/conta" className="personal-command"><ArrowLeft size={16} aria-hidden="true" /> Minha conta</Link>}
        />
        <ShapeosBanner
          titleId="personal-plans-banner"
          eyebrow="Planos do Personal"
          title={<>Seu método. <span>Seu plano.</span></>}
          description="A assinatura é do personal. Seus alunos acessam a plataforma gratuitamente por convite."
          art={<PersonalBannerArt variant="account" />}
        />

        <section className={styles.overview} aria-labelledby="current-plan">
          <div>
            <p className={styles.eyebrow}><CreditCard size={16} aria-hidden="true" /> Plano atual</p>
            <h2 id="current-plan">{accessError ? 'Plano indisponível' : access ? pixOffers[access.plan].name : 'Acesso gratuito'}</h2>
            <p>{accessError ? 'Não foi possível consultar seu plano agora.' : expires ? 'Acesso válido até ' + expires + '.' : 'Sua conta está no plano gratuito.'}</p>
            {access && access.plan !== 'demo' && <p>Renovação manual por Pix nos últimos 7 dias do período.</p>}
            {access && <Link href={`/conta/planos/comprovante/${access.id}`} className="personal-text-link">Ver confirmação do pagamento <ArrowUpRight size={15} aria-hidden="true" /></Link>}
          </div>
          <div>
            <p className={styles.eyebrow}><Users size={16} aria-hidden="true" /> Alunos vinculados ativos</p>
            {countError || activeStudents === null
              ? <p>Não foi possível consultar o total agora.</p>
              : <p className={styles.total}>{activeStudents.toLocaleString('pt-BR')}</p>}
            {studentLimit !== null && <p>Limite para novos vínculos: {studentLimit} {studentLimit === 1 ? 'aluno ativo' : 'alunos ativos'}.</p>}
            <Link href="/alunos" className="personal-text-link">Ver meus alunos <ArrowUpRight size={15} aria-hidden="true" /></Link>
          </div>
        </section>

        <section className={styles.offers} aria-labelledby="plan-comparison">
          <header>
            <h2 id="plan-comparison">Compare os planos</h2>
            <p>Compare os valores e os benefícios.{studentLimit === null && ' Os limites de alunos estão previstos para o lançamento.'}</p>
          </header>
          <div className={styles.grid}>
            {personalPlans.map(plan => {
              const isFree = plan.id === 'gratuito'
              const isCurrent = !accessError && (isFree ? !access : access?.plan === plan.id)
              const canPay = (plan.id === 'pro' || plan.id === 'performance') && !accessError && pixAvailable(plan.id, user.id)
                && (!access || (isCurrent && canRenewPix(access.plan, access.access_until)))
              const action = canPay ? (isCurrent ? `Renovar ${plan.name}` : `Contratar ${plan.name}`) : `Ver ${plan.name}`
              return <article key={plan.id} className={styles.card} data-recommended={plan.recommended ?? false}>
                <header>
                  <h3>{plan.name}</h3>
                  {isCurrent ? <span className={styles.badge}>Plano atual</span> : plan.recommended && <span className={styles.badge}>Recomendado</span>}
                </header>
                <p className={styles.price}><strong>R$ {plan.price}</strong>{!isFree && <span>/ 30 dias</span>}</p>
                <p className={styles.capacity}>{plan.capacity}</p>
                <ul className={styles.checklist}>
                  {plan.features.map(feature => <li key={feature}><Check size={16} aria-hidden="true" />{feature}</li>)}
                </ul>
                <Link href={`/conta/planos/${plan.id}`} className={styles.planAction}>
                  {action}<ArrowRight size={16} aria-hidden="true" />
                </Link>
              </article>
            })}
          </div>
        </section>
        {canDemo && <div id="teste-pix">
          <PixCheckout offers={[{ id: 'demo', label: pixOffers.demo.name, price: 'R$ 0,01' }]} renewal={false} />
        </div>}
      </PersonalWorkspace>
    </DashboardShell>
  )
}
