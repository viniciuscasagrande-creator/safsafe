import { Router } from 'express'
import crypto from 'node:crypto'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { audit } from '../audit.js'
import { globalAdmin } from '../auth.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { ownsProducer, requestedProducerId, writeProducerId } from '../tenant.js'
import { maskAccount } from './financeRecords.js'

export const financeOperationsRouter = Router()
financeOperationsRouter.use(requireAuth)

// Serialização por produtora para operações sensíveis de saldo (repasses, estornos, cancelamento PDV).
const producerLocks = new Map<number, Promise<void>>()

export async function withProducerLock<T>(producerId: number, fn: () => Promise<T>): Promise<T> {
  const prev = producerLocks.get(producerId) ?? Promise.resolve()
  let release!: () => void
  const next = new Promise<void>(resolve => { release = resolve })
  const tail = prev.then(() => next)
  producerLocks.set(producerId, tail)
  await prev
  try {
    return await fn()
  } finally {
    release()
    if (producerLocks.get(producerId) === tail) producerLocks.delete(producerId)
  }
}

/** Saldo disponível = entradas liquidadas − saídas liquidadas − saídas pendentes (repasses já pedidos). */
export async function balanceOf(producerId?: number, client: Pick<typeof prisma, 'financialTransaction'> = prisma) {
  const groups = await client.financialTransaction.groupBy({
    by: ['type', 'status'],
    where: { ...(producerId ? { producerId } : {}), status: { in: ['liquidado', 'pendente'] } },
    _sum: { amountCents: true },
  })
  const sum = (type: string, status: string) =>
    groups.find(g => g.type === type && g.status === status)?._sum.amountCents ?? 0
  const entries = sum('entrada', 'liquidado')
  const exits = sum('saida', 'liquidado')
  const pending = sum('saida', 'pendente')
  return { entriesCents: entries, exitsCents: exits, pendingCents: pending, balanceCents: entries - exits - pending }
}

financeOperationsRouter.get('/transactions', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const eventId = req.query.eventId ? Number(req.query.eventId) : undefined
  const type = typeof req.query.type === 'string' ? req.query.type : undefined
  res.json(await prisma.financialTransaction.findMany({
    where: { ...(producerId ? { producerId } : {}), ...(eventId ? { eventId } : {}), ...(type ? { type } : {}) },
    include: { event: { select: { id: true, title: true } }, order: { select: { id: true, code: true } }, payout: { select: { id: true, code: true } } },
    orderBy: { occurredAt: 'desc' },
    take: 1000,
  }))
})

financeOperationsRouter.get('/balance', async (req: AuthRequest, res) => {
  res.json(await balanceOf(requestedProducerId(req)))
})

financeOperationsRouter.get('/payouts', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  res.json(await prisma.payout.findMany({
    where: producerId ? { producerId } : undefined,
    include: { producer: { select: { name: true } } },
    orderBy: { requestedAt: 'desc' },
    take: 500,
  }))
})

