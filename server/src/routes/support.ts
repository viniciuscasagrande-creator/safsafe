import { Router } from 'express'
import crypto from 'node:crypto'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { tenantProducerId, tenantWhere } from '../tenant.js'
import { audit } from '../audit.js'

export const supportRouter = Router()
supportRouter.use(requireAuth)

const ticketSchema = z.object({
  subject: z.string().trim().min(3).max(200),
  description: z.string().trim().min(3).max(4000),
  category: z.enum(['incidente', 'requisicao', 'problema', 'duvida', 'financeiro', 'acesso', 'ingresso', 'outros']).default('incidente'),
  impact: z.enum(['baixo', 'medio', 'alto', 'critico']).default('medio'),
  urgency: z.enum(['baixa', 'media', 'alta', 'critica']).default('media'),
  channel: z.enum(['portal', 'whatsapp', 'email', 'telefone', 'pdv', 'presencial']).default('portal'),
  eventId: z.number().int().positive().nullable().optional(),
  requesterName: z.string().trim().min(2).max(120),
  requesterEmail: z.string().trim().email().max(254).optional().or(z.literal('')),
  requesterPhone: z.string().trim().max(32).optional(),
  assignedTo: z.string().trim().max(120).optional(),
})

const patchTicketSchema = z.object({
  status: z.enum(['aberto', 'em-atendimento', 'em_andamento', 'aguardando_cliente', 'resolvido', 'fechado']).optional(),
  assignedTo: z.string().trim().max(120).nullable().optional(),
  priority: z.enum(['P1', 'P2', 'P3', 'P4']).optional(),
  category: z.enum(['incidente', 'requisicao', 'problema', 'duvida', 'financeiro', 'acesso', 'ingresso', 'outros']).optional(),
})

function computePriority(impact: string, urgency: string) {
  const score: Record<string, number> = { baixo: 1, baixa: 1, medio: 2, media: 2, alto: 3, alta: 3, critico: 4, critica: 4 }
  const s = (score[impact] || 2) + (score[urgency] || 2)
  return s >= 7 ? 'P1' : s >= 5 ? 'P2' : s >= 3 ? 'P3' : 'P4'
}

function defaultSla(prio: string) {
  return prio === 'P1' ? { response: 15, resolution: 240 } : prio === 'P2' ? { response: 30, resolution: 480 } : prio === 'P3' ? { response: 120, resolution: 1440 } : { response: 240, resolution: 2880 }
}

async function resolveSla(producerId: number, prio: string) {
  const policy = await prisma.slaPolicy.findFirst({ where: { producerId, priority: prio, active: true } })
  if (policy) return { response: policy.responseMinutes, resolution: policy.resolutionMinutes }
  return defaultSla(prio)
}

supportRouter.get('/tickets', async (req: AuthRequest, res) => {
  const where = tenantWhere(req.auth!, req.query.producerId)
  const rows = await prisma.serviceTicket.findMany({ where, orderBy: { createdAt: 'desc' }, take: 200 })
  res.json(rows)
})

supportRouter.get('/tickets/:id/messages', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const where = tenantWhere(req.auth!, req.query.producerId)
  const ticket = await prisma.serviceTicket.findFirst({ where: { id, ...where } })
  if (!ticket) return res.status(404).json({ message: 'Chamado não encontrado.' })
  const msgs = await prisma.ticketMessage.findMany({ where: { ticketId: id }, orderBy: { createdAt: 'asc' }, take: 200 })
  res.json(msgs)
})

supportRouter.post('/tickets', async (req: AuthRequest, res) => {
  const parsed = ticketSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: 'Dados inválidos.', issues: parsed.error.flatten() })
  const producerId = tenantProducerId(req.auth!, req.body?.producerId)
  if (!producerId) return res.status(400).json({ message: 'Selecione uma produtora.' })

  if (parsed.data.eventId) {
    const ev = await prisma.event.findUnique({ where: { id: parsed.data.eventId } })
    if (!ev || ev.producerId !== producerId) return res.status(404).json({ message: 'Evento não encontrado nesta produtora.' })
  }

  const p = computePriority(parsed.data.impact, parsed.data.urgency)
  const limits = await resolveSla(producerId, p)
  const now = Date.now()
  const code = `SAC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`

  const row = await prisma.serviceTicket.create({
    data: {
      ...parsed.data,
      requesterEmail: parsed.data.requesterEmail || null,
      requesterPhone: parsed.data.requesterPhone || null,
      assignedTo: parsed.data.assignedTo || null,
      eventId: parsed.data.eventId || null,
      producerId,
      code,
      priority: p,
      status: 'aberto',
      responseDueAt: new Date(now + limits.response * 60000),
      resolutionDueAt: new Date(now + limits.resolution * 60000),
    },
  })
  await audit(req, req.auth!.id, producerId, 'sac.ticket.create', 'ServiceTicket', String(row.id), { code: row.code, priority: row.priority })
  res.status(201).json(row)
})

