// Etapa 2 do Marketing/Remarketing: Cupons, Afiliados, Segmentações e Públicos.
import { Router, type Response } from 'express'
import { z } from 'zod'
import crypto from 'node:crypto'
import { prisma } from '../prisma.js'
import { requireAuth, requireRoles, type AuthRequest } from '../middleware/auth.js'
import { requestedProducerId, writeProducerId, ownsProducer } from '../tenant.js'
import { audit } from '../audit.js'

export const growthRouter = Router()
growthRouter.use(requireAuth)

const writeRoles = ['admin-master', 'admin', 'producer-admin', 'producer-marketing']
const readRoles = [...writeRoles, 'viewer']
// A validação de cupom também é usada pela operação (venda no POS/bilheteria); resgate nunca permite viewer.
const couponCheckRoles = [...readRoles, 'producer-operation']
const couponRedeemRoles = [...writeRoles, 'producer-operation']
const PAID = ['pago', 'aprovado', 'confirmado']

const httpUrl = z.string().trim().url('Informe a URL completa da página do evento (https://...).').refine(v => {
  try {
    const p = new URL(v).protocol
    return p === 'http:' || p === 'https:'
  } catch {
    return false
  }
}, 'A URL deve iniciar com http:// ou https://.')

function publicAppBaseUrl() {
  return (process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL?.split(',')[0] || 'http://localhost:3000').trim().replace(/\/+$/, '')
}

const id = (v: unknown) => Number(v)
const optDate = z.string().optional().nullable()
const toDate = (v?: string | null) => (v ? new Date(v) : null)
const actor = (req: AuthRequest) => [req.auth!.id, req.auth!.producerId ?? null] as const

/** Resolve a produtora de escrita: o evento manda; senão, o body (admin) ou o próprio usuário. */
async function resolveProducer(req: AuthRequest, res: Response, bodyProducerId?: number, eventId?: number | null) {
  if (eventId) {
    const event = await prisma.event.findUnique({ where: { id: eventId } })
    if (!event || !ownsProducer(req, event.producerId)) { res.status(404).json({ message: 'Evento não encontrado.' }); return null }
    return { producerId: event.producerId, event }
  }
  const producerId = writeProducerId(req, bodyProducerId)
  if (!producerId) { res.status(400).json({ message: 'Selecione uma produtora ou um evento.' }); return null }
  return { producerId, event: null }
}

/* ============================== CUPONS ============================== */

const couponSchema = z.object({
  code: z.string().trim().min(3, 'O código precisa ter ao menos 3 caracteres.').max(30, 'O código pode ter até 30 caracteres.').regex(/^[A-Za-z0-9_-]+$/, 'Use apenas letras, números, - e _.'),
  description: z.string().max(200).optional().nullable(),
  discountType: z.enum(['percent', 'fixed']),
  discountValue: z.number({ invalid_type_error: 'Informe o valor do desconto.' }).int().positive('O desconto precisa ser maior que zero.'),
  minOrderCents: z.number().int().nonnegative().default(0),
  maxUses: z.number().int().positive().optional().nullable(),
  startsAt: optDate, endsAt: optDate,
  producerId: z.number().int().positive().optional(),
  eventId: z.number().int().positive().optional().nullable(),
}).refine(c => c.discountType !== 'percent' || c.discountValue <= 100, { message: 'Desconto percentual deve ser de 1 a 100.', path: ['discountValue'] })

function couponDiscount(c: { discountType: string; discountValue: number }, amountCents: number) {
  const raw = c.discountType === 'percent' ? Math.round(amountCents * c.discountValue / 100) : c.discountValue
  return Math.min(raw, amountCents)
}

function couponProblem(c: { status: string; startsAt: Date | null; endsAt: Date | null; maxUses: number | null; usedCount: number; minOrderCents: number; eventId: number | null }, amountCents: number, eventId?: number) {
  const now = new Date()
  if (c.status !== 'ativo') return 'Cupom pausado.'
  if (c.startsAt && c.startsAt > now) return 'Cupom ainda não está válido.'
  if (c.endsAt && c.endsAt < now) return 'Cupom expirado.'
  if (c.maxUses !== null && c.usedCount >= c.maxUses) return 'Limite de usos atingido.'
  if (c.eventId && c.eventId !== eventId) return 'Cupom não vale para este evento.'
  if (amountCents < c.minOrderCents) return `Pedido mínimo de R$ ${(c.minOrderCents / 100).toFixed(2).replace('.', ',')}.`
  return null
}