financeOperationsRouter.post('/payouts', async (req: AuthRequest, res) => {
  const p = z.object({
    amountCents: z.number().int().positive('informe um valor').max(2_147_483_647),
    bankAccount: z.string().trim().min(3, 'informe a conta de destino').max(200).optional(),
    bankAccountId: z.number().int().positive().optional(),
    notes: z.string().trim().max(500).optional(),
    producerId: z.number().int().positive().optional(),
  }).refine(v => Boolean(v.bankAccountId || v.bankAccount), { message: 'Informe uma conta bancária de destino.' }).parse(req.body)

  const producerId = writeProducerId(req, p.producerId)
  if (!producerId) return res.status(400).json({ message: 'Escolha a produtora do repasse.' })

  // Conta cadastrada: precisa ser da produtora e estar ativa; o texto da conta vem do cadastro.
  let bankLabel = p.bankAccount
  if (p.bankAccountId) {
    const acc = await prisma.bankAccount.findUnique({ where: { id: p.bankAccountId } })
    if (!acc || acc.producerId !== producerId || acc.status !== 'ativa') {
      return res.status(400).json({ message: 'Conta bancária inválida para esta produtora.' })
    }
    bankLabel = maskAccount(acc)
  }

  const code = `REP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`

  // Serialização por produtora + transação impede saque duplo / saldo negativo.
  const payout = await withProducerLock(producerId, () =>
    prisma.$transaction(async tx => {
      const bal = await balanceOf(producerId, tx)
      if (p.amountCents > bal.balanceCents) return null
      const created = await tx.payout.create({
        data: { code, amountCents: p.amountCents, bankAccount: bankLabel, bankAccountId: p.bankAccountId, notes: p.notes, producerId },
      })
      await tx.financialTransaction.create({
        data: {
          code: `FIN-${code}`,
          type: 'saida',
          category: 'repasse',
          description: `Repasse ${code}`,
          amountCents: p.amountCents,
          status: 'pendente',
          producerId,
          payoutId: created.id,
        },
      })
      return created
    }),
  )

  if (!payout) return res.status(400).json({ message: 'Saldo disponível insuficiente para este repasse.' })
  await audit(req, req.auth!.id, producerId, 'create', 'payout', String(payout.id), { valor: p.amountCents / 100 })
  res.status(201).json(payout)
})

// Ciclo do repasse: solicitado → aprovado → pago. A plataforma aprova/paga/recusa; a produtora só cancela o próprio pedido ainda não aprovado.
const FLOW: Record<string, string[]> = { solicitado: ['aprovado', 'rejeitado', 'cancelado'], aprovado: ['pago', 'rejeitado'] }

financeOperationsRouter.patch('/payouts/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const { status, notes } = z.object({
    status: z.enum(['aprovado', 'pago', 'rejeitado', 'cancelado']),
    notes: z.string().trim().max(500).optional(),
  }).parse(req.body)

  const initial = await prisma.payout.findUnique({ where: { id } })
  if (!initial || !ownsProducer(req, initial.producerId)) return res.status(404).json({ message: 'Repasse não encontrado.' })
  const platform = globalAdmin(req.auth!.role)
  if (status !== 'cancelado' && !platform) {
    return res.status(403).json({ message: 'Somente a plataforma aprova, paga ou recusa repasses.' })
  }

  const txStatus = status === 'pago' ? 'liquidado' : status === 'aprovado' ? 'pendente' : 'cancelado'

  const outcome = await withProducerLock(initial.producerId, () =>
    prisma.$transaction(async tx => {
      const current = await tx.payout.findUnique({ where: { id } })
      if (!current) return { error: [404, 'Repasse não encontrado.'] as const }
      if (!(FLOW[current.status] ?? []).includes(status)) {
        return { error: [409, `Um repasse "${current.status}" não pode passar para "${status}".`] as const }
      }
      const claimed = await tx.payout.updateMany({
        where: { id, status: current.status },
        data: { status, ...(status === 'pago' ? { paidAt: new Date() } : {}), ...(notes ? { notes } : {}) },
      })
      if (claimed.count !== 1) {
        return { error: [409, 'O status deste repasse foi alterado simultaneamente. Atualize a página.'] as const }
      }
      // Pago: o lançamento passa a ter a data do pagamento (é ela que aparece no extrato do banco).
      await tx.financialTransaction.updateMany({
        where: { payoutId: id },
        data: { status: txStatus, ...(status === 'pago' ? { occurredAt: new Date() } : {}) },
      })
      const updated = await tx.payout.findUnique({ where: { id } })
      return { updated, fromStatus: current.status }
    }),
  )

  if ('error' in outcome && outcome.error) return res.status(outcome.error[0]).json({ message: outcome.error[1] })
  await audit(req, req.auth!.id, initial.producerId, `payout.${status}`, 'payout', String(id), { de: outcome.fromStatus, para: status })
  res.json(outcome.updated)
})
