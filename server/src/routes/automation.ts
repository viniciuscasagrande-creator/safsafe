import { Router } from 'express'
import { z } from 'zod'
import crypto from 'node:crypto'
import { prisma } from '../prisma.js'
import { requireAuth, requireRoles, type AuthRequest } from '../middleware/auth.js'
import { requestedProducerId, writeProducerId, ownsProducer } from '../tenant.js'
import { audit } from '../audit.js'

export const automationRouter = Router()
automationRouter.use(requireAuth)

const writeRoles = ['admin-master', 'admin', 'producer-admin', 'producer-marketing']
const readRoles = [...writeRoles, 'viewer']

function publicAppBaseUrl() {
  return (process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL?.split(',')[0] || 'http://localhost:3000').trim().replace(/\/+$/, '')
}

export function normalizeContact(contact: string, channel: string): string {
  const trimmed = contact.trim()
  if (channel === 'email') return trimmed.toLowerCase()
  const digits = trimmed.replace(/\D/g, '')
  return digits || trimmed.toLowerCase()
}

const flowSchema = z.object({
  name: z.string().trim().min(2).max(160),
  trigger: z.string().trim().min(2).max(80),
  channel: z.enum(['whatsapp', 'email', 'multicanal']),
  audience: z.string().trim().max(80).default('compradores'),
  status: z.enum(['rascunho', 'ativo', 'pausado']).default('rascunho'),
  delayMinutes: z.number().int().nonnegative().max(525600).default(0),
  producerId: z.number().int().positive().optional(),
  eventId: z.number().int().positive().optional().nullable(),
})

automationRouter.get('/flows', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const eventId = req.query.eventId ? Number(req.query.eventId) : undefined
  const rows = await prisma.automationFlow.findMany({
    where: { ...(producerId ? { producerId } : {}), ...(eventId ? { eventId } : {}) },
    include: { event: { select: { id: true, title: true } } },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  res.json(rows)
})

automationRouter.post('/flows', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const parsed = flowSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: 'Dados da automação inválidos.', issues: parsed.error.issues })
  const body = parsed.data
  let producerId = writeProducerId(req, body.producerId)
  if (body.eventId) {
    const event = await prisma.event.findUnique({ where: { id: body.eventId } })
    if (!event || !ownsProducer(req, event.producerId)) return res.status(404).json({ message: 'Evento não encontrado.' })
    producerId = event.producerId
  }
  if (!producerId) return res.status(400).json({ message: 'Selecione uma produtora ou evento.' })
  const { producerId: _ignored, ...safeBody } = body
  const row = await prisma.automationFlow.create({ data: { ...safeBody, producerId, eventId: body.eventId || null } })
  await audit(req, req.auth!.id, producerId, 'automation.flow.create', 'AutomationFlow', String(row.id), { name: row.name, trigger: row.trigger })
  res.status(201).json(row)
})

automationRouter.patch('/flows/:id', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const current = await prisma.automationFlow.findUnique({ where: { id } })
  if (!current || !ownsProducer(req, current.producerId)) return res.status(404).json({ message: 'Automação não encontrada.' })
  const patch = z.object({
    status: z.enum(['rascunho', 'ativo', 'pausado']).optional(),
    name: z.string().trim().min(2).max(160).optional(),
    trigger: z.string().trim().min(2).max(80).optional(),
    delayMinutes: z.number().int().nonnegative().max(525600).optional(),
  }).safeParse(req.body)
  if (!patch.success) return res.status(400).json({ message: 'Alteração inválida.' })
  const row = await prisma.automationFlow.update({ where: { id }, data: patch.data })
  await audit(req, req.auth!.id, current.producerId, 'automation.flow.update', 'AutomationFlow', String(id), patch.data)
  res.json(row)
})

const templateSchema = z.object({
  name: z.string().trim().min(2).max(160),
  channel: z.enum(['whatsapp', 'email']),
  category: z.string().trim().max(60).default('marketing'),
  subject: z.string().trim().max(200).optional().nullable(),
  body: z.string().trim().min(3).max(4000),
  status: z.enum(['ativo', 'inativo']).default('ativo'),
  producerId: z.number().int().positive().optional(),
  eventId: z.number().int().positive().optional().nullable(),
})