growthRouter.get('/coupons', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const eventId = req.query.eventId ? id(req.query.eventId) : undefined
  const rows = await prisma.coupon.findMany({
    where: { ...(producerId ? { producerId } : {}), ...(eventId ? { OR: [{ eventId }, { eventId: null }] } : {}) },
    include: { event: { select: { id: true, title: true } } },
    orderBy: { createdAt: 'desc' },
  })
  res.json(rows)
})

growthRouter.post('/coupons', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const parsed = couponSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Dados do cupom inválidos.', issues: parsed.error.issues })
  const b = parsed.data
  const scope = await resolveProducer(req, res, b.producerId, b.eventId); if (!scope) return
  const starts = toDate(b.startsAt), ends = toDate(b.endsAt)
  if (starts && ends && ends.getTime() <= starts.getTime()) return res.status(400).json({ message: 'A data de expiração do cupom deve ser posterior ao início.' })
  const code = b.code.toUpperCase()
  if (await prisma.coupon.findUnique({ where: { producerId_code: { producerId: scope.producerId, code } } }))
    return res.status(409).json({ message: `Já existe um cupom ${code} nesta produtora.` })
  const row = await prisma.coupon.create({
    data: {
      code, description: b.description || null, discountType: b.discountType, discountValue: b.discountValue,
      minOrderCents: b.minOrderCents, maxUses: b.maxUses ?? null, startsAt: starts, endsAt: ends,
      producerId: scope.producerId, eventId: b.eventId || null,
    },
  })
  await audit(req, req.auth!.id, scope.producerId, 'marketing.coupon.create', 'Coupon', String(row.id), { code })
  res.status(201).json(row)
})

growthRouter.patch('/coupons/:id', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const current = await prisma.coupon.findUnique({ where: { id: id(req.params.id) } })
  if (!current || !ownsProducer(req, current.producerId)) return res.status(404).json({ message: 'Cupom não encontrado.' })
  const patch = z.object({
    status: z.enum(['ativo', 'pausado']).optional(), description: z.string().max(200).optional().nullable(),
    maxUses: z.number().int().positive().optional().nullable(), endsAt: optDate,
  }).safeParse(req.body)
  if (!patch.success) return res.status(400).json({ message: 'Alteração inválida.' })
  if (patch.data.maxUses !== undefined && patch.data.maxUses !== null && patch.data.maxUses < current.usedCount) {
    return res.status(400).json({ message: `O cupom já foi usado ${current.usedCount} vez(es); o limite não pode ser menor.` })
  }
  const { endsAt, ...rest } = patch.data
  const row = await prisma.coupon.update({ where: { id: current.id }, data: { ...rest, ...(endsAt !== undefined ? { endsAt: toDate(endsAt) } : {}) } })
  await audit(req, req.auth!.id, current.producerId, 'marketing.coupon.update', 'Coupon', String(row.id), patch.data)
  res.json(row)
})

growthRouter.delete('/coupons/:id', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const current = await prisma.coupon.findUnique({ where: { id: id(req.params.id) } })
  if (!current || !ownsProducer(req, current.producerId)) return res.status(404).json({ message: 'Cupom não encontrado.' })
  if (current.usedCount > 0) return res.status(409).json({ message: 'Cupom já utilizado: pause em vez de excluir, para manter o histórico.' })
  await prisma.coupon.delete({ where: { id: current.id } })
  await audit(req, req.auth!.id, current.producerId, 'marketing.coupon.delete', 'Coupon', String(current.id), { code: current.code })
  res.status(204).end()
})

