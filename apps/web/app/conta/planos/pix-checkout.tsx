'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CircleCheck, Copy, QrCode } from 'lucide-react'
import styles from './page.module.css'

type Offer = { id: string; label: string; price: string }
type Charge = {
  id: string
  plan: string
  state: 'creating' | 'pending' | 'approved' | 'closed' | 'reversed'
  expiresAt: string
  qrCode: string | null
  qrImage: string | null
}

export function PixCheckout({ offers, renewal, presentationClass = '' }: { offers: Offer[]; renewal: boolean; presentationClass?: string }) {
  const router = useRouter()
  const [charge, setCharge] = useState<Charge | null>(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [clock, setClock] = useState(0)
  const manualCopy = useRef<HTMLDetailsElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/pagamentos/pix', { signal: controller.signal })
      .then(async response => {
        if (!response.ok) return
        const result = await response.json()
        if (!controller.signal.aborted) setCharge(result.charge)
      })
      .catch(() => {})
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [])

  const offer = offers.find(item => item.id === charge?.plan)
  const pendingId = offer && charge?.state === 'pending' ? charge.id : null
  const expiresAt = charge?.expiresAt
  useEffect(() => {
    if (!pendingId || !expiresAt) return
    const deadline = Date.parse(expiresAt)
    if (!Number.isFinite(deadline)) return
    const now = Date.now()
    setClock(now)
    if (now >= deadline) return
    const timer = window.setInterval(() => {
      const tick = Date.now()
      setClock(tick)
      if (tick >= deadline) window.clearInterval(timer)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [pendingId, expiresAt])

  useEffect(() => {
    if (!pendingId) return
    let stopped = false
    let next: ReturnType<typeof setTimeout>
    const controller = new AbortController()
    async function check() {
      try {
        const response = await fetch('/api/pagamentos/pix?id=' + pendingId, { signal: controller.signal })
        if (response.ok && !stopped) {
          const result = await response.json() as { charge: Charge }
          if (stopped) return
          setCharge(result.charge)
          if (result.charge.state === 'approved') router.refresh()
          if (result.charge.state !== 'pending') return
        }
      } catch {}
      if (!stopped) next = setTimeout(check, 7000)
    }
    next = setTimeout(check, 4000)
    return () => { stopped = true; controller.abort(); clearTimeout(next) }
  }, [pendingId, router])

  async function start(plan: string) {
    setBusy(true)
    setError('')
    setCopied(false)
    try {
      const response = await fetch('/api/pagamentos/pix', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error)
      setCharge(result.charge)
      if (result.charge.state === 'approved') router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Não foi possível iniciar o Pix.')
    } finally {
      setBusy(false)
    }
  }

  const open = charge?.state === 'creating' || charge?.state === 'pending'
  const otherCharge = open && !offer
  const otherChargeHref = charge?.plan === 'demo' ? '/conta/planos/teste-pix'
    : charge?.plan === 'pro' || charge?.plan === 'performance' ? '/conta/planos/' + charge.plan : '/conta/planos'
  const demo = offers.some(item => item.id === 'demo')
  const expiry = Date.parse(expiresAt ?? '')
  const remaining = clock && Number.isFinite(expiry) ? Math.max(0, Math.ceil((expiry - clock) / 1000)) : null
  const expired = remaining === 0
  const countdown = remaining === null ? null
    : [Math.floor(remaining / 60), remaining % 60].map(part => String(part).padStart(2, '0')).join(':')
  const pixCode = charge?.qrCode
  return (
    <section className={`${styles.checkout} ${presentationClass}`} aria-labelledby="pix-title">
      <h2 id="pix-title"><QrCode size={20} aria-hidden="true" /> {renewal ? 'Renovar com Pix' : 'Pagamento via Pix'}</h2>
      {!open && <p>{demo ? 'Gere a cobrança de um centavo quando estiver pronto para apresentar.' : renewal
        ? 'O pagamento acrescenta 30 dias ao plano atual. A renovação é manual.'
        : 'Seu plano será ativado por 30 dias após a confirmação do Mercado Pago.'}</p>}
      {loading && <p role="status">Consultando cobranças em aberto…</p>}
      {otherCharge && <>
        <p role="status">Você tem um Pix em aberto para outro plano.</p>
        <Link href={otherChargeHref} className="personal-command">Ver cobrança em aberto</Link>
      </>}
      {charge?.state === 'closed' && <p className={styles.statusChip} data-tone="closed" role="status"><span aria-hidden="true" /> {expired ? 'Pix expirado.' : 'Cobrança encerrada.'} Você pode gerar um novo Pix.</p>}
      {charge?.state === 'reversed' && <p className={styles.statusChip} data-tone="closed" role="status"><span aria-hidden="true" /> Pagamento estornado.</p>}
      {!open && charge?.state !== 'approved' && <div className={styles.checkoutButtons}>
        {offers.map(item => <button key={item.id} className={styles.primaryAction} type="button" disabled={busy || loading} onClick={() => void start(item.id)}>{renewal ? 'Gerar Pix da renovação' : 'Gerar Pix'} · {item.price}</button>)}
      </div>}
      {offer && charge?.state === 'creating' && <button className="personal-command" type="button" disabled={busy} onClick={() => void start(charge.plan)}>Retomar geração do Pix</button>}
      {offer && charge?.state === 'pending' && <div className={styles.pending}>
        <p className={styles.statusChip} data-tone={expired ? 'closed' : 'pending'} role="status">
          <span aria-hidden="true" />{expired ? 'Pix expirado' : pixCode || charge.qrImage ? 'Aguardando pagamento' : 'Aguardando o código Pix'}
        </p>
        {expired ? <p>Aguarde o Mercado Pago encerrar esta cobrança para gerar um novo Pix.</p> : <>
          {charge.qrImage && <Image unoptimized className={styles.qr} src={'data:image/png;base64,' + charge.qrImage} width={216} height={216} alt="QR Code Pix da cobrança" />}
          {pixCode && <>
            <button className={styles.primaryAction} type="button" onClick={async () => {
              try {
                await navigator.clipboard.writeText(pixCode)
                setError('')
                setCopied(true)
              } catch {
                if (manualCopy.current) {
                  manualCopy.current.open = true
                  manualCopy.current.querySelector('input')?.focus()
                }
                setError('Selecione e copie o código Pix manualmente.')
              }
            }}><Copy size={17} aria-hidden="true" /> {copied ? 'Código Pix copiado' : 'Copiar código Pix'}</button>
            <details className={styles.pixCode} ref={manualCopy}>
              <summary>Ver código Pix</summary>
              <input aria-label="Pix Copia e Cola" value={pixCode} readOnly onFocus={event => event.currentTarget.select()} />
            </details>
          </>}
          {countdown && <p className={styles.expiration}>Expira em <strong>{countdown}</strong></p>}
          {offer.id !== 'demo' && <p>O acesso é liberado após a confirmação.</p>}
        </>}
      </div>}
      {charge?.state === 'approved' && <p className={styles.statusChip} data-tone="confirmed" role="status"><CircleCheck size={16} aria-hidden="true" /> Pagamento confirmado. Seu plano foi atualizado.</p>}
      {busy && <p role="status">Preparando cobrança…</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