automationRouter.get('/templates', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const eventId = req.query.eventId ? Number(req.query.eventId) : undefined
  const channel = req.query.channel ? String(req.query.channel) : undefined
  const rows = await prisma.messageTemplate.findMany({
    where: { ...(producerId ? { producerId } : {}), ...(eventId ? { eventId } : {}), ...(channel ? { channel } : {}) },
    include: { event: { select: { id: true, title: true } } },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  res.json(rows)
})

automationRouter.post('/templates', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const parsed = templateSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: 'Template inválido.', issues: parsed.error.issues })
  const body = parsed.data
  let producerId = writeProducerId(req, body.producerId)
  if (body.eventId) {
    const event = await prisma.event.findUnique({ where: { id: body.eventId } })
    if (!event || !ownsProducer(req, event.producerId)) return res.status(404).json({ message: 'Evento não encontrado.' })
    producerId = event.producerId
  }
  if (!producerId) return res.status(400).json({ message: 'Selecione uma produtora ou evento.' })
  const { producerId: _ignored, ...safeBody } = body
  const row = await prisma.messageTemplate.create({ data: { ...safeBody, producerId, eventId: body.eventId || null } })
  await audit(req, req.auth!.id, producerId, 'automation.template.create', 'MessageTemplate', String(row.id), { name: row.name, channel: row.channel })
  res.status(201).json(row)
})

automationRouter.patch('/templates/:id', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const current = await prisma.messageTemplate.findUnique({ where: { id } })
  if (!current || !ownsProducer(req, current.producerId)) return res.status(404).json({ message: 'Template não encontrado.' })
  const patch = z.object({
    name: z.string().trim().min(2).max(160).optional(),
    subject: z.string().trim().max(200).optional().nullable(),
    body: z.string().trim().min(3).max(4000).optional(),
    status: z.enum(['ativo', 'inativo']).optional(),
    eventId: z.number().int().positive().optional().nullable(),
  }).safeParse(req.body)
  if (!patch.success) return res.status(400).json({ message: 'Alteração inválida.', issues: patch.error.issues })
  if (patch.data.eventId) {
    const event = await prisma.event.findUnique({ where: { id: patch.data.eventId } })
    if (!event || event.producerId !== current.producerId) return res.status(404).json({ message: 'Evento não encontrado.' })
  }
  const row = await prisma.messageTemplate.update({ where: { id }, data: patch.data, include: { event: { select: { id: true, title: true } } } })
  await audit(req, req.auth!.id, current.producerId, 'automation.template.update', 'MessageTemplate', String(id), patch.data)
  res.json(row)
})

automationRouter.get('/executions', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const rows = await prisma.automationExecution.findMany({
    where: { ...(producerId ? { producerId } : {}) },
    include: { flow: { select: { id: true, name: true, trigger: true } }, event: { select: { id: true, title: true } } },
    orderBy: { scheduledAt: 'desc' },
    take: 100,
  })
  res.json(rows)
})

// Dry-run: registra execução marcada como 'teste' sem inflar `flow.sentCount` de produção.
automationRouter.post('/flows/:id/test', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const flow = await prisma.automationFlow.findUnique({ where: { id } })
  if (!flow || !ownsProducer(req, flow.producerId)) return res.status(404).json({ message: 'Automação não encontrada.' })
  const execution = await prisma.automationExecution.create({
    data: {
      channel: flow.channel === 'multicanal' ? 'whatsapp' : flow.channel,
      destination: 'teste-interno',
      status: 'teste',
      scheduledAt: new Date(),
      executedAt: new Date(),
      messagePreview: `[Dry-run] Prévia do fluxo ${flow.name}`,
      producerId: flow.producerId,
      eventId: flow.eventId,
      flowId: flow.id,
    },
  })
  await audit(req, req.auth!.id, flow.producerId, 'automation.flow.test', 'AutomationFlow', String(id), { executionId: execution.id, dryRun: true })
  res.status(201).json(execution)
})

const recoverySchema = z.object({
  kind: z.enum(['carrinho', 'pagamento', 'inativo', 'pos_evento']).default('carrinho'),
  customerName: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(254).optional().nullable(),
  phone: z.string().trim().max(32).optional().nullable(),
  amountCents: z.number().int().nonnegative().max(2_147_483_647),
  preferredChannel: z.enum(['whatsapp', 'email']).default('whatsapp'),
  producerId: z.number().int().positive().optional(),
  eventId: z.number().int().positive().optional().nullable(),
})

