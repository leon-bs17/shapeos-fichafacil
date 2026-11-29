import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, ArrowUpRight, Check, CreditCard, Users } from 'lucide-react'
import { DashboardShell } from '@/components/layout/dashboard-shell'
import { PersonalPageHeader, PersonalWorkspace } from '@/components/layout/personal-workspace'
import { PersonalBannerArt } from '@/components/layout/personal-banner-art'
import { ShapeosBanner } from '@/components/layout/shapeos-banner'
import { personalPlans } from '@/lib/personal-plans'
import { createClient } from '@/lib/supabase/server'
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

  const { count: activeStudents, error: countError } = await db.from('personal_alunos')
    .select('id', { count: 'exact', head: true })
    .eq('personal_id', user.id)
    .eq('status', 'ATIVO')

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
            <h2 id="current-plan">Acesso gratuito</h2>
            <p>Você tem acesso à plataforma enquanto as assinaturas estão em preparação.</p>
          </div>
          <div>
            <p className={styles.eyebrow}><Users size={16} aria-hidden="true" /> Alunos vinculados ativos</p>
            {countError || activeStudents === null
              ? <p>Não foi possível consultar o total agora.</p>
              : <p className={styles.total}>{activeStudents.toLocaleString('pt-BR')}</p>}
            <Link href="/alunos" className="personal-text-link">Ver meus alunos <ArrowUpRight size={15} aria-hidden="true" /></Link>
          </div>
        </section>

        <section className={styles.offers} aria-labelledby="plan-comparison">
          <header>
            <h2 id="plan-comparison">Compare os planos</h2>
            <p>Os valores, o teste de 10 dias e os limites abaixo serão aplicados no lançamento das assinaturas.</p>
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
                <p className={styles.availability}>{plan.id === 'gratuito' ? 'Teste de 10 dias em breve' : 'Contratação em breve'}</p>
              </article>
            ))}
          </div>
        </section>
      </PersonalWorkspace>
    </DashboardShell>
  )
}
