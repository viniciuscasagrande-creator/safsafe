import { Router } from 'express'
import { prisma } from '../prisma.js'
import { tenantWhere } from '../tenant.js'
import { requireAuth, requireRoles, type AuthRequest } from '../middleware/auth.js'

export const auditRouter = Router()
auditRouter.use(requireAuth)

// Auditoria é informação sensível: só administradores globais e o admin da produtora.
auditRouter.get('/', requireRoles('admin-master', 'admin', 'producer-admin'), async (req: AuthRequest, res) => {
  const where = tenantWhere(req.auth!, req.query.producerId)
  const rawLimit = Math.trunc(Number(req.query.limit) || 300)
  const take = Math.min(Math.max(Number.isFinite(rawLimit) ? rawLimit : 300, 1), 1000)
  res.json(await prisma.auditLog.findMany({
    where,
    include: { user: { select: { name: true, email: true } }, producer: { select: { name: true } } },
    orderBy: { createdAt: 'desc' },
    take,
  }))
})