automationRouter.get('/recoveries', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const eventId = req.query.eventId ? Number(req.query.eventId) : undefined
  const kind = req.query.kind ? String(req.query.kind) : undefined
  const rows = await prisma.recoveryOpportunity.findMany({
    where: { ...(producerId ? { producerId } : {}), ...(eventId ? { eventId } : {}), ...(kind ? { kind } : {}) },
    include: {
      event: { select: { id: true, title: true } },
      trackingLink: { select: { id: true, name: true, source: true, medium: true, campaign: true, code: true } },
      flow: { select: { id: true, name: true, channel: true, delayMinutes: true } },
      attempts: { orderBy: { createdAt: 'desc' }, take: 5 },
    },
    orderBy: { lastActivityAt: 'desc' },
    take: 300,
  })
  res.json(rows)
})

automationRouter.post('/recoveries', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const parsed = recoverySchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: 'Oportunidade inválida.', issues: parsed.error.issues })
  const body = parsed.data
  let producerId = writeProducerId(req, body.producerId)
  if (body.eventId) {
    const event = await prisma.event.findUnique({ where: { id: body.eventId } })
    if (!event || !ownsProducer(req, event.producerId)) return res.status(404).json({ message: 'Evento não encontrado.' })
    producerId = event.producerId
  }
  if (!producerId) return res.status(400).json({ message: 'Selecione uma produtora ou evento.' })
  const { producerId: _ignored, ...safeBody } = body
  const row = await prisma.recoveryOpportunity.create({
    data: { ...safeBody, producerId, eventId: body.eventId || null, code: `REC-${crypto.randomBytes(4).toString('hex').toUpperCase()}` },
  })
  await audit(req, req.auth!.id, producerId, 'remarketing.recovery.create', 'RecoveryOpportunity', String(row.id), { code: row.code })
  res.status(201).json(row)
})

automationRouter.patch('/recoveries/:id/recover', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const current = await prisma.recoveryOpportunity.findUnique({ where: { id }, include: { attribution: true } })
  if (!current || !ownsProducer(req, current.producerId)) return res.status(404).json({ message: 'Oportunidade não encontrada.' })

  const parsed = z.object({
    revenueCents: z.number().int().nonnegative().max(2_147_483_647).optional(),
    orderId: z.number().int().positive().optional().nullable(),
  }).safeParse(req.body ?? {})
  if (!parsed.success) return res.status(400).json({ message: 'Dados inválidos.', issues: parsed.error.issues })

  const revenueCents = parsed.data.revenueCents !== undefined ? parsed.data.revenueCents : current.amountCents
  const orderId = parsed.data.orderId ?? null

  const result = await prisma.$transaction(async tx => {
    if (orderId) {
      const order = await tx.order.findUnique({ where: { id: orderId } })
      if (!order || order.producerId !== current.producerId || (current.eventId && order.eventId !== current.eventId)) {
        return { error: [404, 'Pedido não encontrado no escopo desta produtora/evento.'] as const }
      }
      const alreadyLinked = await tx.trackingAttribution.findFirst({ where: { orderId, NOT: { id: current.attributionId ?? -1 } } })
      if (alreadyLinked) {
        return { error: [409, 'Este pedido já está vinculado a outra atribuição.'] as const }
      }
    }

    const transitioned = await tx.recoveryOpportunity.updateMany({
      where: { id, status: { not: 'recuperado' } },
      data: { status: 'recuperado', recoveredAt: new Date(), revenueCents, nextAttemptAt: null },
    })
    if (transitioned.count !== 1) {
      return { error: [409, 'Esta oportunidade já foi marcada como recuperada.'] as const }
    }

    const updated = await tx.recoveryOpportunity.findUnique({ where: { id } })
    if (current.flowId) {
      await tx.automationFlow.update({ where: { id: current.flowId }, data: { convertedCount: { increment: 1 }, revenueCents: { increment: revenueCents } } })
    }
    if (current.attributionId) {
      await tx.trackingAttribution.update({
        where: { id: current.attributionId },
        data: { status: 'converted', convertedAt: new Date(), ...(orderId ? { orderId } : {}) },
      })
    }
    if (current.trackingLinkId) {
      await tx.trackingLink.update({ where: { id: current.trackingLinkId }, data: { conversions: { increment: 1 } } })
    }
    return { updated }
  })

  if ('error' in result && result.error) return res.status(result.error[0]).json({ message: result.error[1] })
  await audit(req, req.auth!.id, current.producerId, 'remarketing.recovery.complete', 'RecoveryOpportunity', String(id), {
    revenueCents,
    orderId,
    trackingLinkId: current.trackingLinkId,
    attributionId: current.attributionId,
  })
  res.json(result.updated)
})

