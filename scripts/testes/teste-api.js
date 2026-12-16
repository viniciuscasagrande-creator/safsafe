import assert from 'node:assert/strict'

const API = (process.env.API_URL || 'http://127.0.0.1:3333/api').replace(/\/+$/, '')
const CREDS = {
  admin: { email: process.env.TEST_ADMIN_EMAIL || 'admin@diskingressos.com.br', password: process.env.TEST_ADMIN_PASSWORD || 'Admin@123' },
  producer: { email: process.env.TEST_PRODUCER_EMAIL || 'vinicius@diskingressos.com.br', password: process.env.TEST_PRODUCER_PASSWORD || 'Produtor@123' },
  marketing: { email: process.env.TEST_MARKETING_EMAIL || 'marketing@diskingressos.com.br', password: process.env.TEST_MARKETING_PASSWORD || 'Marketing@123' },
  viewer: { email: process.env.TEST_VIEWER_EMAIL || 'consulta@diskingressos.com.br', password: process.env.TEST_VIEWER_PASSWORD || 'Consulta@123' },
}

async function req(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  const data = await res.json().catch(() => null)
  return { status: res.status, ok: res.ok, data }
}

async function loginAs(cred) {
  const r = await req('/auth/login', { method: 'POST', body: cred })
  assert.equal(r.status, 200, `Login falhou para ${cred.email}: ${JSON.stringify(r.data)}`)
  assert.ok(r.data?.token, 'Token ausente no login')
  assert.ok(r.data?.user?.permissions, 'Matriz de permissões ausente no login')
  return r.data
}

