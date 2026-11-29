const assert = require('node:assert/strict')
const { createHmac } = require('node:crypto')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')

function load(path, dependencies, globals = {}) {
  const module = { exports: {} }
  const source = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  vm.runInNewContext(source, {
    exports: module.exports, require: name => dependencies[name] ?? (name === 'server-only' ? {} : require(name)),
    Request, Response, URL, Buffer, AbortSignal, ...globals,
  })
  return module.exports
}

async function run() {
  let outgoing
  const pix = load('apps/web/lib/payments/pix.ts', {}, {
    process: { env: {
      MERCADO_PAGO_ACCESS_TOKEN: 'local-token',
      SUPABASE_SERVICE_ROLE_KEY: 'local-key',
      MERCADO_PAGO_WEBHOOK_SECRET: 'local-secret',
      SHAPEOS_PIX_DEMO_ENABLED: 'true',
    } },
    fetch: async (url, init) => {
      outgoing = { url, init }
      return Response.json({ id: 321 })
    },
  })
  assert.equal(pix.pixAvailable('demo', pix.demoPersonal), true)
  assert.equal(pix.pixAvailable('demo', 'any-other-account'), false)
  assert.equal(pix.pixAvailable('pro', pix.demoPersonal), false)

  const now = Date.now()
  const charge = {
    id: '8e1278b8-6052-4d30-9d34-960a3316cba3', plan: 'demo', amount_cents: 1,
    payer_email: 'test@example.invalid', expires_at: new Date(now + 60_000).toISOString(),
    provider_id: null, state: 'creating',
  }
  await pix.createProviderPix(charge)
  assert.match(outgoing.url, /\/v1\/payments$/)
  assert.equal(outgoing.init.headers['X-Idempotency-Key'], charge.id)
  assert.equal(JSON.parse(outgoing.init.body).transaction_amount, 0.01)
  assert.equal(JSON.parse(outgoing.init.body).external_reference, charge.id)

  const fakeDb = { from: () => ({
    update(fields) {
      const q = { eq: () => q, or: () => q, neq: () => q, select: () => q,
        maybeSingle: async () => ({ data: { ...charge, ...fields }, error: null }) }
      return q
    },
  }) }
  const payment = {
    id: 321, external_reference: charge.id, transaction_amount: 0.01,
    payment_method_id: 'pix', currency_id: 'BRL', status: 'approved',
    date_approved: new Date(now).toISOString(), date_last_updated: new Date(now).toISOString(),
  }
  const confirmed = await pix.syncPix(fakeDb, charge, payment)
  assert.equal(confirmed.state, 'approved')
  assert.equal(Date.parse(confirmed.access_until), now + 86400_000)
  await assert.rejects(pix.syncPix(fakeDb, charge, { ...payment, transaction_amount: 19.9 }), /não corresponde/)
  const reversed = await pix.syncPix(fakeDb, confirmed, { ...payment, status: 'refunded' })
  assert.equal(reversed.state, 'reversed')
  assert.equal(reversed.access_until, null)

  const ts = '1795970000'
  const signature = createHmac('sha256', 'local-secret').update('id:321;request-id:request-1;ts:' + ts + ';').digest('hex')
  const request = new Request('https://shapeos.example/api/pagamentos/mercado-pago?data.id=321', {
    headers: { 'x-request-id': 'request-1', 'x-signature': 'ts=' + ts + ',v1=' + signature },
  })
  assert.equal(pix.verifyPixNotification(request, '321'), true)
  assert.equal(pix.verifyPixNotification(request, '322'), false)

  let reserveCalled = false
  let id = 'other-account'
  const { POST } = load('apps/web/app/api/pagamentos/pix/route.ts', {
    '@/lib/supabase/server': { createClient: async () => ({
      auth: { getUser: async () => ({ data: { user: { id, email: 'test@example.invalid' } } }) },
      from: () => ({ select: () => ({ eq: () => ({ single: async () => ({
        data: { tipo: 'PERSONAL', status_conta: 'ATIVO' },
      }) }) }) }),
    }) },
    '@/lib/payments/pix': { ...pix, billingDatabase: () => ({
      rpc: async () => { reserveCalled = true; return { data: null, error: null } },
    }) },
  })
  const post = () => new Request('https://shapeos.example/api/pagamentos/pix', {
    method: 'POST', headers: { Origin: 'https://shapeos.example' }, body: JSON.stringify({ plan: 'demo' }),
  })
  assert.equal((await POST(post())).status, 403)
  assert.equal(reserveCalled, false)
  id = pix.demoPersonal
  assert.equal((await POST(post())).status, 409)
  assert.equal(reserveCalled, true)
  console.log('PASS: demo Pix restrito, valor fixo, idempotência, aprovação, estorno e assinatura do webhook.')
}

run().catch(error => { console.error(error); process.exitCode = 1 })