supportRouter.patch('/tickets/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const where = tenantWhere(req.auth!, req.body?.producerId)
  const exists = await prisma.serviceTicket.findFirst({ where: { id, ...where } })
  if (!exists) return res.status(404).json({ message: 'Chamado não encontrado.' })

  const parsed = patchTicketSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: 'Alteração inválida.', issues: parsed.error.issues })

  const data: Record<string, unknown> = { ...parsed.data }
  const now = new Date()

  if (parsed.data.priority && parsed.data.priority !== exists.priority) {
    const limits = await resolveSla(exists.producerId, parsed.data.priority)
    data.responseDueAt = new Date(exists.createdAt.getTime() + limits.response * 60000)
    data.resolutionDueAt = new Date(exists.createdAt.getTime() + limits.resolution * 60000)
  }

  if (parsed.data.status === 'resolvido') {
    data.resolvedAt = now
    data.closedAt = null
    const due = (data.resolutionDueAt as Date | undefined) ?? exists.resolutionDueAt
    if (now > due) data.slaBreached = true
  } else if (parsed.data.status === 'fechado') {
    data.closedAt = now
    if (!exists.resolvedAt) data.resolvedAt = now
  } else if (parsed.data.status && ['aberto', 'em-atendimento', 'em_andamento', 'aguardando_cliente'].includes(parsed.data.status)) {
    data.resolvedAt = null
    data.closedAt = null
  }

  const row = await prisma.serviceTicket.update({ where: { id }, data })
  await audit(req, req.auth!.id, exists.producerId, 'sac.ticket.update', 'ServiceTicket', String(id), parsed.data)
  res.json(row)
})

supportRouter.post('/tickets/:id/messages', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const parsed = z.object({
    body: z.string().trim().min(1).max(4000),
    channel: z.enum(['interno', 'portal', 'whatsapp', 'email']).default('interno'),
    internal: z.boolean().default(false),
  }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: 'Mensagem inválida.' })

  const where = tenantWhere(req.auth!, req.body?.producerId)
  const ticket = await prisma.serviceTicket.findFirst({ where: { id, ...where } })
  if (!ticket) return res.status(404).json({ message: 'Chamado não encontrado.' })

  const now = new Date()
  const msg = await prisma.$transaction(async tx => {
    const created = await tx.ticketMessage.create({
      data: {
        author: req.auth!.name,
        body: parsed.data.body,
        channel: parsed.data.channel,
        internal: parsed.data.internal,
        ticketId: id,
        producerId: ticket.producerId,
      },
    })
    if (!parsed.data.internal && !ticket.firstResponseAt) {
      await tx.serviceTicket.update({
        where: { id },
        data: {
          firstResponseAt: now,
          ...(now > ticket.responseDueAt ? { slaBreached: true } : {}),
        },
      })
    }
    return created
  })
  await audit(req, req.auth!.id, ticket.producerId, 'sac.ticket.message', 'TicketMessage', String(msg.id), { ticketId: id, internal: parsed.data.internal })
  res.status(201).json(msg)
})

supportRouter.get('/summary', async (req: AuthRequest, res) => {
  const where = tenantWhere(req.auth!, req.query.producerId)
  const rows = await prisma.serviceTicket.findMany({
    where,
    select: { status: true, priority: true, resolutionDueAt: true, resolvedAt: true, slaBreached: true },
  })
  const now = Date.now()
  const open = rows.filter(x => !['resolvido', 'fechado'].includes(x.status))
  const breached = rows.filter(x => {
    if (x.slaBreached) return true
    if (x.resolvedAt) return x.resolvedAt.getTime() > x.resolutionDueAt.getTime()
    return x.resolutionDueAt.getTime() < now
  })
  res.json({
    total: rows.length,
    open: open.length,
    p1: open.filter(x => x.priority === 'P1').length,
    overdue: open.filter(x => x.resolutionDueAt.getTime() < now).length,
    resolved: rows.filter(x => x.status === 'resolvido' || x.status === 'fechado').length,
    slaCompliance: rows.length ? Math.round(((rows.length - breached.length) / rows.length) * 100) : 100,
  })
})

supportRouter.get('/sla-policies', async (req: AuthRequest, res) => {
  const where = tenantWhere(req.auth!, req.query.producerId)
  res.json(await prisma.slaPolicy.findMany({ where, orderBy: { priority: 'asc' } }))
})

supportRouter.get('/integrations', async (req: AuthRequest, res) => {
  const where = tenantWhere(req.auth!, req.query.producerId)
  res.json(await prisma.supportIntegration.findMany({ where, orderBy: { name: 'asc' } }))
})