async function run() {
  let passed = 0
  const check = async (name, fn) => {
    await fn()
    passed++
    console.log(`  ✓ ${name}`)
  }

  console.log(`\nExecutando suíte de segurança e integridade contra ${API}\n`)

  await check('Healthcheck responde 200 com DB conectado', async () => {
    const r = await req('/health')
    assert.equal(r.status, 200)
    assert.equal(r.data.ok, true)
  })

  const admin = await loginAs(CREDS.admin)
  const producer = await loginAs(CREDS.producer)
  const marketing = await loginAs(CREDS.marketing)
  const viewer = await loginAs(CREDS.viewer)

  await check('C1: Bypass RBAC via /API maiúsculo bloqueado (viewer em /API/users e POST /API/events)', async () => {
    const u = await req('/../API/users', { token: viewer.token })
    assert.equal(u.status, 403, `Esperado 403 em /API/users, recebeu ${u.status}`)
    const e = await req('/../API/events', {
      method: 'POST',
      token: viewer.token,
      body: { code: 'HACK1', title: 'Hack', venue: 'X', city: 'Y', date: '01/01/2027' },
    })
    assert.equal(e.status, 403, `Esperado 403 em POST /API/events, recebeu ${e.status}`)
  })

  await check('C4: PUT /events/:id ignora producerId/totalCents e bloqueia acesso cross-tenant (404)', async () => {
    const allEvents = (await req('/events', { token: admin.token })).data
    const diskEvent = allEvents.find(e => e.producerId === producer.user.producerId)
    const otherEvent = allEvents.find(e => e.producerId !== producer.user.producerId)
    assert.ok(diskEvent && otherEvent, 'Precisa de eventos em 2 produtoras para teste cross-tenant')

    const beforeTotal = diskEvent.totalCents
    const upd = await req(`/events/${diskEvent.id}`, {
      method: 'PUT',
      token: producer.token,
      body: { title: diskEvent.title, producerId: otherEvent.producerId, totalCents: 99999999 },
    })
    assert.equal(upd.status, 200)
    assert.equal(upd.data.producerId, producer.user.producerId, 'producerId não pode ser alterado via PUT')
    assert.equal(upd.data.totalCents, beforeTotal, 'totalCents não pode ser forjado via PUT')

    const crossRead = await req(`/events/${otherEvent.id}`, { token: producer.token })
    assert.equal(crossRead.status, 404, 'Evento de outra produtora deve retornar 404')

    const crossTracking = await req(`/marketing/tracking?eventId=${otherEvent.id}`, { token: producer.token })
    assert.equal(crossTracking.status, 404, 'TrackingConfig de evento de outra produtora deve retornar 404')
  })

  await check('C5 & H3: POST /orders calcula netCents no servidor, impede overselling e estorna tudo ao cancelar', async () => {
    const events = (await req('/events', { token: producer.token })).data
    const ev = events[0]
    const lotRes = await req('/lots', {
      method: 'POST',
      token: producer.token,
      body: { name: 'Lote Teste Integridade', priceCents: 5000, capacity: 2, status: 'ativo', eventId: ev.id },
    })
    assert.equal(lotRes.status, 201)
    const lot = lotRes.data

    // Tenta forjar netCents = 10000000 para 1 ingresso de R$ 50,00
    const code = `TST-${Date.now().toString(36).toUpperCase()}`
    const ordRes = await req('/orders', {
      method: 'POST',
      token: producer.token,
      body: {
        code,
        buyerName: 'Comprador Teste',
        buyerEmail: 'comprador@teste.com',
        paymentMethod: 'pix',
        status: 'pago',
        quantity: 2,
        grossCents: 1,
        feeCents: 500,
        netCents: 99999999,
        eventId: ev.id,
        lotId: lot.id,
      },
    })
    assert.equal(ordRes.status, 201)
    assert.equal(ordRes.data.grossCents, 10000, 'grossCents deve ser lot.priceCents * quantity')
    assert.equal(ordRes.data.netCents, 9500, 'netCents deve ser grossCents - feeCents')

    // Tenta vender acima da capacidade (lote já está 2/2)
    const over = await req('/orders', {
      method: 'POST',
      token: producer.token,
      body: {
        code: `${code}-OVER`,
        buyerName: 'Excesso',
        buyerEmail: 'excesso@teste.com',
        paymentMethod: 'pix',
        status: 'pago',
        quantity: 1,
        eventId: ev.id,
        lotId: lot.id,
      },
    })
    assert.equal(over.status, 409, `Oversell deveria retornar 409, recebeu ${over.status}`)

    // Cancelar pedido deve devolver estoque do lote e cancelar transação financeira
    const cancel = await req(`/orders/${ordRes.data.id}/status`, {
      method: 'PATCH',
      token: producer.token,
      body: { status: 'cancelado' },
    })
    assert.equal(cancel.status, 200)
    const lotsAfter = (await req(`/lots?eventId=${ev.id}`, { token: producer.token })).data
    const lotAfter = lotsAfter.find(l => l.id === lot.id)
    assert.equal(lotAfter.sold, 0, 'Cancelamento deve devolver lot.sold para 0')
  })

  await check('C6: Dois repasses simultâneos do saldo total não geram saque duplo', async () => {
    const bal = (await req('/finance/balance', { token: producer.token })).data
    if (bal.balanceCents > 100) {
      const amount = bal.balanceCents
      const [r1, r2] = await Promise.all([
        req('/finance/payouts', { method: 'POST', token: producer.token, body: { amountCents: amount, bankAccount: 'Teste Concorrência 001' } }),
        req('/finance/payouts', { method: 'POST', token: producer.token, body: { amountCents: amount, bankAccount: 'Teste Concorrência 002' } }),
      ])
      const statuses = [r1.status, r2.status].sort()
      assert.deepEqual(statuses, [201, 400], `Esperado [201, 400] em saque concorrente, recebeu ${JSON.stringify(statuses)}`)
      const created = r1.status === 201 ? r1.data : r2.data
      // Cancela o repasse de teste para restaurar o saldo
      const canc = await req(`/finance/payouts/${created.id}`, { method: 'PATCH', token: producer.token, body: { status: 'cancelado' } })
      assert.equal(canc.status, 200)
    }
  })

  await check('H5: /operations/summary oculta saldo/repasses de perfis sem finance:view', async () => {
    const ops = await req('/operations/summary', { token: marketing.token })
    assert.equal(ops.status, 200)
    assert.equal(ops.data.balanceCents, null)
    assert.equal(ops.data.payouts, null)
  })

  await check('H8 & H9: Cupom por evento rejeita omissão de eventId; viewer valida mas não resgata', async () => {
    const coupons = (await req('/growth/coupons', { token: producer.token })).data
    const eventCoupon = coupons.find(c => c.eventId !== null && c.status === 'ativo')
    assert.ok(eventCoupon, 'Precisa de cupom restrito a evento no seed')

    const noEv = await req('/growth/coupons/validate', {
      method: 'POST',
      token: viewer.token,
      body: { code: eventCoupon.code, amountCents: 20000 },
    })
    assert.equal(noEv.status, 200, 'viewer deve poder validar cupom')
    assert.equal(noEv.data.valid, false, 'Cupom restrito a evento deve falhar sem eventId')

    const redeemViewer = await req(`/growth/coupons/${eventCoupon.id}/redeem`, {
      method: 'POST',
      token: viewer.token,
      body: { amountCents: 20000, eventId: eventCoupon.eventId },
    })
    assert.equal(redeemViewer.status, 403, 'viewer nunca pode resgatar cupom')
  })

  await check('H5/XSS: Link UTM rejeita URL javascript: com 400', async () => {
    const events = (await req('/events', { token: producer.token })).data
    const bad = await req('/marketing/links', {
      method: 'POST',
      token: producer.token,
      body: { name: 'XSS', destination: 'javascript:alert(1)', eventId: events[0].id },
    })
    assert.equal(bad.status, 400)
  })

  await check('M2: POST /auth/logout revoga JWT imediatamente', async () => {
    const temp = await loginAs(CREDS.viewer)
    const out = await req('/auth/logout', { method: 'POST', token: temp.token })
    assert.equal(out.status, 200)
    const after = await req('/auth/me', { token: temp.token })
    assert.equal(after.status, 401, 'Token revogado no logout deveria retornar 401')
  })

  console.log(`\n✅ Todos os ${passed} testes de segurança e integridade passaram!\n`)
}

run().catch(err => {
  console.error('\n❌ Falha nos testes:', err)
  process.exit(1)
})
