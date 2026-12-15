// Conciliação bancária: importa o extrato da conta da produtora e casa cada linha com um lançamento do sistema.
// Crédito no banco ↔ repasse pago (saída da plataforma para a produtora). Débito ↔ despesa paga.
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { audit } from '../audit.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { ownsProducer, requestedProducerId } from '../tenant.js'
import { parseStatement } from '../statementParsers.js'

export const reconciliationRouter = Router(); reconciliationRouter.use(requireAuth)

const DAY = 86_400_000
const AUTO_WINDOW_DAYS = 5
const MAX_LINES = 5000

/** Tipo de lançamento que corresponde ao sentido da linha do extrato. */
const kindFor = (amountCents: number) => (amountCents > 0 ? { type: 'saida', category: 'repasse' } : { type: 'despesa' })

const lineInclude = {
  bankAccount: { select: { id: true, bankName: true, agency: true, accountNumber: true } },
  transaction: { select: { id: true, code: true, type: true, category: true, description: true, amountCents: true, occurredAt: true, payoutId: true } },
}

async function loadAccount(req: AuthRequest, id: number) {
  const acc = await prisma.bankAccount.findUnique({ where: { id } })
  return acc && ownsProducer(req, acc.producerId) ? acc : null
}
async function loadLine(req: AuthRequest, id: number) {
  const line = await prisma.bankStatementLine.findUnique({ where: { id } })
  return line && ownsProducer(req, line.producerId) ? line : null
}

/** Lançamentos ainda não conciliados que podem corresponder à linha (mesmo sentido; valor e data próximos primeiro). */
async function candidatesFor(line: { producerId: number; amountCents: number; postedAt: Date }, windowDays: number, exactOnly: boolean) {
  const from = new Date(line.postedAt.getTime() - windowDays * DAY), to = new Date(line.postedAt.getTime() + windowDays * DAY)
  const rows = await prisma.financialTransaction.findMany({
    where: { producerId: line.producerId, status: 'liquidado', statementLine: null, occurredAt: { gte: from, lte: to }, ...kindFor(line.amountCents), ...(exactOnly ? { amountCents: Math.abs(line.amountCents) } : {}) },
    select: { id: true, code: true, type: true, category: true, description: true, amountCents: true, occurredAt: true, event: { select: { title: true } } },
    take: 200,
  })
  const abs = Math.abs(line.amountCents)
  return rows
    .map(r => ({ ...r, diffCents: r.amountCents - abs, diffDays: Math.round(Math.abs(r.occurredAt.getTime() - line.postedAt.getTime()) / DAY) }))
    .sort((a, b) => Math.abs(a.diffCents) - Math.abs(b.diffCents) || a.diffDays - b.diffDays)
}

reconciliationRouter.get('/', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const bankAccountId = req.query.bankAccountId ? Number(req.query.bankAccountId) : undefined
  res.json(await prisma.bankStatementLine.findMany({ where: { ...(producerId ? { producerId } : {}), ...(bankAccountId ? { bankAccountId } : {}) }, include: lineInclude, orderBy: [{ postedAt: 'desc' }, { id: 'desc' }], take: 3000 }))
})

