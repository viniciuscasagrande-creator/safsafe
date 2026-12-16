import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { globalAdmin } from '../auth.js'
import { audit } from '../audit.js'
import { forgetProducerUsers, requireAuth, requireRoles, type AuthRequest } from '../middleware/auth.js'

export const producersRouter = Router()
producersRouter.use(requireAuth)

const includeCounts = { _count: { select: { events: true, users: true } } } as const

producersRouter.get('/', async (req: AuthRequest, res) => {
  if (globalAdmin(req.auth!.role)) {
    return res.json(await prisma.producer.findMany({ include: includeCounts, orderBy: { name: 'asc' } }))
  }
  const p = req.auth!.producerId
    ? await prisma.producer.findMany({ where: { id: req.auth!.producerId }, include: includeCounts })
    : []
  res.json(p)
})

producersRouter.post('/', requireRoles('admin-master', 'admin'), async (req: AuthRequest, res) => {
  const p = z.object({
    name: z.string().trim().min(2, 'informe o nome').max(120),
    document: z.string().trim().min(5, 'documento muito curto').max(32),
  }).parse(req.body)
  const created = await prisma.producer.create({ data: p, include: includeCounts })
  await audit(req, req.auth!.id, created.id, 'create', 'producer', String(created.id))
  res.status(201).json(created)
})

producersRouter.patch('/:id/status', requireRoles('admin-master', 'admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const { status } = z.object({ status: z.enum(['ativo', 'inativo']) }).parse(req.body)
  const p = await prisma.$transaction(async tx => {
    const updated = await tx.producer.update({ where: { id }, data: { status }, include: includeCounts })
    if (status === 'inativo') {
      await tx.user.updateMany({ where: { producerId: id }, data: { sessionsRevokedAt: new Date() } })
    }
    return updated
  })
  forgetProducerUsers(id)
  await audit(req, req.auth!.id, id, 'status', 'producer', String(id), { status })
  res.json(p)
})

producersRouter.patch('/:id', requireRoles('admin-master', 'admin'), async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const p = z.object({
    name: z.string().trim().min(2, 'informe o nome').max(120).optional(),
    document: z.string().trim().min(5, 'documento muito curto').max(32).optional(),
  }).refine(v => v.name !== undefined || v.document !== undefined, 'informe ao menos um campo para atualizar').parse(req.body)
  const row = await prisma.producer.update({ where: { id }, data: p, include: includeCounts })
  await audit(req, req.auth!.id, id, 'update', 'producer', String(id), p)
  res.json(row)
})
