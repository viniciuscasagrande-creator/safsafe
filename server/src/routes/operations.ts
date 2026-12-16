import { Router } from 'express'
import { prisma } from '../prisma.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { allowed, loadOverrides } from '../permissions.js'
import { requestedProducerId } from '../tenant.js'
import { balanceOf } from './financeOperations.js'

export const operationsRouter = Router()
operationsRouter.use(requireAuth)

operationsRouter.get('/summary', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const scope = producerId ? { producerId } : {}
  await loadOverrides()
  const canSeeFinance = allowed(req.auth!.role, 'finance', 'view')

  const [events, lots, orders, tickets, participants, checkins, terminals, payouts, bal] = await Promise.all([
    prisma.event.count({ where: scope }),
    prisma.lot.count({ where: scope }),
    prisma.order.count({ where: scope }),
    prisma.ticket.count({ where: scope }),
    prisma.participant.count({ where: scope }),
    prisma.checkIn.count({ where: scope }),
    prisma.posTerminal.count({ where: scope }),
    canSeeFinance ? prisma.payout.count({ where: scope }) : Promise.resolve(null),
    canSeeFinance ? balanceOf(producerId) : Promise.resolve(null),
  ])

  res.json({
    events,
    lots,
    orders,
    tickets,
    participants,
    checkins,
    terminals,
    payouts,
    balanceCents: bal ? bal.balanceCents : null,
  })
})