reconciliationRouter.post('/import', async (req: AuthRequest, res) => {
  const p = z.object({ bankAccountId: z.number().int().positive(), filename: z.string().max(200).optional(), content: z.string().min(10, 'arquivo vazio') }).parse(req.body)
  const acc = await loadAccount(req, p.bankAccountId)
  if (!acc) return res.status(404).json({ message: 'Conta bancária não encontrada.' })
  const parsed = parseStatement(p.content, p.filename)
  if (!parsed.lines.length) return res.status(400).json({ message: parsed.errors[0] ?? 'Nenhuma transação encontrada no arquivo.', errors: parsed.errors.slice(0, 20) })
  if (parsed.lines.length > MAX_LINES) return res.status(400).json({ message: `Arquivo com ${parsed.lines.length} transações; o limite é ${MAX_LINES}. Divida o período.` })
  const batch = `IMP-${Date.now().toString(36).toUpperCase()}`
  const existing = new Set((await prisma.bankStatementLine.findMany({ where: { bankAccountId: acc.id, fitId: { in: parsed.lines.map(l => l.fitId) } }, select: { fitId: true } })).map(l => l.fitId))
  const fresh = parsed.lines.filter(l => !existing.has(l.fitId))
  if (fresh.length) await prisma.bankStatementLine.createMany({ data: fresh.map(l => ({ ...l, description: l.description.slice(0, 300), importBatch: batch, bankAccountId: acc.id, producerId: acc.producerId })) })
  const matched = fresh.length ? await autoMatch(acc.producerId, acc.id, req.auth!.id) : 0
  await audit(req, req.auth!.id, acc.producerId, 'import', 'bank-statement', batch, { formato: parsed.format, novas: fresh.length, repetidas: parsed.lines.length - fresh.length, conciliadas: matched })
  res.status(201).json({ format: parsed.format, imported: fresh.length, duplicates: parsed.lines.length - fresh.length, matched, errors: parsed.errors.slice(0, 20) })
})

/** Concilia sozinho as linhas pendentes com um único lançamento de mesmo valor e sentido em até 5 dias. */
async function autoMatch(producerId: number, bankAccountId: number | undefined, userId: number) {
  const pending = await prisma.bankStatementLine.findMany({ where: { producerId, status: 'pendente', ...(bankAccountId ? { bankAccountId } : {}) }, orderBy: { postedAt: 'asc' } })
  const used = new Set<number>()
  let count = 0
  for (const line of pending) {
    const best = (await candidatesFor(line, AUTO_WINDOW_DAYS, true)).filter(c => !used.has(c.id))
    if (!best.length) continue
    // Empate de data com o mesmo valor é ambíguo: deixa para a pessoa decidir.
    if (best.length > 1 && best[0].diffDays === best[1].diffDays) continue
    const ok = await prisma.bankStatementLine.updateMany({ where: { id: line.id, status: 'pendente' }, data: { status: 'conciliado', transactionId: best[0].id, matchedById: userId, matchedAt: new Date() } }).catch(() => ({ count: 0 }))
    if (ok.count) { used.add(best[0].id); count++ }
  }
  return count
}

reconciliationRouter.post('/auto', async (req: AuthRequest, res) => {
  const p = z.object({ bankAccountId: z.number().int().positive() }).parse(req.body)
  const acc = await loadAccount(req, p.bankAccountId)
  if (!acc) return res.status(404).json({ message: 'Conta bancária não encontrada.' })
  const matched = await autoMatch(acc.producerId, acc.id, req.auth!.id)
  if (matched) await audit(req, req.auth!.id, acc.producerId, 'auto-match', 'bank-statement', String(acc.id), { conciliadas: matched })
  res.json({ matched })
})

reconciliationRouter.get('/:id/candidates', async (req: AuthRequest, res) => {
  const line = await loadLine(req, Number(req.params.id))
  if (!line) return res.status(404).json({ message: 'Linha não encontrada.' })
  res.json(await candidatesFor(line, 45, false))
})

reconciliationRouter.post('/:id/match', async (req: AuthRequest, res) => {
  const { transactionId } = z.object({ transactionId: z.number().int().positive() }).parse(req.body)
  const line = await loadLine(req, Number(req.params.id))
  if (!line) return res.status(404).json({ message: 'Linha não encontrada.' })
  if (line.status === 'conciliado') return res.status(409).json({ message: 'Linha já conciliada. Desfaça antes de trocar o lançamento.' })
  const tx = await prisma.financialTransaction.findUnique({ where: { id: transactionId }, include: { statementLine: { select: { id: true } } } })
  const kind = kindFor(line.amountCents)
  if (!tx || tx.producerId !== line.producerId) return res.status(404).json({ message: 'Lançamento não encontrado.' })
  if (tx.type !== kind.type || ('category' in kind && tx.category !== kind.category)) return res.status(400).json({ message: line.amountCents > 0 ? 'Crédito no banco só concilia com repasse.' : 'Débito no banco só concilia com despesa.' })
  if (tx.statementLine) return res.status(409).json({ message: 'Esse lançamento já está conciliado com outra linha.' })
  const updated = await prisma.bankStatementLine.update({ where: { id: line.id }, data: { status: 'conciliado', transactionId: tx.id, matchedById: req.auth!.id, matchedAt: new Date() }, include: lineInclude })
  await audit(req, req.auth!.id, line.producerId, 'match', 'bank-statement', String(line.id), { lancamento: tx.code, diferenca: (tx.amountCents - Math.abs(line.amountCents)) / 100 })
  res.json(updated)
})

