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
  const day = 86400_000
  assert.equal(pix.canRenewPix('pro', new Date(now + 7 * day).toISOString(), now), true)
  assert.equal(pix.canRenewPix('performance', new Date(now + 7 * day + 1).toISOString(), now), false)
  assert.equal(pix.canRenewPix('pro', new Date(now).toISOString(), now), false)
  assert.equal(pix.canRenewPix('demo', new Date(now + day).toISOString(), now), false)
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

  let storedCharge = charge
  const fakeDb = { from: () => ({
    update(fields) {
      const q = { eq: () => q, or: () => q, neq: () => q, select: () => q,
        maybeSingle: async () => ({ data: { ...storedCharge, ...fields }, error: null }) }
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

  const commercialPayment = { ...payment, transaction_amount: 19.9 }
  const firstPurchase = { ...charge, plan: 'pro', amount_cents: 1990, renew_access_from: null }
  assert.equal(Date.parse((await pix.syncPix(fakeDb, firstPurchase, commercialPayment)).access_until), now + 30 * day)
  const renewal = { ...firstPurchase, renew_access_from: new Date(now + 4 * day).toISOString() }
  storedCharge = renewal
  const renewed = await pix.syncPix(fakeDb, renewal, commercialPayment)
  assert.equal(Date.parse(renewed.access_until), now + 34 * day)
  assert.equal((await pix.syncPix(fakeDb, renewed, commercialPayment)).access_until, renewed.access_until)
  const lateRenewal = { ...renewal, renew_access_from: new Date(now - day).toISOString() }
  assert.equal(Date.parse((await pix.syncPix(fakeDb, lateRenewal, commercialPayment)).access_until), now + 30 * day)
  const performancePurchase = { ...firstPurchase, plan: 'performance', amount_cents: 2990 }
  assert.equal(Date.parse((await pix.syncPix(fakeDb, performancePurchase, { ...payment, transaction_amount: 29.9 })).access_until), now + 30 * day)
  const ts = '1795970000'
  const signature = createHmac('sha256', 'local-secret').update('id:321;request-id:request-1;ts:' + ts + ';').digest('hex')
  const request = new Request('https://shapeos.example/api/pagamentos/mercado-pago?data.id=321', {
    headers: { 'x-request-id': 'request-1', 'x-signature': 'ts=' + ts + ',v1=' + signature },
  })
  assert.equal(pix.verifyPixNotification(request, '321'), true)
  assert.equal(pix.verifyPixNotification(request, '322'), false)

  let providerReads = 0
  let paymentsSynced = 0
  let webhookStorageError = null
  const { POST: notify } = load('apps/web/app/api/pagamentos/mercado-pago/route.ts', {
    '@/lib/payments/pix': {
      ...pix,
      billingDatabase: () => ({
        from: () => ({ select: () => ({ eq: () => ({
          maybeSingle: async () => ({ data: charge, error: webhookStorageError }),
        }) }) }),
      }),
      getProviderPix: async id => {
        assert.equal(id, '321')
        providerReads++
        return payment
      },
      syncPix: async (_db, entry, providerPayment) => {
        assert.equal(entry.id, charge.id)
        assert.equal(providerPayment, payment)
        paymentsSynced++
      },
    },
  })
  const notification = (type, signed = true) => new Request(request.url, {
    method: 'POST', headers: signed ? request.headers : {}, body: JSON.stringify({ type }),
  })
  assert.equal((await notify(notification('payment', false))).status, 401)
  assert.equal((await notify(notification('other'))).status, 200)
  assert.equal(providerReads, 0)
  assert.equal((await notify(notification('payment'))).status, 200)
  assert.equal(paymentsSynced, 1)
  webhookStorageError = Error('temporary storage error')
  assert.equal((await notify(notification('payment'))).status, 503)
  assert.equal(paymentsSynced, 1)

  const receiptRecord = { ...confirmed, personal_id: pix.demoPersonal }
  const receiptPix = load('apps/web/lib/payments/pix.ts', {
    '@supabase/supabase-js': { createClient: () => ({
      from: table => ({
        select: columns => {
          assert.equal(table, 'personal_pix_payments')
          assert.deepEqual(columns.split(','), ['id', 'plan', 'amount_cents', 'provider_id', 'access_until'])
          const filters = {}
          const query = {
            eq: (key, value) => { filters[key] = value; return query },
            maybeSingle: async () => ({
              data: Object.entries(filters).every(([key, value]) => receiptRecord[key] === value)
                ? receiptRecord
                : null,
              error: null,
            }),
          }
          return query
        },
      }),
    }) },
  }, { process: { env: { SUPABASE_SERVICE_ROLE_KEY: 'local-key' } } })
  assert.equal((await receiptPix.personalPixConfirmation(pix.demoPersonal, charge.id)).id, charge.id)
  assert.equal(await receiptPix.personalPixConfirmation('other-account', charge.id), null)
  receiptRecord.state = 'reversed'
  assert.equal(await receiptPix.personalPixConfirmation(pix.demoPersonal, charge.id), null)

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
  console.log('PASS: demo Pix restrito, valores comerciais, renovação manual, idempotência, aprovação, estorno, webhook e confirmação.')
}

run().catch(error => { console.error(error); process.exitCode = 1 })
