import Link from 'next/link'
import { FlaskConical, Layers3 } from 'lucide-react'
import styles from './page.module.css'

export function PlanNavigation({ current }: { current: 'plans' | 'demo' }) {
  return (
    <nav className={styles.plansNav} aria-label="Opções de planos">
      <Link href="/conta/planos" aria-current={current === 'plans' ? 'page' : undefined}>
        <Layers3 size={17} aria-hidden="true" /> Comparar planos
      </Link>
      <Link href="/conta/planos/teste-pix" aria-current={current === 'demo' ? 'page' : undefined}>
        <FlaskConical size={17} aria-hidden="true" /> Teste Pix
      </Link>
    </nav>
  )
}