reconciliationRouter.post('/:id/status', async (req: AuthRequest, res) => {
  const { status } = z.object({ status: z.enum(['pendente', 'ignorado']) }).parse(req.body)
  const line = await loadLine(req, Number(req.params.id))
  if (!line) return res.status(404).json({ message: 'Linha não encontrada.' })
  // "pendente" também desfaz a conciliação.
  const updated = await prisma.bankStatementLine.update({ where: { id: line.id }, data: { status, transactionId: null, matchedById: null, matchedAt: null }, include: lineInclude })
  await audit(req, req.auth!.id, line.producerId, line.status === 'conciliado' ? 'unmatch' : status, 'bank-statement', String(line.id))
  res.json(updated)
})

// Débito sem lançamento: cria a despesa já paga com os dados do extrato e concilia.
reconciliationRouter.post('/:id/create-expense', async (req: AuthRequest, res) => {
  const p = z.object({ category: z.enum(['infraestrutura', 'equipe', 'marketing', 'tecnologia', 'taxas', 'artistas', 'operacional', 'outros']), supplier: z.string().trim().min(2).max(120), description: z.string().trim().min(2).max(200).optional(), eventId: z.number().int().positive().optional() }).parse(req.body)
  const line = await loadLine(req, Number(req.params.id))
  if (!line) return res.status(404).json({ message: 'Linha não encontrada.' })
  if (line.amountCents >= 0) return res.status(400).json({ message: 'Só débitos viram despesa.' })
  if (line.status === 'conciliado') return res.status(409).json({ message: 'Linha já conciliada.' })
  if (p.eventId) { const ev = await prisma.event.findUnique({ where: { id: p.eventId }, select: { producerId: true } }); if (!ev || ev.producerId !== line.producerId) return res.status(400).json({ message: 'Evento de outra produtora.' }) }
  const result = await prisma.$transaction(async tx => {
    const expense = await tx.expense.create({ data: { description: p.description || line.description.slice(0, 200), supplier: p.supplier, category: p.category, amountCents: -line.amountCents, dueDate: line.postedAt, paidAt: line.postedAt, status: 'pago', producerId: line.producerId, eventId: p.eventId ?? null, createdById: req.auth!.id, notes: `Criada na conciliação (extrato ${line.importBatch})` } })
    const ledger = await tx.financialTransaction.create({ data: { code: `FIN-DSP-${expense.id}`, type: 'despesa', category: p.category, description: expense.description, amountCents: expense.amountCents, status: 'liquidado', occurredAt: line.postedAt, producerId: line.producerId, eventId: expense.eventId } })
    return tx.bankStatementLine.update({ where: { id: line.id }, data: { status: 'conciliado', transactionId: ledger.id, matchedById: req.auth!.id, matchedAt: new Date() }, include: lineInclude })
  })
  await audit(req, req.auth!.id, line.producerId, 'create-expense', 'bank-statement', String(line.id))
  res.status(201).json(result)
})

reconciliationRouter.delete('/:id', async (req: AuthRequest, res) => {
  const line = await loadLine(req, Number(req.params.id))
  if (!line) return res.status(404).json({ message: 'Linha não encontrada.' })
  if (line.status === 'conciliado') return res.status(409).json({ message: 'Desfaça a conciliação antes de excluir a linha.' })
  await prisma.bankStatementLine.delete({ where: { id: line.id } })
  await audit(req, req.auth!.id, line.producerId, 'delete', 'bank-statement', String(line.id))
  res.status(204).end()
})