/** Simula o cupom em um pedido, sem registrar uso. */
growthRouter.post('/coupons/validate', requireRoles(...couponCheckRoles), async (req: AuthRequest, res) => {
  const p = z.object({ code: z.string().min(1), amountCents: z.number().int().nonnegative(), eventId: z.number().int().positive().optional(), producerId: z.number().int().positive().optional() }).safeParse(req.body)
  if (!p.success) return res.status(400).json({ message: 'Informe o código e o valor do pedido.' })
  const scope = await resolveProducer(req, res, p.data.producerId, p.data.eventId); if (!scope) return
  const coupon = await prisma.coupon.findUnique({ where: { producerId_code: { producerId: scope.producerId, code: p.data.code.trim().toUpperCase() } } })
  if (!coupon) return res.json({ valid: false, message: 'Cupom não encontrado.' })
  const problem = couponProblem(coupon, p.data.amountCents, p.data.eventId)
  if (problem) return res.json({ valid: false, message: problem })
  const discountCents = couponDiscount(coupon, p.data.amountCents)
  res.json({ valid: true, couponId: coupon.id, discountCents, finalCents: p.data.amountCents - discountCents, message: 'Cupom válido.' })
})

/** Registra o uso do cupom em uma venda concluída (checkout / POS). */
growthRouter.post('/coupons/:id/redeem', requireRoles(...couponRedeemRoles), async (req: AuthRequest, res) => {
  const p = z.object({ amountCents: z.number().int().positive(), eventId: z.number().int().positive().optional() }).safeParse(req.body)
  if (!p.success) return res.status(400).json({ message: 'Informe o valor do pedido.' })
  const coupon = await prisma.coupon.findUnique({ where: { id: id(req.params.id) } })
  if (!coupon || !ownsProducer(req, coupon.producerId)) return res.status(404).json({ message: 'Cupom não encontrado.' })
  const problem = couponProblem(coupon, p.data.amountCents, p.data.eventId)
  if (problem) return res.status(409).json({ message: problem })
  const discountCents = couponDiscount(coupon, p.data.amountCents)
  // Incremento condicional evita ultrapassar maxUses em usos simultâneos.
  const updated = await prisma.coupon.updateMany({
    where: { id: coupon.id, usedCount: coupon.usedCount },
    data: { usedCount: { increment: 1 }, discountGivenCents: { increment: discountCents }, revenueCents: { increment: p.data.amountCents - discountCents } },
  })
  if (!updated.count) return res.status(409).json({ message: 'Cupom em uso simultâneo, tente novamente.' })
  await audit(req, req.auth!.id, coupon.producerId, 'marketing.coupon.redeem', 'Coupon', String(coupon.id), { amountCents: p.data.amountCents, discountCents })
  res.json({ discountCents, finalCents: p.data.amountCents - discountCents })
})

/* ============================== AFILIADOS ============================== */

const affiliateSchema = z.object({
  name: z.string().trim().min(2, 'Informe o nome do afiliado.').max(120),
  email: z.string().email('E-mail inválido.').optional().nullable().or(z.literal('')),
  phone: z.string().max(30).optional().nullable(),
  document: z.string().max(30).optional().nullable(),
  commissionPercent: z.number().min(0).max(100, 'A comissão vai de 0 a 100%.'),
  destination: httpUrl,
  producerId: z.number().int().positive().optional(),
  eventId: z.number().int().positive().optional().nullable(),
})

const slug = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'afiliado'

async function affiliateStats(linkIds: number[]) {
  if (!linkIds.length) return new Map<number, { sales: number; revenueCents: number }>()
  const attributions = await prisma.trackingAttribution.findMany({
    where: { trackingLinkId: { in: linkIds }, orderId: { not: null } },
    select: { trackingLinkId: true, order: { select: { grossCents: true, status: true } } },
  })
  const map = new Map<number, { sales: number; revenueCents: number }>()
  for (const a of attributions) {
    if (!a.order || !PAID.includes(a.order.status)) continue
    const s = map.get(a.trackingLinkId) || { sales: 0, revenueCents: 0 }
    s.sales++; s.revenueCents += a.order.grossCents
    map.set(a.trackingLinkId, s)
  }
  return map
}