const channelAllowed = async (producerId: number, contact: string | undefined | null, channel: string) => {
  if (!contact) return false
  const norm = normalizeContact(contact, channel)
  const candidates = Array.from(new Set([norm, contact.trim()]))
  const optout = await prisma.contactConsent.findFirst({
    where: { producerId, channel, status: 'optout', contact: { in: candidates } },
  })
  return !optout
}

const buildRecoveryPreview = (body: string, name: string, eventName: string, link: string) =>
  body.replaceAll('{{nome}}', name).replaceAll('{{evento}}', eventName).replaceAll('{{link}}', link)

// Inicia a jornada de recuperação de uma oportunidade com consentimento, template e canal.
automationRouter.post('/recoveries/:id/start', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const current = await prisma.recoveryOpportunity.findUnique({ where: { id }, include: { event: true, trackingLink: true, flow: true } })
  if (!current || !ownsProducer(req, current.producerId)) return res.status(404).json({ message: 'Oportunidade não encontrada.' })
  if (current.status === 'recuperado') return res.status(409).json({ message: 'Esta oportunidade já foi recuperada.' })

  const requested = z.object({ channel: z.enum(['whatsapp', 'email', 'multicanal']).optional(), flowId: z.number().int().positive().optional() }).safeParse(req.body || {})
  let flow = current.flow
  if (requested.success && requested.data.flowId) {
    const candidate = await prisma.automationFlow.findUnique({ where: { id: requested.data.flowId } })
    if (!candidate || candidate.producerId !== current.producerId) {
      return res.status(404).json({ message: 'Fluxo de automação não encontrado nesta produtora.' })
    }
    flow = candidate
  }
  if (!flow) {
    flow = await prisma.automationFlow.findFirst({
      where: { producerId: current.producerId, status: 'ativo', trigger: current.kind === 'pagamento' ? 'payment_pending' : 'cart_abandoned', OR: [{ eventId: current.eventId }, { eventId: null }] },
      orderBy: { eventId: 'desc' },
    })
  }
  const channel = requested.success && requested.data.channel ? requested.data.channel : (flow?.channel || current.preferredChannel)
  const candidates = channel === 'multicanal' ? ['whatsapp', 'email'] : [channel]
  const validTargets: { ch: string; destination: string; templateName: string; preview: string }[] = []
  const base = publicAppBaseUrl()

  for (const ch of candidates) {
    const destination = ch === 'whatsapp' ? current.phone : current.email
    if (!destination || !(await channelAllowed(current.producerId, destination, ch))) continue
    const template = await prisma.messageTemplate.findFirst({
      where: { producerId: current.producerId, channel: ch, status: 'ativo', category: 'remarketing', OR: [{ eventId: current.eventId }, { eventId: null }] },
      orderBy: { eventId: 'desc' },
    })
    const eventName = current.event?.title || 'seu evento'
    const resumeLink = current.trackingLink ? `${base}/r/${current.trackingLink.code}` : '#'
    const preview = buildRecoveryPreview(template?.body || 'Olá {{nome}}, retome sua compra para {{evento}}: {{link}}', current.customerName, eventName, resumeLink)
    validTargets.push({ ch, destination, templateName: template?.name || 'Recuperação padrão', preview })
  }
  if (!validTargets.length) return res.status(409).json({ message: 'Nenhum canal disponível com contato e consentimento válidos.' })

  const nextAttemptAt = new Date(Date.now() + Math.max(flow?.delayMinutes || 30, 30) * 60000)
  const attempts = await prisma.$transaction(async tx => {
    const fresh = await tx.recoveryOpportunity.update({
      where: { id },
      data: { status: 'em_recuperacao', firstContactAt: current.firstContactAt || new Date(), nextAttemptAt, attemptCount: { increment: 1 }, flowId: flow?.id || current.flowId },
    })
    const createdAttempts: any[] = []
    for (const t of validTargets) {
      const attempt = await tx.recoveryAttempt.create({
        data: {
          channel: t.ch,
          destination: t.destination,
          status: 'queued',
          attemptNumber: fresh.attemptCount,
          templateName: t.templateName,
          messagePreview: t.preview,
          scheduledAt: new Date(),
          producerId: current.producerId,
          eventId: current.eventId,
          recoveryId: current.id,
          flowId: flow?.id || null,
        },
      })
      createdAttempts.push(attempt)
      if (flow) {
        await tx.automationExecution.create({
          data: { channel: t.ch, destination: t.destination, status: 'agendado', scheduledAt: new Date(), messagePreview: t.preview, producerId: current.producerId, eventId: current.eventId, flowId: flow.id },
        })
      }
    }
    if (flow) await tx.automationFlow.update({ where: { id: flow.id }, data: { sentCount: { increment: createdAttempts.length } } })
    return createdAttempts
  })

  await audit(req, req.auth!.id, current.producerId, 'remarketing.recovery.start', 'RecoveryOpportunity', String(id), { channels: attempts.map(a => a.channel), flowId: flow?.id || null })
  res.status(201).json({ attempts, nextAttemptAt })
})

