import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { audit } from '../audit.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { ownsProducer, requestedProducerId, writeProducerId } from '../tenant.js'

export const participantsRouter = Router()
participantsRouter.use(requireAuth)

const createInput = z.object({
  name: z.string().trim().min(2).max(160),
  email: z.string().trim().email().max(254).optional(),
  document: z.string().trim().max(32).optional(),
  phone: z.string().trim().max(32).optional(),
  facialStatus: z.enum(['aprovado', 'pendente', 'rejeitado', 'revisao']).optional(),
  eventId: z.number().int().positive(),
  producerId: z.number().int().positive().optional(),
})

// Nunca permitir trocar producerId ou mover participante para evento de outra produtora via PUT.
const updateInput = createInput.omit({ producerId: true, eventId: true }).partial()

participantsRouter.get('/', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const eventId = req.query.eventId ? Number(req.query.eventId) : undefined
  res.json(await prisma.participant.findMany({
    where: { ...(producerId ? { producerId } : {}), ...(eventId ? { eventId } : {}) },
    include: {
      event: { select: { id: true, title: true } },
      tickets: { select: { id: true, code: true, status: true } },
      checkIns: { orderBy: { checkedAt: 'desc' }, take: 1 },
    },
    orderBy: { name: 'asc' },
    take: 500,
  }))
})

participantsRouter.post('/', async (req: AuthRequest, res) => {
  const p = createInput.parse(req.body)
  const producerId = writeProducerId(req, p.producerId)
  if (!producerId) return res.status(400).json({ message: 'Produtora obrigatória.' })
  const event = await prisma.event.findUnique({ where: { id: p.eventId } })
  if (!event || event.producerId !== producerId) return res.status(404).json({ message: 'Evento não encontrado.' })

  const { producerId: _ignored, ...safeData } = p
  const created = await prisma.participant.create({ data: { ...safeData, producerId } })
  await audit(req, req.auth!.id, producerId, 'create', 'participant', String(created.id))
  res.status(201).json(created)
})

participantsRouter.put('/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const existing = await prisma.participant.findUnique({ where: { id } })
  if (!existing || !ownsProducer(req, existing.producerId)) return res.status(404).json({ message: 'Participante não encontrado.' })

  const p = updateInput.parse(req.body)
  const updated = await prisma.participant.update({ where: { id }, data: p })
  await audit(req, req.auth!.id, existing.producerId, 'update', 'participant', String(id))
  res.json(updated)
})