function trackedUrl(l: { destination: string; source: string | null; medium: string | null; campaign: string | null; content: string | null }) {
  const url = new URL(l.destination)
  if (l.source) url.searchParams.set('utm_source', l.source)
  if (l.medium) url.searchParams.set('utm_medium', l.medium)
  if (l.campaign) url.searchParams.set('utm_campaign', l.campaign)
  if (l.content) url.searchParams.set('utm_content', l.content)
  return url.toString()
}

growthRouter.get('/affiliates', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const eventId = req.query.eventId ? id(req.query.eventId) : undefined
  const rows = await prisma.affiliate.findMany({
    where: { ...(producerId ? { producerId } : {}), ...(eventId ? { eventId } : {}) },
    include: { event: { select: { id: true, title: true } }, trackingLink: true },
    orderBy: { createdAt: 'desc' },
  })
  const stats = await affiliateStats(rows.map(r => r.trackingLinkId))
  res.json(rows.map(r => {
    const s = stats.get(r.trackingLinkId) || { sales: 0, revenueCents: 0 }
    return {
      ...r,
      clicks: r.trackingLink.clicks,
      sales: s.sales,
      revenueCents: s.revenueCents,
      commissionCents: Math.round(s.revenueCents * r.commissionPercent / 100),
      trackedUrl: trackedUrl(r.trackingLink),
      shortUrl: `${publicAppBaseUrl()}/r/${r.trackingLink.code}`,
    }
  }))
})

growthRouter.post('/affiliates', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const parsed = affiliateSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: parsed.error.issues[0]?.message || 'Dados do afiliado inválidos.', issues: parsed.error.issues })
  const b = parsed.data
  const scope = await resolveProducer(req, res, b.producerId, b.eventId); if (!scope) return
  const code = crypto.randomBytes(4).toString('hex')
  const row = await prisma.$transaction(async tx => {
    const link = await tx.trackingLink.create({
      data: {
        code, name: `Afiliado — ${b.name}`, destination: b.destination, source: 'afiliados', medium: 'afiliado',
        campaign: `afiliado_${slug(b.name)}`, content: code, producerId: scope.producerId, eventId: b.eventId || null,
      },
    })
    return tx.affiliate.create({
      data: {
        name: b.name, email: b.email || null, phone: b.phone || null, document: b.document || null,
        commissionPercent: b.commissionPercent, producerId: scope.producerId, eventId: b.eventId || null, trackingLinkId: link.id,
      },
    })
  })
  await audit(req, ...actor(req), 'marketing.affiliate.create', 'Affiliate', String(row.id), { name: row.name })
  res.status(201).json(row)
})

growthRouter.patch('/affiliates/:id', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const current = await prisma.affiliate.findUnique({ where: { id: id(req.params.id) } })
  if (!current || !ownsProducer(req, current.producerId)) return res.status(404).json({ message: 'Afiliado não encontrado.' })
  const patch = z.object({ status: z.enum(['ativo', 'pausado']).optional(), commissionPercent: z.number().min(0).max(100).optional() }).safeParse(req.body)
  if (!patch.success) return res.status(400).json({ message: 'Alteração inválida.' })
  const row = await prisma.affiliate.update({ where: { id: current.id }, data: patch.data })
  await audit(req, ...actor(req), 'marketing.affiliate.update', 'Affiliate', String(row.id), patch.data)
  res.json(row)
})

growthRouter.get('/affiliates/:id/sales', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const a = await prisma.affiliate.findUnique({ where: { id: id(req.params.id) } })
  if (!a || !ownsProducer(req, a.producerId)) return res.status(404).json({ message: 'Afiliado não encontrado.' })
  const rows = await prisma.trackingAttribution.findMany({
    where: { trackingLinkId: a.trackingLinkId, orderId: { not: null } },
    select: { convertedAt: true, order: { select: { code: true, buyerName: true, grossCents: true, status: true, createdAt: true, event: { select: { title: true } } } } },
    orderBy: { convertedAt: 'desc' }, take: 200,
  })
  res.json(rows.filter(r => r.order).map(r => ({ ...r.order!, commissionCents: PAID.includes(r.order!.status) ? Math.round(r.order!.grossCents * a.commissionPercent / 100) : 0 })))
})

