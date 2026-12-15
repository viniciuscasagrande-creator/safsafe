import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { audit } from '../audit.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { ownsProducer, requestedProducerId, writeProducerId } from '../tenant.js'

export const posRouter = Router(); posRouter.use(requireAuth)

const METHODS = ['credito', 'debito', 'pix', 'dinheiro'] as const
const newCode = (prefix: string) => `${prefix}-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 36 ** 2).toString(36).toUpperCase().padStart(2, '0')}`

/** Produtora de escrita: a da sessão; para admin da plataforma, a do evento escolhido. */
async function producerForEvent(req: AuthRequest, eventId?: number, bodyProducerId?: number) {
  const own = writeProducerId(req, bodyProducerId)
  if (!eventId) return { producerId: own }
  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { producerId: true } })
  if (!event) return { error: 'Evento não encontrado.' }
  const producerId = own ?? (ownsProducer(req, event.producerId) ? event.producerId : null)
  if (!producerId || event.producerId !== producerId) return { error: 'Evento fora do escopo da produtora.' }
  return { producerId }
}

posRouter.get('/terminals', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  res.json(await prisma.posTerminal.findMany({ where: producerId ? { producerId } : undefined, include: { event: { select: { id: true, title: true } }, _count: { select: { transactions: true } } }, orderBy: { id: 'desc' } }))
})

posRouter.post('/terminals', async (req: AuthRequest, res) => {
  const p = z.object({ name: z.string().trim().min(2, 'informe o nome do terminal'), code: z.string().trim().min(2).optional(), operatorName: z.string().trim().optional(), eventId: z.number().int().positive().optional(), producerId: z.number().int().positive().optional() }).parse(req.body)
  const scope = await producerForEvent(req, p.eventId, p.producerId)
  if ('error' in scope) return res.status(400).json({ message: scope.error })
  if (!scope.producerId) return res.status(400).json({ message: 'Escolha a produtora (ou um evento) do terminal.' })
  const created = await prisma.posTerminal.create({ data: { code: p.code || newCode('POS'), name: p.name, operatorName: p.operatorName, eventId: p.eventId, producerId: scope.producerId, status: 'online', lastSyncAt: new Date() } })
  await audit(req, req.auth!.id, scope.producerId, 'create', 'pos-terminal', String(created.id))
  res.status(201).json(created)
})

posRouter.patch('/terminals/:id/status', async (req: AuthRequest, res) => {
  const id = Number(req.params.id), { status } = z.object({ status: z.enum(['online', 'offline', 'bloqueado']) }).parse(req.body)
  const existing = await prisma.posTerminal.findUnique({ where: { id } })
  if (!existing || !ownsProducer(req, existing.producerId)) return res.status(404).json({ message: 'Terminal não encontrado.' })
  const updated = await prisma.posTerminal.update({ where: { id }, data: { status, lastSyncAt: new Date() } })
  await audit(req, req.auth!.id, existing.producerId, 'status', 'pos-terminal', String(id), { de: existing.status, para: status })
  res.json(updated)
})

// Sincronização: marca a hora em todos os terminais online do escopo.
posRouter.post('/terminals/sync', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const r = await prisma.posTerminal.updateMany({ where: { ...(producerId ? { producerId } : {}), status: 'online' }, data: { lastSyncAt: new Date() } })
  res.json({ synced: r.count })
})

posRouter.get('/transactions', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req), eventId = req.query.eventId ? Number(req.query.eventId) : undefined
  const open = req.query.open === '1'
  res.json(await prisma.posTransaction.findMany({ where: { ...(producerId ? { producerId } : {}), ...(eventId ? { eventId } : {}), ...(open ? { closingId: null } : {}) }, include: { terminal: { select: { code: true, name: true } }, event: { select: { id: true, title: true } } }, orderBy: { createdAt: 'desc' }, take: 500 }))
})