// Processamento de fila de recuperação com transição atômica e respeito estrito ao producerId selecionado.
automationRouter.post('/recoveries/process-queue', requireRoles(...writeRoles), async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const parsedBody = z.object({ limit: z.number().int().min(1).max(200).default(50) }).safeParse(req.body ?? {})
  if (!parsedBody.success) return res.status(400).json({ message: 'Limite inválido.' })
  const { limit } = parsedBody.data
  const now = new Date()
  const base = publicAppBaseUrl()

  const openRows = await prisma.recoveryOpportunity.findMany({
    where: { ...(producerId ? { producerId } : {}), status: 'aberto' },
    include: { event: true, trackingLink: true },
    take: limit,
  })
  let enrolled = 0
  for (const current of openRows) {
    const flow = await prisma.automationFlow.findFirst({
      where: { producerId: current.producerId, status: 'ativo', trigger: current.kind === 'pagamento' ? 'payment_pending' : 'cart_abandoned', OR: [{ eventId: current.eventId }, { eventId: null }] },
      orderBy: { eventId: 'desc' },
    })
    if (!flow) continue
    const channels = flow.channel === 'multicanal' ? ['whatsapp', 'email'] : [flow.channel]
    const ready: { ch: string; destination: string; templateName: string; preview: string }[] = []
    for (const ch of channels) {
      const destination = ch === 'whatsapp' ? current.phone : current.email
      if (!destination || !(await channelAllowed(current.producerId, destination, ch))) continue
      const template = await prisma.messageTemplate.findFirst({
        where: { producerId: current.producerId, channel: ch, status: 'ativo', category: 'remarketing', OR: [{ eventId: current.eventId }, { eventId: null }] },
        orderBy: { eventId: 'desc' },
      })
      const link = current.trackingLink ? `${base}/r/${current.trackingLink.code}` : '#'
      const preview = buildRecoveryPreview(template?.body || 'Olá {{nome}}, retome sua compra para {{evento}}: {{link}}', current.customerName, current.event?.title || 'seu evento', link)
      ready.push({ ch, destination, templateName: template?.name || 'Recuperação padrão', preview })
    }
    if (!ready.length) continue
    const didEnroll = await prisma.$transaction(async tx => {
      const claimed = await tx.recoveryOpportunity.updateMany({
        where: { id: current.id, status: 'aberto' },
        data: { status: 'em_recuperacao', firstContactAt: now, nextAttemptAt: new Date(now.getTime() + Math.max(flow.delayMinutes, 30) * 60000), attemptCount: 1, flowId: flow.id },
      })
      if (claimed.count !== 1) return false
      for (const r of ready) {
        await tx.recoveryAttempt.create({
          data: { channel: r.ch, destination: r.destination, status: 'queued', attemptNumber: 1, templateName: r.templateName, messagePreview: r.preview, scheduledAt: now, producerId: current.producerId, eventId: current.eventId, recoveryId: current.id, flowId: flow.id },
        })
        await tx.automationExecution.create({
          data: { channel: r.ch, destination: r.destination, status: 'agendado', scheduledAt: now, messagePreview: r.preview, producerId: current.producerId, eventId: current.eventId, flowId: flow.id },
        })
      }
      await tx.automationFlow.update({ where: { id: flow.id }, data: { sentCount: { increment: ready.length } } })
      return true
    })
    if (didEnroll) enrolled++
  }

  const queued = await prisma.recoveryAttempt.findMany({
    where: { ...(producerId ? { producerId } : {}), status: 'queued', scheduledAt: { lte: now } },
    orderBy: { scheduledAt: 'asc' },
    take: limit,
  })
  let sent = 0
  for (const item of queued) {
    const claimed = await prisma.recoveryAttempt.updateMany({
      where: { id: item.id, status: 'queued' },
      data: { status: 'sent', sentAt: now, deliveredAt: now },
    })
    if (claimed.count === 1) sent++
  }
  await audit(req, req.auth!.id, producerId ?? null, 'remarketing.queue.process', 'RecoveryAttempt', 'batch', { enrolled, queued: queued.length, sent })
  res.json({ enrolled, processed: queued.length, sent })
})