/* ======================= SEGMENTAÇÕES E PÚBLICOS ======================= */

const rulesSchema = z.object({
  source: z.enum(['buyers', 'participants', 'carts', 'checkins']),
  eventIds: z.array(z.number().int().positive()).max(50).optional(),
  minSpentCents: z.number().int().nonnegative().optional(),
  maxSpentCents: z.number().int().nonnegative().optional(),
  minOrders: z.number().int().positive().optional(),
  purchasedWithinDays: z.number().int().positive().optional(),
  noPurchaseForDays: z.number().int().positive().optional(),
  paymentMethods: z.array(z.string()).max(10).optional(),
  requireEmail: z.boolean().optional(),
  requirePhone: z.boolean().optional(),
})
type Rules = z.infer<typeof rulesSchema>
type Contact = { name: string; email: string | null; phone: string | null; orders: number; spentCents: number; lastPurchaseAt: Date | null; events: Set<string> }

const norm = (s?: string | null) => (s || '').trim().toLowerCase()
const digits = (s?: string | null) => (s || '').replace(/\D/g, '')

/** Monta a lista de contatos de uma segmentação, já sem opt-outs (LGPD). */
async function buildContacts(producerId: number | undefined, rules: Rules) {
  const scope = { ...(producerId ? { producerId } : {}), ...(rules.eventIds?.length ? { eventId: { in: rules.eventIds } } : {}) }
  const contacts = new Map<string, Contact>()
  const upsert = (name: string, email: string | null, phone: string | null, event?: string) => {
    const key = norm(email) || digits(phone)
    if (!key) return null
    const c = contacts.get(key) || { name, email: email || null, phone: phone || null, orders: 0, spentCents: 0, lastPurchaseAt: null, events: new Set<string>() }
    if (!c.phone && phone) c.phone = phone
    if (!c.email && email) c.email = email
    if (event) c.events.add(event)
    contacts.set(key, c)
    return c
  }

  if (rules.source === 'buyers') {
    const orders = await prisma.order.findMany({
      where: { ...scope, status: { in: PAID }, ...(rules.paymentMethods?.length ? { paymentMethod: { in: rules.paymentMethods } } : {}) },
      select: { buyerName: true, buyerEmail: true, grossCents: true, createdAt: true, event: { select: { title: true } } },
    })
    for (const o of orders) {
      const c = upsert(o.buyerName, o.buyerEmail, null, o.event.title); if (!c) continue
      c.orders++; c.spentCents += o.grossCents
      if (!c.lastPurchaseAt || o.createdAt > c.lastPurchaseAt) c.lastPurchaseAt = o.createdAt
    }
    // Telefone vem do cadastro de participante com o mesmo e-mail.
    const emails = [...contacts.values()].map(c => c.email).filter(Boolean) as string[]
    if (emails.length) {
      const people = await prisma.participant.findMany({ where: { ...(producerId ? { producerId } : {}), email: { in: emails }, phone: { not: null } }, select: { email: true, phone: true } })
      for (const p of people) { const c = contacts.get(norm(p.email)); if (c && !c.phone) c.phone = p.phone }
    }
  } else if (rules.source === 'participants') {
    const rows = await prisma.participant.findMany({ where: scope, select: { name: true, email: true, phone: true, event: { select: { title: true } } } })
    rows.forEach(p => upsert(p.name, p.email, p.phone, p.event.title))
  } else if (rules.source === 'checkins') {
    const rows = await prisma.checkIn.findMany({ where: { ...scope, participantId: { not: null } }, select: { participant: { select: { name: true, email: true, phone: true } }, event: { select: { title: true } } } })
    rows.forEach(r => r.participant && upsert(r.participant.name, r.participant.email, r.participant.phone, r.event.title))
  } else {
    const rows = await prisma.recoveryOpportunity.findMany({ where: { ...scope, status: { not: 'recuperado' } }, select: { customerName: true, email: true, phone: true, amountCents: true, event: { select: { title: true } } } })
    rows.forEach(r => { const c = upsert(r.customerName, r.email, r.phone, r.event?.title); if (c) c.spentCents += r.amountCents })
  }

  const now = Date.now(), day = 86_400_000
  let list = [...contacts.values()].filter(c => {
    if (rules.minSpentCents !== undefined && c.spentCents < rules.minSpentCents) return false
    if (rules.maxSpentCents !== undefined && c.spentCents > rules.maxSpentCents) return false
    if (rules.minOrders !== undefined && c.orders < rules.minOrders) return false
    if (rules.purchasedWithinDays !== undefined && (!c.lastPurchaseAt || now - c.lastPurchaseAt.getTime() > rules.purchasedWithinDays * day)) return false
    if (rules.noPurchaseForDays !== undefined && (!c.lastPurchaseAt || now - c.lastPurchaseAt.getTime() < rules.noPurchaseForDays * day)) return false
    return true
  })

  // LGPD: opt-out remove o canal; sem nenhum canal restante, o contato sai do público.
  const optOuts = await prisma.contactConsent.findMany({ where: { ...(producerId ? { producerId } : {}), status: 'optout' }, select: { contact: true } })
  const blocked = new Set(optOuts.flatMap(o => [norm(o.contact), digits(o.contact)]).filter(Boolean))
  let excludedOptOut = 0
  list = list.flatMap(c => {
    const email = c.email && !blocked.has(norm(c.email)) ? c.email : null
    const phone = c.phone && !blocked.has(digits(c.phone)) ? c.phone : null
    if (!email && !phone) { excludedOptOut++; return [] }
    return [{ ...c, email, phone }]
  })
  if (rules.requireEmail) list = list.filter(c => c.email)
  if (rules.requirePhone) list = list.filter(c => c.phone)
  list.sort((a, b) => b.spentCents - a.spentCents)

  return {
    total: list.length,
    withEmail: list.filter(c => c.email).length,
    withPhone: list.filter(c => c.phone).length,
    excludedOptOut,
    contacts: list.map(c => ({ name: c.name, email: c.email, phone: c.phone, orders: c.orders, spentCents: c.spentCents, lastPurchaseAt: c.lastPurchaseAt, events: [...c.events] })),
  }
}

