'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Copy, QrCode } from 'lucide-react'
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

export function PixCheckout({ offers, renewal }: { offers: Offer[]; renewal: boolean }) {
  const router = useRouter()
  const [charge, setCharge] = useState<Charge | null>(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)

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

  const pendingId = charge?.state === 'pending' ? charge.id : null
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
  const offer = offers.find(item => item.id === charge?.plan)
  return (
    <section className={styles.checkout} aria-labelledby="pix-title">
      <h2 id="pix-title"><QrCode size={20} aria-hidden="true" /> {renewal ? 'Renovar com Pix' : 'Pagar com Pix'}</h2>
      {offers.some(item => item.id !== 'demo') && <p>{renewal
        ? 'O pagamento acrescenta 30 dias ao plano atual. A renovação é manual.'
        : 'Pro e Performance dão 30 dias de acesso após a confirmação. A renovação é manual.'}</p>}
      {!open && charge?.state !== 'approved' && <div className={styles.checkoutButtons}>
        {offers.map(item => <button key={item.id} className="personal-command" type="button" disabled={busy || loading} onClick={() => void start(item.id)}>{renewal ? 'Renovar ' : ''}{item.label} · {item.price}</button>)}
      </div>}
      {charge?.state === 'creating' && <button className="personal-command" type="button" disabled={busy} onClick={() => void start(charge.plan)}>Retomar geração do Pix</button>}
      {charge?.state === 'pending' && <>
        <p role="status">{charge.qrCode ? 'Aguardando confirmação do Mercado Pago.' : 'Aguardando o Mercado Pago liberar ou encerrar a cobrança.'}</p>
        {offer && <p><strong>{offer.label} · {offer.price}</strong></p>}
        {charge.qrImage && <img className={styles.qr} src={'data:image/png;base64,' + charge.qrImage} width={220} height={220} alt="QR Code Pix da cobrança" />}
        {charge.qrCode && <div className={styles.pixCode}>
          <label htmlFor="pix-code">Pix Copia e Cola</label>
          <input id="pix-code" value={charge.qrCode} readOnly onFocus={event => event.currentTarget.select()} />
          <button className="personal-command" type="button" onClick={async () => {
            try { await navigator.clipboard.writeText(charge.qrCode!); setCopied(true) }
            catch { setError('Selecione e copie o código Pix manualmente.') }
          }}><Copy size={16} aria-hidden="true" /> {copied ? 'Copiado' : 'Copiar código'}</button>
        </div>}
      </>}
      {charge?.state === 'approved' && <p role="status">Pagamento confirmado. Seu plano foi atualizado.</p>}
      {charge?.state === 'closed' && <p role="status">Cobrança encerrada. Você pode gerar um novo Pix.</p>}
      {charge?.state === 'reversed' && <p role="status">Pagamento estornado.</p>}
      {busy && <p role="status">Preparando cobrança…</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