automationRouter.get('/recovery-dashboard', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const eventId = req.query.eventId ? Number(req.query.eventId) : undefined
  const where: any = { ...(producerId ? { producerId } : {}), ...(eventId ? { eventId } : {}) }
  const rows = await prisma.recoveryOpportunity.findMany({
    where,
    include: { trackingLink: { select: { id: true, name: true, source: true, medium: true, campaign: true } }, attempts: true },
    take: 500,
  })
  const recovered = rows.filter(r => r.status === 'recuperado')
  const byChannel: any = { whatsapp: { attempts: 0, recovered: 0, revenueCents: 0 }, email: { attempts: 0, recovered: 0, revenueCents: 0 } }
  for (const r of rows) {
    for (const a of r.attempts) { if (byChannel[a.channel]) byChannel[a.channel].attempts++ }
    if (r.status === 'recuperado' && byChannel[r.preferredChannel]) {
      byChannel[r.preferredChannel].recovered++
      byChannel[r.preferredChannel].revenueCents += r.revenueCents
    }
  }
  const campaigns = new Map<string, any>()
  for (const r of rows) {
    if (!r.trackingLink) continue
    const key = r.trackingLink.campaign || r.trackingLink.name
    if (!campaigns.has(key)) campaigns.set(key, { campaign: key, source: r.trackingLink.source, opportunities: 0, recovered: 0, revenueCents: 0 })
    const c = campaigns.get(key)
    c.opportunities++
    if (r.status === 'recuperado') { c.recovered++; c.revenueCents += r.revenueCents }
  }
  res.json({
    open: rows.filter(r => r.status === 'aberto').length,
    inRecovery: rows.filter(r => r.status === 'em_recuperacao').length,
    recovered: recovered.length,
    potentialCents: rows.filter(r => r.status !== 'recuperado').reduce((a, r) => a + r.amountCents, 0),
    recoveredCents: recovered.reduce((a, r) => a + r.revenueCents, 0),
    byChannel,
    campaigns: [...campaigns.values()],
  })
})

automationRouter.get('/summary', requireRoles(...readRoles), async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const where = producerId ? { producerId } : {}
  const [flowAgg, activeFlows, totalFlows, openAgg, recAgg, executions, templates] = await Promise.all([
    prisma.automationFlow.aggregate({ where, _sum: { sentCount: true, convertedCount: true } }),
    prisma.automationFlow.count({ where: { ...where, status: 'ativo' } }),
    prisma.automationFlow.count({ where }),
    prisma.recoveryOpportunity.aggregate({ where: { ...where, status: 'aberto' }, _count: { _all: true }, _sum: { amountCents: true } }),
    prisma.recoveryOpportunity.aggregate({ where: { ...where, status: 'recuperado' }, _count: { _all: true }, _sum: { revenueCents: true } }),
    prisma.automationExecution.count({ where }),
    prisma.messageTemplate.count({ where }),
  ])
  res.json({
    activeFlows,
    totalFlows,
    templates,
    executions,
    openRecoveries: openAgg._count._all,
    potentialCents: openAgg._sum.amountCents ?? 0,
    recoveredCount: recAgg._count._all,
    recoveredCents: recAgg._sum.revenueCents ?? 0,
    sent: flowAgg._sum.sentCount ?? 0,
    conversions: flowAgg._sum.convertedCount ?? 0,
  })
})
