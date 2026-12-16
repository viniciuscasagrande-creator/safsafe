import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { audit } from '../audit.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { requestedProducerId, writeProducerId } from '../tenant.js'

export const checkinsRouter = Router()
checkinsRouter.use(requireAuth)

const input = z.object({
  eventId: z.number().int().positive(),
  participantId: z.number().int().positive().optional(),
  ticketId: z.number().int().positive().optional(),
  gate: z.string().trim().max(80).optional(),
  method: z.enum(['qr', 'facial', 'manual', 'lista']).optional(),
  operatorName: z.string().trim().max(120).optional(),
  producerId: z.number().int().positive().optional(),
}).refine(v => Boolean(v.participantId || v.ticketId), { message: 'Informe participante ou ingresso.' })

checkinsRouter.get('/', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const eventId = req.query.eventId ? Number(req.query.eventId) : undefined
  res.json(await prisma.checkIn.findMany({
    where: { ...(producerId ? { producerId } : {}), ...(eventId ? { eventId } : {}) },
    include: { participant: { select: { id: true, name: true } }, ticket: { select: { id: true, code: true } }, event: { select: { id: true, title: true } } },
    orderBy: { checkedAt: 'desc' },
    take: 500,
  }))
})

checkinsRouter.post('/', async (req: AuthRequest, res) => {
  const p = input.parse(req.body)
  const event = await prisma.event.findUnique({ where: { id: p.eventId } })
  const producerId = writeProducerId(req, p.producerId) ?? (event && req.auth && (req.auth.role === 'admin-master' || req.auth.role === 'admin') ? event.producerId : null)
  if (!producerId) return res.status(400).json({ message: 'Produtora obrigatória.' })
  if (!event || event.producerId !== producerId) return res.status(404).json({ message: 'Evento não encontrado.' })

  const outcome = await prisma.$transaction(async tx => {
    if (p.participantId) {
      const participant = await tx.participant.findUnique({ where: { id: p.participantId } })
      if (!participant || participant.producerId !== producerId || participant.eventId !== p.eventId) {
        return { error: [404, 'Participante não encontrado neste evento.'] as const }
      }
      if (!p.ticketId) {
        const already = await tx.checkIn.findFirst({ where: { eventId: p.eventId, participantId: p.participantId, status: 'presente' } })
        if (already) return { error: [409, 'Participante já realizou check-in neste evento.'] as const }
      }
    }

    if (p.ticketId) {
      const ticket = await tx.ticket.findUnique({ where: { id: p.ticketId } })
      if (!ticket || ticket.producerId !== producerId || ticket.eventId !== p.eventId) {
        return { error: [404, 'Ingresso inválido para este evento.'] as const }
      }
      if (p.participantId && ticket.participantId && ticket.participantId !== p.participantId) {
        return { error: [400, 'Este ingresso pertence a outro participante.'] as const }
      }
      if (ticket.status !== 'valido') {
        return { error: [409, ticket.status === 'utilizado' ? 'Ingresso já utilizado.' : `Ingresso com status "${ticket.status}" não pode entrar.`] as const }
      }
      // Transição atômica impede check-in simultâneo em duas portarias.
      const claimed = await tx.ticket.updateMany({
        where: { id: p.ticketId, status: 'valido' },
        data: { status: 'utilizado' },
      })
      if (claimed.count !== 1) return { error: [409, 'Ingresso já utilizado.'] as const }
    }

    const created = await tx.checkIn.create({
      data: {
        eventId: p.eventId,
        participantId: p.participantId,
        ticketId: p.ticketId,
        gate: p.gate,
        method: p.method ?? 'manual',
        operatorName: p.operatorName || req.auth!.name,
        producerId,
      },
      include: { participant: { select: { id: true, name: true } }, ticket: { select: { id: true, code: true } } },
    })
    return { created }
  })

  if ('error' in outcome && outcome.error) return res.status(outcome.error[0]).json({ message: outcome.error[1] })
  await audit(req, req.auth!.id, producerId, 'checkin', 'event', String(p.eventId), { participantId: p.participantId, ticketId: p.ticketId })
  res.status(201).json(outcome.created)
})
