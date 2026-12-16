// Conciliação bancária: importa o extrato da conta da produtora e casa cada linha com um lançamento do sistema.
// Crédito no banco ↔ repasse pago (saída da plataforma para a produtora). Débito ↔ despesa paga.
import { Router } from 'express'
import crypto from 'node:crypto'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { audit } from '../audit.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { ownsProducer, requestedProducerId } from '../tenant.js'
import { parseStatement } from '../statementParsers.js'

export const reconciliationRouter = Router()
reconciliationRouter.use(requireAuth)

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

/** Lançamentos liquidados ainda não conciliados que podem corresponder à linha. */
async function candidatesFor(line: { producerId: number; amountCents: number; postedAt: Date }, windowDays: number, exactOnly: boolean) {
  const from = new Date(line.postedAt.getTime() - windowDays * DAY)
  const to = new Date(line.postedAt.getTime() + windowDays * DAY)
  const rows = await prisma.financialTransaction.findMany({
    where: {
      producerId: line.producerId,
      status: 'liquidado',
      statementLine: null,
      occurredAt: { gte: from, lte: to },
      ...kindFor(line.amountCents),
      ...(exactOnly ? { amountCents: Math.abs(line.amountCents) } : {}),
    },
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
  res.json(await prisma.bankStatementLine.findMany({
    where: { ...(producerId ? { producerId } : {}), ...(bankAccountId ? { bankAccountId } : {}) },
    include: lineInclude,
    orderBy: [{ postedAt: 'desc' }, { id: 'desc' }],
    take: 3000,
  }))
})

reconciliationRouter.post('/import', async (req: AuthRequest, res) => {
  const p = z.object({
    bankAccountId: z.number().int().positive(),
    filename: z.string().max(200).optional(),
    content: z.string().min(10, 'arquivo vazio'),
  }).parse(req.body)
  const acc = await loadAccount(req, p.bankAccountId)
  if (!acc) return res.status(404).json({ message: 'Conta bancária não encontrada.' })
  const parsed = parseStatement(p.content, p.filename)
  if (!parsed.lines.length) {
    return res.status(400).json({ message: parsed.errors[0] ?? 'Nenhuma transação encontrada no arquivo.', errors: parsed.errors.slice(0, 20) })
  }
  if (parsed.lines.length > MAX_LINES) {
    return res.status(400).json({ message: `Arquivo com ${parsed.lines.length} transações; o limite é ${MAX_LINES}. Divida o período.` })
  }
  const batch = `IMP-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`
  const existing = new Set(
    (await prisma.bankStatementLine.findMany({
      where: { bankAccountId: acc.id, fitId: { in: parsed.lines.map(l => l.fitId) } },
      select: { fitId: true },
    })).map(l => l.fitId),
  )
  const fresh = parsed.lines.filter(l => !existing.has(l.fitId))
  if (fresh.length) {
    await prisma.bankStatementLine.createMany({
      data: fresh.map(l => ({ ...l, description: l.description.slice(0, 300), importBatch: batch, bankAccountId: acc.id, producerId: acc.producerId })),
    })
  }
  const matched = fresh.length ? await autoMatch(acc.producerId, acc.id, req.auth!.id) : 0
  await audit(req, req.auth!.id, acc.producerId, 'import', 'bank-statement', batch, {
    formato: parsed.format,
    novas: fresh.length,
    repetidas: parsed.lines.length - fresh.length,
    conciliadas: matched,
  })
  res.status(201).json({ format: parsed.format, imported: fresh.length, duplicates: parsed.lines.length - fresh.length, matched, errors: parsed.errors.slice(0, 20) })
})

/** Concilia em lote as linhas pendentes sem N+1, evitando ambiguidades. */
async function autoMatch(producerId: number, bankAccountId: number | undefined, userId: number) {
  const pending = await prisma.bankStatementLine.findMany({
    where: { producerId, status: 'pendente', ...(bankAccountId ? { bankAccountId } : {}) },
    orderBy: { postedAt: 'asc' },
    take: MAX_LINES,
  })
  if (!pending.length) return 0

  const minMs = pending[0].postedAt.getTime() - AUTO_WINDOW_DAYS * DAY
  const maxMs = pending[pending.length - 1].postedAt.getTime() + AUTO_WINDOW_DAYS * DAY
  const pool = await prisma.financialTransaction.findMany({
    where: {
      producerId,
      status: 'liquidado',
      statementLine: null,
      occurredAt: { gte: new Date(minMs), lte: new Date(maxMs) },
      OR: [{ type: 'saida', category: 'repasse' }, { type: 'despesa' }],
    },
    select: { id: true, type: true, category: true, amountCents: true, occurredAt: true },
  })

  const used = new Set<number>()
  let count = 0
  for (const line of pending) {
    const abs = Math.abs(line.amountCents)
    const wantCredit = line.amountCents > 0
    const best = pool
      .filter(tx => {
        if (used.has(tx.id) || tx.amountCents !== abs) return false
        if (wantCredit ? !(tx.type === 'saida' && tx.category === 'repasse') : tx.type !== 'despesa') return false
        const diffDays = Math.abs(tx.occurredAt.getTime() - line.postedAt.getTime()) / DAY
        return diffDays <= AUTO_WINDOW_DAYS
      })
      .map(tx => ({ id: tx.id, diffDays: Math.round(Math.abs(tx.occurredAt.getTime() - line.postedAt.getTime()) / DAY) }))
      .sort((a, b) => a.diffDays - b.diffDays)

    if (!best.length) continue
    if (best.length > 1 && best[0].diffDays === best[1].diffDays) continue

    const ok = await prisma.bankStatementLine.updateMany({
      where: { id: line.id, status: 'pendente' },
      data: { status: 'conciliado', transactionId: best[0].id, matchedById: userId, matchedAt: new Date() },
    }).catch(() => ({ count: 0 }))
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

  const kind = kindFor(line.amountCents)
  const outcome = await prisma.$transaction(async tx => {
    const finTx = await tx.financialTransaction.findUnique({ where: { id: transactionId }, include: { statementLine: { select: { id: true } } } })
    if (!finTx || finTx.producerId !== line.producerId) return { error: [404, 'Lançamento não encontrado.'] as const }
    if (finTx.status !== 'liquidado') return { error: [409, 'Somente lançamentos liquidados podem ser conciliados.'] as const }
    if (finTx.type !== kind.type || ('category' in kind && finTx.category !== kind.category)) {
      return { error: [400, line.amountCents > 0 ? 'Crédito no banco só concilia com repasse.' : 'Débito no banco só concilia com despesa.'] as const }
    }
    if (finTx.statementLine) return { error: [409, 'Esse lançamento já está conciliado com outra linha.'] as const }

    const claimed = await tx.bankStatementLine.updateMany({
      where: { id: line.id, status: { not: 'conciliado' } },
      data: { status: 'conciliado', transactionId: finTx.id, matchedById: req.auth!.id, matchedAt: new Date() },
    })
    if (claimed.count !== 1) return { error: [409, 'Linha já conciliada. Desfaça antes de trocar o lançamento.'] as const }

    const updated = await tx.bankStatementLine.findUnique({ where: { id: line.id }, include: lineInclude })
    return { updated, finTx }
  })

  if ('error' in outcome && outcome.error) return res.status(outcome.error[0]).json({ message: outcome.error[1] })
  await audit(req, req.auth!.id, line.producerId, 'match', 'bank-statement', String(line.id), {
    lancamento: outcome.finTx.code,
    diferenca: (outcome.finTx.amountCents - Math.abs(line.amountCents)) / 100,
  })
  res.json(outcome.updated)
})

reconciliationRouter.post('/:id/status', async (req: AuthRequest, res) => {
  const { status } = z.object({ status: z.enum(['pendente', 'ignorado']) }).parse(req.body)
  const line = await loadLine(req, Number(req.params.id))
  if (!line) return res.status(404).json({ message: 'Linha não encontrada.' })
  // "pendente" também desfaz a conciliação.
  const updated = await prisma.bankStatementLine.update({
    where: { id: line.id },
    data: { status, transactionId: null, matchedById: null, matchedAt: null },
    include: lineInclude,
  })
  await audit(req, req.auth!.id, line.producerId, line.status === 'conciliado' ? 'unmatch' : status, 'bank-statement', String(line.id))
  res.json(updated)
})

// Débito sem lançamento: cria a despesa já paga e concilia atomicamente (impede duplicação concorrente).
reconciliationRouter.post('/:id/create-expense', async (req: AuthRequest, res) => {
  const p = z.object({
    category: z.enum(['infraestrutura', 'equipe', 'marketing', 'tecnologia', 'taxas', 'artistas', 'operacional', 'outros']),
    supplier: z.string().trim().min(2).max(120),
    description: z.string().trim().min(2).max(200).optional(),
    eventId: z.number().int().positive().optional(),
  }).parse(req.body)
  const line = await loadLine(req, Number(req.params.id))
  if (!line) return res.status(404).json({ message: 'Linha não encontrada.' })
  if (line.amountCents >= 0) return res.status(400).json({ message: 'Só débitos viram despesa.' })
  if (p.eventId) {
    const ev = await prisma.event.findUnique({ where: { id: p.eventId }, select: { producerId: true } })
    if (!ev || ev.producerId !== line.producerId) return res.status(400).json({ message: 'Evento de outra produtora.' })
  }

  const outcome = await prisma.$transaction(async tx => {
    const claimed = await tx.bankStatementLine.updateMany({
      where: { id: line.id, status: { not: 'conciliado' } },
      data: { status: 'conciliado', matchedById: req.auth!.id, matchedAt: new Date() },
    })
    if (claimed.count !== 1) return null

    const expense = await tx.expense.create({
      data: {
        description: p.description || line.description.slice(0, 200),
        supplier: p.supplier,
        category: p.category,
        amountCents: -line.amountCents,
        dueDate: line.postedAt,
        paidAt: line.postedAt,
        status: 'pago',
        producerId: line.producerId,
        eventId: p.eventId ?? null,
        createdById: req.auth!.id,
        notes: `Criada na conciliação (extrato ${line.importBatch})`,
      },
    })
    const ledger = await tx.financialTransaction.create({
      data: {
        code: `FIN-DSP-${expense.id}`,
        type: 'despesa',
        category: p.category,
        description: expense.description,
        amountCents: expense.amountCents,
        status: 'liquidado',
        occurredAt: line.postedAt,
        producerId: line.producerId,
        eventId: expense.eventId,
      },
    })
    return tx.bankStatementLine.update({
      where: { id: line.id },
      data: { transactionId: ledger.id },
      include: lineInclude,
    })
  })

  if (!outcome) return res.status(409).json({ message: 'Linha já conciliada.' })
  await audit(req, req.auth!.id, line.producerId, 'create-expense', 'bank-statement', String(line.id))
  res.status(201).json(outcome)
})

reconciliationRouter.delete('/:id', async (req: AuthRequest, res) => {
  const line = await loadLine(req, Number(req.params.id))
  if (!line) return res.status(404).json({ message: 'Linha não encontrada.' })
  const del = await prisma.bankStatementLine.deleteMany({ where: { id: line.id, status: { not: 'conciliado' } } })
  if (del.count !== 1) return res.status(409).json({ message: 'Desfaça a conciliação antes de excluir a linha.' })
  await audit(req, req.auth!.id, line.producerId, 'delete', 'bank-statement', String(line.id))
  res.status(204).end()
})