const parseRules = (json: string): Rules => rulesSchema.parse(JSON.parse(json))

growthRouter.get('/segments', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const rows = await prisma.segment.findMany({ where: producerId ? { producerId } : {}, include: { _count: { select: { audiences: true } } }, orderBy: { createdAt: 'desc' } })
  res.json(rows.map(({ rulesJson, ...r }) => ({ ...r, rules: JSON.parse(rulesJson) })))
})

growthRouter.post('/segments/preview', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const p = rulesSchema.safeParse(req.body?.rules)
  if (!p.success) return res.status(400).json({ message: 'Regras inválidas.' })
  const out = await buildContacts(requestedProducerId(req), p.data)
  // A prévia mostra só uma amostra; a lista completa sai pela exportação de público.
  res.json({ ...out, contacts: out.contacts.slice(0, 15) })
})

growthRouter.post('/segments', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const p = z.object({ name: z.string().trim().min(2).max(100), description: z.string().max(300).optional().nullable(), rules: rulesSchema, producerId: z.number().int().positive().optional() }).safeParse(req.body)
  if (!p.success) return res.status(400).json({ message: 'Dados da segmentação inválidos.', issues: p.error.issues })
  const producerId = writeProducerId(req, p.data.producerId)
  if (!producerId) return res.status(400).json({ message: 'Selecione uma produtora.' })
  if (p.data.rules.eventIds?.length) {
    const events = await prisma.event.findMany({ where: { id: { in: p.data.rules.eventIds } }, select: { producerId: true } })
    if (events.length !== p.data.rules.eventIds.length || events.some(e => e.producerId !== producerId)) return res.status(404).json({ message: 'Evento não encontrado.' })
  }
  const row = await prisma.segment.create({ data: { name: p.data.name, description: p.data.description || null, rulesJson: JSON.stringify(p.data.rules), producerId } })
  await audit(req, ...actor(req), 'marketing.segment.create', 'Segment', String(row.id), { name: row.name })
  res.status(201).json({ ...row, rules: p.data.rules })
})

