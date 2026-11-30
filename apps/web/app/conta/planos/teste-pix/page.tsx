import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowUpRight, CircleAlert, CircleCheck, Clock3, FlaskConical, QrCode, ScanLine, Smartphone } from 'lucide-react'
import { DashboardShell } from '@/components/layout/dashboard-shell'
import { PersonalPageHeader, PersonalWorkspace } from '@/components/layout/personal-workspace'
import { currentPixAccess, pixAvailable, pixDemoEnabledFor, pixOffers } from '@/lib/payments/pix'
import { requirePersonalAccount } from '../personal-account'
import { PixCheckout } from '../pix-checkout'
import { PlanNavigation } from '../plan-navigation'
import styles from '../page.module.css'
import demo from './teste-pix.module.css'

export const metadata: Metadata = { title: 'Teste Pix · ShapeOS', robots: { index: false, follow: false } }

export default async function TestePixPage() {
  const { user } = await requirePersonalAccount()
  if (!pixDemoEnabledFor(user.id)) notFound()

  const { access, error } = await currentPixAccess(user.id)
  const canPay = !error && !access && pixAvailable('demo', user.id)
  const confirmed = !error && access?.plan === 'demo'
  const StatusIcon = confirmed ? CircleCheck : error ? CircleAlert : Clock3
  const price = (pixOffers.demo.cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

  return (
    <DashboardShell>
      <PersonalWorkspace page="planos" className={styles.page}>
        <PersonalPageHeader icon="planos" title="Teste Pix" description="Demonstração do pagamento por Pix no ShapeOS." />
        <PlanNavigation current="demo" />

        <div className={demo.layout}>
          <section className={demo.summary} aria-labelledby="demo-summary">
            <div>
              <p className={demo.eyebrow}><FlaskConical size={17} aria-hidden="true" /> Conta Personal Teste</p>
              <h2 id="demo-summary">Cobrança de demonstração</h2>
              <p className={demo.amount}>{price}</p>
              <p className={demo.description}>Pix avulso. O acesso de teste dura 24 horas após a confirmação.</p>
            </div>
            <div className={demo.art} aria-hidden="true"><ScanLine size={62} strokeWidth={1.25} /></div>
          </section>

          <div className={demo.content}>
            {canPay ? (
              <PixCheckout offers={[{ id: 'demo', label: pixOffers.demo.name, price }]} renewal={false} presentationClass={demo.checkout} />
            ) : (
              <section className={demo.status} aria-labelledby="demo-status" data-confirmed={confirmed}>
                <span className={demo.statusIcon}><StatusIcon size={23} strokeWidth={1.75} aria-hidden="true" /></span>
                <h2 id="demo-status">{confirmed ? 'Pagamento confirmado' : 'Teste Pix indisponível'}</h2>
                <p>{confirmed ? 'O acesso de demonstração já está ativo.'
                  : error ? 'Não foi possível consultar o pagamento. Atualize a página para tentar novamente.'
                    : access ? 'Esta conta já tem um plano ativo. Aguarde o fim do período para iniciar o teste.'
                      : 'A geração do Pix está temporariamente indisponível.'}</p>
                {confirmed && access && <Link href={`/conta/planos/comprovante/${access.id}`} className="personal-command">
                  Ver confirmação do pagamento <ArrowUpRight size={16} aria-hidden="true" />
                </Link>}
              </section>
            )}

            <section className={demo.guide} aria-labelledby="demo-guide">
              <h2 id="demo-guide">Como demonstrar</h2>
              <ol>
                <li><QrCode size={19} aria-hidden="true" /><div><strong>Gere o Pix</strong><p>O QR Code aparece nesta tela.</p></div></li>
                <li><Smartphone size={19} aria-hidden="true" /><div><strong>Pague pelo app do banco</strong><p>Escaneie o QR Code ou use o código Pix.</p></div></li>
                <li><CircleCheck size={19} aria-hidden="true" /><div><strong>Aguarde a confirmação</strong><p>O status muda aqui automaticamente.</p></div></li>
              </ol>
            </section>
          </div>
        </div>
      </PersonalWorkspace>
    </DashboardShell>
  )
}
