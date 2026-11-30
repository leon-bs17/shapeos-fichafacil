import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, ArrowUpRight, Check, CreditCard, Users } from 'lucide-react'
import { DashboardShell } from '@/components/layout/dashboard-shell'
import { PersonalPageHeader, PersonalWorkspace } from '@/components/layout/personal-workspace'
import { PersonalBannerArt } from '@/components/layout/personal-banner-art'
import { ShapeosBanner } from '@/components/layout/shapeos-banner'
import { personalPlans } from '@/lib/personal-plans'
import { canRenewPix, currentPixAccess, demoPersonal, personalStudentLimit, pixAvailable, pixOffers } from '@/lib/payments/pix'
import { createClient } from '@/lib/supabase/server'
import { PixCheckout } from './pix-checkout'
import styles from './page.module.css'

export const metadata: Metadata = { title: 'Planos do Personal · ShapeOS' }

export default async function PersonalPlansPage() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile, error: profileError } = await db.from('usuarios')
    .select('tipo,status_conta').eq('id', user.id).single()
  if (profileError || !profile || profile.status_conta !== 'ATIVO') redirect('/login')
  if (profile.tipo === 'ALUNO') redirect('/painel')
  if (profile.tipo === 'ADMIN') redirect('/admin')
  if (profile.tipo !== 'PERSONAL') redirect('/login')

  const [{ count: activeStudents, error: countError }, { access, error: accessError }, studentLimit] = await Promise.all([
    db.from('personal_alunos').select('id', { count: 'exact', head: true })
      .eq('personal_id', user.id).eq('status', 'ATIVO'),
    currentPixAccess(user.id),
    personalStudentLimit(user.id),
  ])
  const offers = (['pro', 'performance', 'demo'] as const)
    .filter(plan => pixAvailable(plan, user.id))
    .map(plan => ({
      id: plan,
      label: pixOffers[plan].name,
      price: (pixOffers[plan].cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
    }))
  const expires = access?.access_until ? new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
  }).format(new Date(access.access_until)) : null
  const renewal = Boolean(access && canRenewPix(access.plan, access.access_until))
  const checkoutOffers = access ? offers.filter(offer => renewal && offer.id === access.plan) : offers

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
            {personalPlans.map(plan => (
              <article key={plan.id} className={styles.card} data-recommended={plan.recommended ?? false}>
                <header>
                  <h3>{plan.name}</h3>
                  {plan.recommended && <span className={styles.badge}>Recomendado</span>}
                </header>
                <p className={styles.price}><strong>R$ {plan.price}</strong>{plan.price !== '0' && <span>/ mês</span>}</p>
                <p className={styles.capacity}>{plan.capacity}</p>
                <ul>
                  {plan.features.map(feature => <li key={feature}><Check size={16} aria-hidden="true" />{feature}</li>)}
                </ul>
                <p className={styles.availability}>{plan.id === 'gratuito' ? (studentLimit === null ? 'Teste de 10 dias em breve' : 'Teste de 10 dias para novos personals') :
                  access?.plan === plan.id ? 'Plano atual' : offers.some(offer => offer.id === plan.id) ? '30 dias de acesso via Pix' : 'Contratação em breve'}</p>
              </article>
            ))}
          </div>
        </section>
        {user.id === demoPersonal && offers.some(offer => offer.id === 'demo') && (
          <p className={styles.demoNote}>Teste Pix de R$ 0,01 disponível para esta conta de demonstração. Após a confirmação, o plano de teste fica ativo por 24 horas.</p>
        )}
        {!accessError && checkoutOffers.length > 0 && <PixCheckout offers={checkoutOffers} renewal={renewal} />}
      </PersonalWorkspace>
    </DashboardShell>
  )
}