growthRouter.delete('/segments/:id', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const s = await prisma.segment.findUnique({ where: { id: id(req.params.id) } })
  if (!s || !ownsProducer(req, s.producerId)) return res.status(404).json({ message: 'Segmentação não encontrada.' })
  await prisma.segment.delete({ where: { id: s.id } })
  await audit(req, ...actor(req), 'marketing.segment.delete', 'Segment', String(s.id), { name: s.name })
  res.status(204).end()
})

async function refreshAudience(audienceId: number) {
  const a = await prisma.audience.findUniqueOrThrow({ where: { id: audienceId }, include: { segment: true } })
  const out = await buildContacts(a.producerId, parseRules(a.segment.rulesJson))
  return prisma.audience.update({
    where: { id: a.id },
    data: { size: out.total, withEmail: out.withEmail, withPhone: out.withPhone, refreshedAt: new Date() },
    include: { segment: { select: { id: true, name: true } } },
  })
}

growthRouter.get('/audiences', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  res.json(await prisma.audience.findMany({ where: producerId ? { producerId } : {}, include: { segment: { select: { id: true, name: true } } }, orderBy: { createdAt: 'desc' } }))
})

growthRouter.post('/audiences', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const p = z.object({ name: z.string().trim().min(2).max(100), segmentId: z.number().int().positive(), destination: z.enum(['csv', 'meta', 'google', 'whatsapp', 'email']) }).safeParse(req.body)
  if (!p.success) return res.status(400).json({ message: 'Dados do público inválidos.' })
  const segment = await prisma.segment.findUnique({ where: { id: p.data.segmentId } })
  if (!segment || !ownsProducer(req, segment.producerId)) return res.status(404).json({ message: 'Segmentação não encontrada.' })
  const created = await prisma.audience.create({ data: { ...p.data, producerId: segment.producerId } })
  await audit(req, ...actor(req), 'marketing.audience.create', 'Audience', String(created.id), { name: created.name })
  res.status(201).json(await refreshAudience(created.id))
})

growthRouter.post('/audiences/:id/refresh', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const a = await prisma.audience.findUnique({ where: { id: id(req.params.id) } })
  if (!a || !ownsProducer(req, a.producerId)) return res.status(404).json({ message: 'Público não encontrado.' })
  res.json(await refreshAudience(a.id))
})

growthRouter.patch('/audiences/:id', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const a = await prisma.audience.findUnique({ where: { id: id(req.params.id) } })
  if (!a || !ownsProducer(req, a.producerId)) return res.status(404).json({ message: 'Público não encontrado.' })
  const p = z.object({ status: z.enum(['ativo', 'pausado']) }).safeParse(req.body)
  if (!p.success) return res.status(400).json({ message: 'Alteração inválida.' })
  res.json(await prisma.audience.update({ where: { id: a.id }, data: p.data }))
})

growthRouter.delete('/audiences/:id', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const a = await prisma.audience.findUnique({ where: { id: id(req.params.id) } })
  if (!a || !ownsProducer(req, a.producerId)) return res.status(404).json({ message: 'Público não encontrado.' })
  await prisma.audience.delete({ where: { id: a.id } })
  await audit(req, ...actor(req), 'marketing.audience.delete', 'Audience', String(a.id), { name: a.name })
  res.status(204).end()
})

/** Lista completa de contatos (dados pessoais): só perfis de escrita, sempre auditado. */
growthRouter.get('/audiences/:id/export', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const a = await prisma.audience.findUnique({ where: { id: id(req.params.id) }, include: { segment: true } })
  if (!a || !ownsProducer(req, a.producerId)) return res.status(404).json({ message: 'Público não encontrado.' })
  const out = await buildContacts(a.producerId, parseRules(a.segment.rulesJson))
  await audit(req, req.auth!.id, a.producerId, 'marketing.audience.export', 'Audience', String(a.id), { contacts: out.total, destination: a.destination })
  res.json({ audience: { id: a.id, name: a.name, destination: a.destination }, contacts: out.contacts })
})