posRouter.post('/transactions', async (req: AuthRequest, res) => {
  const p = z.object({ amountCents: z.number().int().positive('informe o valor'), paymentMethod: z.enum(METHODS), eventId: z.number().int().positive(), terminalId: z.number().int().positive(), producerId: z.number().int().positive().optional() }).parse(req.body)
  const scope = await producerForEvent(req, p.eventId, p.producerId)
  if ('error' in scope) return res.status(400).json({ message: scope.error })
  const producerId = scope.producerId!
  const terminal = await prisma.posTerminal.findUnique({ where: { id: p.terminalId } })
  if (!terminal || terminal.producerId !== producerId) return res.status(400).json({ message: 'Terminal fora do escopo da produtora.' })
  if (terminal.status !== 'online') return res.status(409).json({ message: `O terminal ${terminal.name} está ${terminal.status}. Coloque-o online para vender.` })
  const code = newCode('PDV')
  const created = await prisma.$transaction(async tx => {
    const row = await tx.posTransaction.create({ data: { code, amountCents: p.amountCents, paymentMethod: p.paymentMethod, status: 'aprovada', producerId, eventId: p.eventId, terminalId: p.terminalId } })
    await tx.financialTransaction.create({ data: { code: `FIN-${code}`, type: 'entrada', category: 'venda-pos', description: `Venda PDV ${code}`, amountCents: p.amountCents, status: 'liquidado', producerId, eventId: p.eventId } })
    await tx.posTerminal.update({ where: { id: terminal.id }, data: { lastSyncAt: new Date() } })
    return row
  })
  await audit(req, req.auth!.id, producerId, 'create', 'pos-transaction', String(created.id), { valor: p.amountCents / 100, pagamento: p.paymentMethod })
  res.status(201).json(created)
})

// Cancelamento: só vendas aprovadas e ainda não fechadas no caixa; estorna o lançamento financeiro.
posRouter.post('/transactions/:id/cancel', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const sale = await prisma.posTransaction.findUnique({ where: { id } })
  if (!sale || !ownsProducer(req, sale.producerId)) return res.status(404).json({ message: 'Venda não encontrada.' })
  if (sale.status !== 'aprovada') return res.status(409).json({ message: 'Esta venda já está cancelada.' })
  if (sale.closingId) return res.status(409).json({ message: 'Venda já incluída em um fechamento de caixa.' })
  const updated = await prisma.$transaction(async tx => {
    await tx.financialTransaction.updateMany({ where: { code: `FIN-${sale.code}` }, data: { status: 'cancelado' } })
    return tx.posTransaction.update({ where: { id }, data: { status: 'cancelada' } })
  })
  await audit(req, req.auth!.id, sale.producerId, 'cancel', 'pos-transaction', String(id))
  res.json(updated)
})

posRouter.get('/closings', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  res.json(await prisma.posClosing.findMany({ where: producerId ? { producerId } : undefined, orderBy: { closedAt: 'desc' }, take: 50 }))
})

// Fecha o caixa: consolida as vendas abertas da produtora (e do evento, se informado) e as tranca.
posRouter.post('/closings', async (req: AuthRequest, res) => {
  const p = z.object({ eventId: z.number().int().positive().optional(), producerId: z.number().int().positive().optional(), notes: z.string().trim().max(500).optional() }).parse(req.body)
  const scope = await producerForEvent(req, p.eventId, p.producerId)
  if ('error' in scope) return res.status(400).json({ message: scope.error })
  if (!scope.producerId) return res.status(400).json({ message: 'Escolha a produtora (ou um evento) para fechar o caixa.' })
  const producerId = scope.producerId
  const closing = await prisma.$transaction(async tx => {
    const open = await tx.posTransaction.findMany({ where: { producerId, closingId: null, ...(p.eventId ? { eventId: p.eventId } : {}) } })
    if (!open.length) return null
    const approved = open.filter(s => s.status === 'aprovada')
    const byMethod: Record<string, number> = {}
    for (const s of approved) byMethod[s.paymentMethod] = (byMethod[s.paymentMethod] ?? 0) + s.amountCents
    const created = await tx.posClosing.create({ data: { code: newCode('CX'), totalCents: approved.reduce((a, s) => a + s.amountCents, 0), salesCount: approved.length, cancelledCount: open.length - approved.length, byMethodJson: JSON.stringify(byMethod), notes: p.notes, producerId, eventId: p.eventId, closedById: req.auth!.id } })
    await tx.posTransaction.updateMany({ where: { id: { in: open.map(s => s.id) } }, data: { closingId: created.id } })
    return created
  })
  if (!closing) return res.status(409).json({ message: 'Não há vendas em aberto para fechar.' })
  await audit(req, req.auth!.id, producerId, 'create', 'pos-closing', String(closing.id), { total: closing.totalCents / 100, vendas: closing.salesCount })
  res.status(201).json(closing)
})
