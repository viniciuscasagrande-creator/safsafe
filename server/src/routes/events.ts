import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { globalAdmin } from '../auth.js'
import { audit } from '../audit.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { ownsProducer, requestedProducerId } from '../tenant.js'

export const eventsRouter = Router()
eventsRouter.use(requireAuth)

const createShape = z.object({
  code: z.string().trim().min(1).max(32),
  title: z.string().trim().min(2).max(160),
  venue: z.string().trim().max(160),
  city: z.string().trim().max(120),
  date: z.string().trim().min(1).max(64),
  endDate: z.string().trim().max(64).optional(),
  available: z.number().int().nonnegative().max(10_000_000).optional(),
  cover: z.string().trim().max(240).optional(),
  badge: z.string().trim().max(80).optional(),
  status: z.enum(['ativo', 'rascunho', 'encerrado', 'cancelado', 'pausado']).optional(),
  description: z.string().trim().max(4000).optional(),
  category: z.string().trim().max(80).optional(),
  visibility: z.enum(['publico', 'privado', 'oculto']).optional(),
  producerId: z.number().int().positive().optional(),
})

// Campos computados (totalCents, sales, courtesy, occupancy) e `producerId` nunca são alteráveis via PUT.
const updateShape = createShape.omit({ producerId: true }).partial()

eventsRouter.get('/', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  res.json(await prisma.event.findMany({
    where: producerId ? { producerId } : undefined,
    include: { producer: { select: { name: true } } },
    orderBy: { id: 'desc' },
    take: 500,
  }))
})

eventsRouter.get('/code/:code', async (req: AuthRequest, res) => {
  const event = await prisma.event.findFirst({
    where: { code: String(req.params.code) },
    include: { producer: { select: { id: true, name: true } } },
  })
  if (!event || !ownsProducer(req, event.producerId)) return res.status(404).json({ message: 'Evento não encontrado.' })
  res.json(event)
})

eventsRouter.get('/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const event = await prisma.event.findUnique({
    where: { id },
    include: { producer: { select: { id: true, name: true } } },
  })
  if (!event || !ownsProducer(req, event.producerId)) return res.status(404).json({ message: 'Evento não encontrado.' })
  res.json(event)
})

eventsRouter.post('/', async (req: AuthRequest, res) => {
  const p = createShape.parse(req.body)
  const producerId = globalAdmin(req.auth!.role) ? p.producerId : req.auth!.producerId
  if (!producerId) return res.status(400).json({ message: 'Produtora obrigatória.' })
  const prod = await prisma.producer.findUnique({ where: { id: producerId } })
  if (!prod || prod.status !== 'ativo') return res.status(400).json({ message: 'Produtora inválida ou inativa.' })

  const { producerId: _ignored, ...safeData } = p
  const created = await prisma.event.create({
    data: { ...safeData, producerId },
    include: { producer: { select: { name: true } } },
  })
  await audit(req, req.auth!.id, producerId, 'create', 'event', String(created.id), { code: created.code, title: created.title })
  res.status(201).json(created)
})

eventsRouter.put('/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const existing = await prisma.event.findUnique({ where: { id } })
  if (!existing || !ownsProducer(req, existing.producerId)) return res.status(404).json({ message: 'Evento não encontrado.' })

  const p = updateShape.parse(req.body)
  const updated = await prisma.event.update({
    where: { id },
    data: p,
    include: { producer: { select: { name: true } } },
  })
  await audit(req, req.auth!.id, existing.producerId, 'update', 'event', String(id))
  res.json(updated)
})