/* ===================== VISÃO DE MARKETING POR EVENTO ===================== */

/** Resumo de aquisição, mídia e recuperação de um evento (dados próprios de rastreamento). */
growthRouter.get('/events/:id/overview', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const event = await prisma.event.findUnique({ where: { id: id(req.params.id) } })
  if (!event || !ownsProducer(req, event.producerId)) return res.status(404).json({ message: 'Evento não encontrado.' })
  const eventId = event.id
  const [links, actions, attributions, campaigns, recoveries, trackingConfigs] = await Promise.all([
    prisma.trackingLink.findMany({ where: { eventId }, select: { id: true, name: true, source: true, medium: true, campaign: true, clicks: true, conversions: true } }),
    prisma.trackingJourneyAction.groupBy({ by: ['action'], where: { eventId }, _count: { _all: true }, _sum: { amountCents: true } }),
    prisma.trackingAttribution.findMany({ where: { eventId }, select: { status: true, order: { select: { grossCents: true, status: true } } } }),
    prisma.marketingCampaign.findMany({ where: { eventId }, orderBy: { revenueCents: 'desc' } }),
    prisma.recoveryOpportunity.findMany({ where: { eventId }, select: { kind: true, status: true, amountCents: true, revenueCents: true } }),
    prisma.trackingConfig.findMany({ where: { OR: [{ eventId }, { producerId: event.producerId, scope: 'producer' }, { scope: 'global' }] }, select: { provider: true, scope: true, mode: true, externalId: true } }),
  ])

  const sources = new Map<string, { source: string; links: number; clicks: number; conversions: number }>()
  for (const l of links) {
    const key = l.source || 'direto'
    const s = sources.get(key) || { source: key, links: 0, clicks: 0, conversions: 0 }
    s.links++; s.clicks += l.clicks; s.conversions += l.conversions
    sources.set(key, s)
  }
  const funnel = Object.fromEntries(actions.map(a => [a.action, { count: a._count._all, amountCents: a._sum.amountCents || 0 }]))
  const paid = attributions.filter(a => a.order && PAID.includes(a.order.status))
  // Configuração efetiva por provedor: evento > produtora > global (ignorando mode === 'inherit').
  const rank = { event: 0, producer: 1, global: 2 } as Record<string, number>
  const tracking = [...new Set(trackingConfigs.map(t => t.provider))].map(provider => {
    const ordered = trackingConfigs.filter(t => t.provider === provider).sort((a, b) => (rank[a.scope] ?? 9) - (rank[b.scope] ?? 9))
    const cfg = ordered.find(c => c.mode !== 'inherit') || ordered[ordered.length - 1]
    return { provider, scope: cfg.scope, mode: cfg.mode, externalId: cfg.mode === 'disabled' ? null : cfg.externalId }
  })

  res.json({
    event: { id: event.id, title: event.title, code: event.code },
    traffic: {
      clicks: links.reduce((n, l) => n + l.clicks, 0),
      sessions: attributions.length,
      convertedSessions: paid.length,
      attributedRevenueCents: paid.reduce((n, a) => n + a.order!.grossCents, 0),
      sources: [...sources.values()].sort((a, b) => b.clicks - a.clicks),
      links: links.sort((a, b) => b.clicks - a.clicks).slice(0, 10),
    },
    funnel,
    campaigns,
    recovery: {
      open: recoveries.filter(r => r.status === 'aberto').length,
      inRecovery: recoveries.filter(r => r.status === 'em_recuperacao').length,
      recovered: recoveries.filter(r => r.status === 'recuperado').length,
      potentialCents: recoveries.filter(r => r.status !== 'recuperado').reduce((n, r) => n + r.amountCents, 0),
      recoveredCents: recoveries.reduce((n, r) => n + r.revenueCents, 0),
      byKind: Object.fromEntries(['carrinho', 'pagamento', 'inativo', 'pos_evento'].map(k => [k, recoveries.filter(r => r.kind === k).length])),
    },
    tracking,
  })
})
