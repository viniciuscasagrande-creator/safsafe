import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { audit } from '../audit.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { ownsProducer, requestedProducerId, writeProducerId } from '../tenant.js'

export const lotsRouter = Router()
lotsRouter.use(requireAuth)

const baseFields = z.object({
  name: z.string().trim().min(1).max(120),
  sector: z.string().trim().max(80).optional().nullable(),
  priceCents: z.number().int().nonnegative().max(2_147_483_647),
  capacity: z.number().int().positive().max(10_000_000),
  status: z.enum(['ativo', 'pausado', 'encerrado', 'esgotado']).optional(),
  startsAt: z.string().datetime().optional().nullable(),
  endsAt: z.string().datetime().optional().nullable(),
  eventId: z.number().int().positive(),
  producerId: z.number().int().positive().optional(),
})

function validateDates(startsAt?: string | null, endsAt?: string | null): string | null {
  if (startsAt && endsAt && new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
    return 'A data de término do lote deve ser posterior à data de início.'
  }
  return null
}

lotsRouter.get('/', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const eventId = req.query.eventId ? Number(req.query.eventId) : undefined
  res.json(await prisma.lot.findMany({
    where: { ...(producerId ? { producerId } : {}), ...(eventId ? { eventId } : {}) },
    include: { event: { select: { id: true, title: true } } },
    orderBy: { id: 'desc' },
    take: 500,
  }))
})

lotsRouter.post('/', async (req: AuthRequest, res) => {
  const p = baseFields.parse(req.body)
  const dateErr = validateDates(p.startsAt, p.endsAt)
  if (dateErr) return res.status(400).json({ message: dateErr })

  const event = await prisma.event.findUnique({ where: { id: p.eventId } })
  const producerId = writeProducerId(req, p.producerId) ?? (event && ownsProducer(req, event.producerId) ? event.producerId : null)
  if (!producerId) return res.status(400).json({ message: 'Produtora obrigatória.' })
  if (!event || event.producerId !== producerId) return res.status(404).json({ message: 'Evento não encontrado.' })

  const { producerId: _ignored, ...safe } = p
  const created = await prisma.lot.create({
    data: {
      ...safe,
      sector: p.sector || null,
      startsAt: p.startsAt ? new Date(p.startsAt) : null,
      endsAt: p.endsAt ? new Date(p.endsAt) : null,
      producerId,
    },
  })
  await audit(req, req.auth!.id, producerId, 'create', 'lot', String(created.id))
  res.status(201).json(created)
})

lotsRouter.put('/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const existing = await prisma.lot.findUnique({ where: { id } })
  if (!existing || !ownsProducer(req, existing.producerId)) return res.status(404).json({ message: 'Lote não encontrado.' })

  // Evento, produtora e `sold` não mudam na edição.
  const p = baseFields.omit({ eventId: true, producerId: true }).partial().parse(req.body)
  const nextStart = p.startsAt !== undefined ? p.startsAt : existing.startsAt?.toISOString() ?? null
  const nextEnd = p.endsAt !== undefined ? p.endsAt : existing.endsAt?.toISOString() ?? null
  const dateErr = validateDates(nextStart, nextEnd)
  if (dateErr) return res.status(400).json({ message: dateErr })

  const outcome = await prisma.$transaction(async tx => {
    const cur = await tx.lot.findUnique({ where: { id } })
    if (!cur) return { error: [404, 'Lote não encontrado.'] as const }
    if (p.capacity !== undefined && p.capacity < cur.sold) {
      return { error: [400, `Já foram vendidos ${cur.sold} ingressos; a quantidade não pode ser menor.`] as const }
    }
    const updated = await tx.lot.update({
      where: { id },
      data: {
        ...p,
        sector: p.sector === undefined ? undefined : p.sector || null,
        startsAt: p.startsAt === undefined ? undefined : p.startsAt ? new Date(p.startsAt) : null,
        endsAt: p.endsAt === undefined ? undefined : p.endsAt ? new Date(p.endsAt) : null,
      },
    })
    return { updated }
  })

  if ('error' in outcome && outcome.error) return res.status(outcome.error[0]).json({ message: outcome.error[1] })
  await audit(req, req.auth!.id, existing.producerId, 'update', 'lot', String(id))
  res.json(outcome.updated)
})

lotsRouter.delete('/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const existing = await prisma.lot.findUnique({ where: { id } })
  if (!existing || !ownsProducer(req, existing.producerId)) return res.status(404).json({ message: 'Lote não encontrado.' })

  const deleted = await prisma.$transaction(async tx => {
    const cur = await tx.lot.findUnique({ where: { id }, include: { _count: { select: { tickets: true } } } })
    if (!cur || cur.sold > 0 || cur._count.tickets > 0) return false
    await tx.lot.delete({ where: { id } })
    return true
  })
  if (!deleted) return res.status(409).json({ message: 'Lote com vendas não pode ser excluído. Encerre-o em vez disso.' })
  await audit(req, req.auth!.id, existing.producerId, 'delete', 'lot', String(id))
  res.status(204).end()
})
