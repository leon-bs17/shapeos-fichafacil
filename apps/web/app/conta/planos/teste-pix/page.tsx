import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowUpRight, CircleCheck, FlaskConical } from 'lucide-react'
import { DashboardShell } from '@/components/layout/dashboard-shell'
import { PersonalPageHeader, PersonalWorkspace } from '@/components/layout/personal-workspace'
import { currentPixAccess, pixAvailable, pixDemoEnabledFor, pixOffers } from '@/lib/payments/pix'
import { requirePersonalAccount } from '../personal-account'
import { PixCheckout } from '../pix-checkout'
import { PlanNavigation } from '../plan-navigation'
import styles from '../page.module.css'

export const metadata: Metadata = { title: 'Teste Pix · ShapeOS', robots: { index: false, follow: false } }

export default async function TestePixPage() {
  const { user } = await requirePersonalAccount()
  if (!pixDemoEnabledFor(user.id)) notFound()

  const { access, error } = await currentPixAccess(user.id)
  const canPay = !error && !access && pixAvailable('demo', user.id)
  const price = (pixOffers.demo.cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  return (
    <DashboardShell>
      <PersonalWorkspace page="planos" className={styles.page}>
        <PersonalPageHeader icon={FlaskConical} title="Teste Pix" description="Demonstração de pagamento da conta Personal Teste." />
        <PlanNavigation current="demo" />

        <div className={styles.demoLayout}>
          <section className={styles.demoSummary} aria-labelledby="demo-summary">
            <h2 id="demo-summary">Cobrança de demonstração</h2>
            <p className={styles.demoPrice}>{price}</p>
            <p>Pix avulso. Após a confirmação, o acesso de teste dura 24 horas.</p>
          </section>
          {canPay ? (
            <PixCheckout offers={[{ id: 'demo', label: pixOffers.demo.name, price }]} renewal={false} />
          ) : (
            <section className={styles.checkout} aria-labelledby="demo-status">
              <h2 id="demo-status"><CircleCheck size={19} aria-hidden="true" /> Status do teste</h2>
              <p>{error ? 'Não foi possível consultar o pagamento. Atualize a página para tentar novamente.'
                : access?.plan === 'demo' ? 'O pagamento foi confirmado e o acesso de teste está ativo.'
                  : access ? 'Esta conta tem um plano ativo. O teste ficará disponível após o fim desse período.'
                    : 'A geração do Pix está indisponível. Confira a configuração do ambiente de produção.'}</p>
              {access?.plan === 'demo' && <Link href={`/conta/planos/comprovante/${access.id}`} className="personal-command">
                Ver confirmação do pagamento <ArrowUpRight size={16} aria-hidden="true" />
              </Link>}
            </section>
          )}
        </div>
      </PersonalWorkspace>
    </DashboardShell>
  )
}
