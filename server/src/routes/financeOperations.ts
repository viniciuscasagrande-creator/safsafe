import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { audit } from '../audit.js'
import { globalAdmin } from '../auth.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { ownsProducer, requestedProducerId, writeProducerId } from '../tenant.js'
import { maskAccount } from './financeRecords.js'

export const financeOperationsRouter = Router(); financeOperationsRouter.use(requireAuth)

/** Saldo disponível = entradas liquidadas − saídas liquidadas − saídas pendentes (repasses já pedidos). */
async function balanceOf(producerId?: number) {
  const rows = await prisma.financialTransaction.findMany({
    where: { ...(producerId ? { producerId } : {}), status: { in: ['liquidado', 'pendente'] } },
    select: { type: true, amountCents: true, status: true },
  })
  const sum = (f: (r: typeof rows[number]) => boolean) => rows.filter(f).reduce((a, r) => a + r.amountCents, 0)
  const entries = sum(r => r.type === 'entrada' && r.status === 'liquidado')
  const exits = sum(r => r.type === 'saida' && r.status === 'liquidado')
  const pending = sum(r => r.type === 'saida' && r.status === 'pendente')
  return { entriesCents: entries, exitsCents: exits, pendingCents: pending, balanceCents: entries - exits - pending }
}

financeOperationsRouter.get('/transactions', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req), eventId = req.query.eventId ? Number(req.query.eventId) : undefined, type = typeof req.query.type === 'string' ? req.query.type : undefined
  res.json(await prisma.financialTransaction.findMany({ where: { ...(producerId ? { producerId } : {}), ...(eventId ? { eventId } : {}), ...(type ? { type } : {}) }, include: { event: { select: { id: true, title: true } }, order: { select: { id: true, code: true } }, payout: { select: { id: true, code: true } } }, orderBy: { occurredAt: 'desc' } }))
})

financeOperationsRouter.get('/balance', async (req: AuthRequest, res) => { res.json(await balanceOf(requestedProducerId(req))) })

financeOperationsRouter.get('/payouts', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  res.json(await prisma.payout.findMany({ where: producerId ? { producerId } : undefined, include: { producer: { select: { name: true } } }, orderBy: { requestedAt: 'desc' } }))
})

financeOperationsRouter.post('/payouts', async (req: AuthRequest, res) => {
  const p = z.object({ amountCents: z.number().int().positive('informe um valor'), bankAccount: z.string().trim().min(3, 'informe a conta de destino').optional(), bankAccountId: z.number().int().positive().optional(), notes: z.string().trim().max(500).optional(), producerId: z.number().int().positive().optional() }).parse(req.body)
  const producerId = writeProducerId(req, p.producerId)
  if (!producerId) return res.status(400).json({ message: 'Escolha a produtora do repasse.' })
  // Conta cadastrada: precisa ser da produtora e estar ativa; o texto da conta vem do cadastro.
  let bankLabel = p.bankAccount
  if (p.bankAccountId) {
    const acc = await prisma.bankAccount.findUnique({ where: { id: p.bankAccountId } })
    if (!acc || acc.producerId !== producerId || acc.status !== 'ativa') return res.status(400).json({ message: 'Conta bancária inválida para esta produtora.' })
    bankLabel = maskAccount(acc)
  }
  const code = `REP-${Date.now().toString(36).toUpperCase()}`
  // Checagem de saldo dentro da transação: dois pedidos simultâneos não passam do saldo.
  const payout = await prisma.$transaction(async tx => {
    const rows = await tx.financialTransaction.findMany({ where: { producerId, status: { in: ['liquidado', 'pendente'] } }, select: { type: true, amountCents: true, status: true } })
    // Mesma regra do saldo exibido: despesas da produtora não consomem o saldo de repasse.
    const available = rows.reduce((a, r) => a + (r.type === 'entrada' ? (r.status === 'liquidado' ? r.amountCents : 0) : r.type === 'saida' ? -r.amountCents : 0), 0)
    if (p.amountCents > available) return null
    const created = await tx.payout.create({ data: { code, amountCents: p.amountCents, bankAccount: bankLabel, bankAccountId: p.bankAccountId, notes: p.notes, producerId } })
    await tx.financialTransaction.create({ data: { code: `FIN-${code}`, type: 'saida', category: 'repasse', description: `Repasse ${code}`, amountCents: p.amountCents, status: 'pendente', producerId, payoutId: created.id } })
    return created
  })
  if (!payout) return res.status(400).json({ message: 'Saldo disponível insuficiente para este repasse.' })
  await audit(req, req.auth!.id, producerId, 'create', 'payout', String(payout.id), { valor: p.amountCents / 100 })
  res.status(201).json(payout)
})

// Ciclo do repasse: solicitado → aprovado → pago. A plataforma aprova/paga/recusa; a produtora só cancela o próprio pedido ainda não aprovado.
const FLOW: Record<string, string[]> = { solicitado: ['aprovado', 'rejeitado', 'cancelado'], aprovado: ['pago', 'rejeitado'] }
financeOperationsRouter.patch('/payouts/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const { status, notes } = z.object({ status: z.enum(['aprovado', 'pago', 'rejeitado', 'cancelado']), notes: z.string().trim().max(500).optional() }).parse(req.body)
  const payout = await prisma.payout.findUnique({ where: { id } })
  if (!payout || !ownsProducer(req, payout.producerId)) return res.status(404).json({ message: 'Repasse não encontrado.' })
  const platform = globalAdmin(req.auth!.role)
  if (status !== 'cancelado' && !platform) return res.status(403).json({ message: 'Somente a plataforma aprova, paga ou recusa repasses.' })
  if (!(FLOW[payout.status] ?? []).includes(status)) return res.status(409).json({ message: `Um repasse "${payout.status}" não pode passar para "${status}".` })
  const txStatus = status === 'pago' ? 'liquidado' : status === 'aprovado' ? 'pendente' : 'cancelado'
  const updated = await prisma.$transaction(async tx => {
    // Pago: o lançamento passa a ter a data do pagamento (é ela que aparece no extrato do banco).
    await tx.financialTransaction.updateMany({ where: { payoutId: id }, data: { status: txStatus, ...(status === 'pago' ? { occurredAt: new Date() } : {}) } })
    return tx.payout.update({ where: { id }, data: { status, ...(status === 'pago' ? { paidAt: new Date() } : {}), ...(notes ? { notes } : {}) } })
  })
  await audit(req, req.auth!.id, payout.producerId, `payout.${status}`, 'payout', String(id), { de: payout.status, para: status })
  res.json(updated)
})
