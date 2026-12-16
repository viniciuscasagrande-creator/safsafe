// Despesas / contas a pagar e contas bancárias da produtora.
import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { audit } from '../audit.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { ownsProducer, requestedProducerId, writeProducerId } from '../tenant.js'

function isValidDay(s: string): boolean {
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return false
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3])
  const dt = new Date(Date.UTC(y, mo - 1, d, 12))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d
}

const day = z.string().refine(isValidDay, 'data inválida (use AAAA-MM-DD)')
/** Data "AAAA-MM-DD" no meio do dia UTC, para não virar o dia anterior em nenhum fuso do Brasil. */
const toDate = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00.000Z`)

/** Produtora de escrita: a da sessão; admin da plataforma usa a informada ou a do evento. */
async function scopeFor(req: AuthRequest, bodyProducerId?: number, eventId?: number | null) {
  let producerId = writeProducerId(req, bodyProducerId)
  if (eventId) {
    const ev = await prisma.event.findUnique({ where: { id: eventId }, select: { producerId: true } })
    if (!ev || !ownsProducer(req, ev.producerId)) return { error: 'Evento não encontrado.' }
    producerId ??= ev.producerId
    if (ev.producerId !== producerId) return { error: 'O evento é de outra produtora.' }
  }
  if (!producerId) return { error: 'Escolha a produtora no seletor do topo.' }
  return { producerId }
}

// ===================== Despesas / contas a pagar =====================
export const expensesRouter = Router()
expensesRouter.use(requireAuth)

const CATEGORIES = ['infraestrutura', 'equipe', 'marketing', 'tecnologia', 'taxas', 'artistas', 'operacional', 'outros'] as const
const METHODS = ['pix', 'boleto', 'ted', 'cartao', 'dinheiro', 'debito-automatico'] as const
const expenseInput = z.object({
  description: z.string().trim().min(2, 'descreva a despesa').max(200),
  supplier: z.string().trim().min(2, 'informe o fornecedor').max(120),
  category: z.enum(CATEGORIES),
  amountCents: z.number().int().positive('informe o valor').max(2_147_483_647),
  dueDate: day,
  paymentMethod: z.enum(METHODS).optional().nullable(),
  documentNumber: z.string().trim().max(60).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  eventId: z.number().int().positive().optional().nullable(),
  producerId: z.number().int().positive().optional(),
  /** Já paga no cadastro (despesa à vista). */
  paidAt: day.optional().nullable(),
})
const include = { event: { select: { id: true, title: true } }, producer: { select: { name: true } } }

/** Lançamento no extrato: só despesas pagas; tipo "despesa" não mexe no saldo de repasse. */
async function syncLedger(tx: any, e: { id: number; status: string; amountCents: number; description: string; category: string; producerId: number; eventId: number | null; paidAt: Date | null }) {
  const code = `FIN-DSP-${e.id}`
  if (e.status !== 'pago') {
    // Se estava conciliada com o extrato, a linha volta a ficar pendente antes de o lançamento sair.
    await tx.bankStatementLine.updateMany({ where: { transaction: { code } }, data: { status: 'pendente', transactionId: null, matchedById: null, matchedAt: null } })
    await tx.financialTransaction.deleteMany({ where: { code } })
    return
  }
  const data = { type: 'despesa', category: e.category, description: e.description, amountCents: e.amountCents, status: 'liquidado', occurredAt: e.paidAt ?? new Date(), producerId: e.producerId, eventId: e.eventId }
  await tx.financialTransaction.upsert({ where: { code }, create: { code, ...data }, update: data })
}

expensesRouter.get('/', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  res.json(await prisma.expense.findMany({ where: producerId ? { producerId } : undefined, include, orderBy: [{ dueDate: 'asc' }, { id: 'desc' }], take: 2000 }))
})

expensesRouter.post('/', async (req: AuthRequest, res) => {
  const p = expenseInput.parse(req.body)
  const scope = await scopeFor(req, p.producerId, p.eventId)
  if ('error' in scope) return res.status(400).json({ message: scope.error })
  const created = await prisma.$transaction(async tx => {
    const row = await tx.expense.create({
      data: {
        description: p.description,
        supplier: p.supplier,
        category: p.category,
        amountCents: p.amountCents,
        dueDate: toDate(p.dueDate),
        paymentMethod: p.paymentMethod ?? null,
        documentNumber: p.documentNumber || null,
        notes: p.notes || null,
        eventId: p.eventId ?? null,
        producerId: scope.producerId,
        createdById: req.auth!.id,
        status: p.paidAt ? 'pago' : 'pendente',
        paidAt: p.paidAt ? toDate(p.paidAt) : null,
      },
      include,
    })
    await syncLedger(tx, row)
    return row
  })
  await audit(req, req.auth!.id, scope.producerId, 'create', 'expense', String(created.id), { valor: p.amountCents / 100, fornecedor: p.supplier })
  res.status(201).json(created)
})

async function loadExpense(req: AuthRequest, id: number) {
  const row = await prisma.expense.findUnique({ where: { id } })
  return row && ownsProducer(req, row.producerId) ? row : null
}

expensesRouter.patch('/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const found = await loadExpense(req, id)
  if (!found) return res.status(404).json({ message: 'Despesa não encontrada.' })
  const p = expenseInput.omit({ producerId: true, paidAt: true }).partial().parse(req.body)
  if (p.eventId) {
    const s = await scopeFor(req, found.producerId, p.eventId)
    if ('error' in s || s.producerId !== found.producerId) return res.status(400).json({ message: 'O evento é de outra produtora.' })
  }

  const outcome = await prisma.$transaction(async tx => {
    const updated = await tx.expense.updateMany({
      where: { id, status: 'pendente' },
      data: {
        ...p,
        dueDate: p.dueDate ? toDate(p.dueDate) : undefined,
        documentNumber: p.documentNumber === undefined ? undefined : p.documentNumber || null,
        notes: p.notes === undefined ? undefined : p.notes || null,
      },
    })
    if (updated.count !== 1) return null
    return tx.expense.findUnique({ where: { id }, include })
  })
  if (!outcome) return res.status(409).json({ message: 'Só despesas pendentes podem ser editadas. Reabra a despesa antes.' })
  await audit(req, req.auth!.id, found.producerId, 'update', 'expense', String(id))
  res.json(outcome)
})

// Pagar, reabrir ou cancelar: muda o status de forma atômica e mantém o extrato em dia.
expensesRouter.post('/:id/status', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const { status, paidAt, paymentMethod } = z.object({
    status: z.enum(['pago', 'pendente', 'cancelado']),
    paidAt: day.optional(),
    paymentMethod: z.enum(METHODS).optional(),
  }).parse(req.body)
  const found = await loadExpense(req, id)
  if (!found) return res.status(404).json({ message: 'Despesa não encontrada.' })

  const outcome = await prisma.$transaction(async tx => {
    const cur = await tx.expense.findUnique({ where: { id } })
    if (!cur) return { error: [404, 'Despesa não encontrada.'] as const }
    if (cur.status === status) {
      return { error: [409, `A despesa já está ${({ pago: 'paga', pendente: 'pendente', cancelado: 'cancelada' } as const)[status]}.`] as const }
    }
    if (status === 'pago' && cur.status !== 'pendente') {
      return { error: [409, 'Só despesas pendentes podem ser pagas.'] as const }
    }
    const claimed = await tx.expense.updateMany({
      where: { id, status: cur.status },
      data: { status, paidAt: status === 'pago' ? (paidAt ? toDate(paidAt) : new Date()) : null, ...(paymentMethod ? { paymentMethod } : {}) },
    })
    if (claimed.count !== 1) return { error: [409, 'Status alterado simultaneamente. Atualize a página.'] as const }
    const row = await tx.expense.findUnique({ where: { id }, include })
    await syncLedger(tx, row!)
    return { row, fromStatus: cur.status }
  })

  if ('error' in outcome && outcome.error) return res.status(outcome.error[0]).json({ message: outcome.error[1] })
  await audit(req, req.auth!.id, found.producerId, `expense.${status}`, 'expense', String(id), { de: outcome.fromStatus, para: status })
  res.json(outcome.row)
})

expensesRouter.delete('/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const found = await loadExpense(req, id)
  if (!found) return res.status(404).json({ message: 'Despesa não encontrada.' })

  const deleted = await prisma.$transaction(async tx => {
    const resDel = await tx.expense.deleteMany({ where: { id, status: { not: 'pago' } } })
    if (resDel.count !== 1) return false
    await tx.financialTransaction.deleteMany({ where: { code: `FIN-DSP-${id}` } })
    return true
  })
  if (!deleted) return res.status(409).json({ message: 'Despesa paga não pode ser excluída. Reabra ou cancele antes.' })
  await audit(req, req.auth!.id, found.producerId, 'delete', 'expense', String(id))
  res.status(204).end()
})

// ===================== Contas bancárias =====================
export const bankAccountsRouter = Router()
bankAccountsRouter.use(requireAuth)

const digits = (s: string) => s.replace(/\D/g, '')
const bankInput = z.object({
  bankCode: z.string().trim().regex(/^\d{1,3}$/, 'código do banco inválido').transform(v => v.padStart(3, '0')),
  bankName: z.string().trim().min(2, 'informe o banco').max(80),
  accountType: z.enum(['corrente', 'poupanca', 'pagamento']),
  agency: z.string().trim().regex(/^\d{1,5}(-?[\dXx])?$/, 'agência inválida'),
  accountNumber: z.string().trim().regex(/^\d{1,13}-?[\dXx]$/, 'conta inválida (número com dígito)'),
  holderName: z.string().trim().min(3, 'informe o titular').max(120),
  holderDocument: z.string().trim().refine(v => [11, 14].includes(digits(v).length), 'CPF ou CNPJ inválido'),
  pixType: z.enum(['cpf', 'cnpj', 'email', 'telefone', 'aleatoria']).optional().nullable(),
  pixKey: z.string().trim().max(120).optional().nullable(),
  isPrimary: z.boolean().optional(),
  producerId: z.number().int().positive().optional(),
})

const maskAccount = (a: { bankName: string; agency: string; accountNumber: string }) => `${a.bankName} · ag ${a.agency} · cc ${a.accountNumber}`
export { maskAccount }

bankAccountsRouter.get('/', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  res.json(await prisma.bankAccount.findMany({
    where: producerId ? { producerId } : undefined,
    include: { producer: { select: { name: true } }, _count: { select: { payouts: true } } },
    orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }],
  }))
})

bankAccountsRouter.post('/', async (req: AuthRequest, res) => {
  const p = bankInput.parse(req.body)
  const scope = await scopeFor(req, p.producerId)
  if ('error' in scope) return res.status(400).json({ message: scope.error })
  const producerId = scope.producerId
  const created = await prisma.$transaction(async tx => {
    const first = (await tx.bankAccount.count({ where: { producerId, status: 'ativa' } })) === 0
    const primary = first || !!p.isPrimary
    if (primary) await tx.bankAccount.updateMany({ where: { producerId }, data: { isPrimary: false } })
    const { producerId: _ignored, ...safe } = p
    return tx.bankAccount.create({
      data: {
        ...safe,
        producerId,
        holderDocument: digits(p.holderDocument),
        pixKey: p.pixType ? (p.pixKey || null) : null,
        pixType: p.pixKey ? (p.pixType ?? null) : null,
        isPrimary: primary,
      },
    })
  })
  await audit(req, req.auth!.id, producerId, 'create', 'bank-account', String(created.id), { conta: maskAccount(created) })
  res.status(201).json(created)
})

async function loadAccount(req: AuthRequest, id: number) {
  const row = await prisma.bankAccount.findUnique({ where: { id } })
  return row && ownsProducer(req, row.producerId) ? row : null
}

bankAccountsRouter.patch('/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const found = await loadAccount(req, id)
  if (!found) return res.status(404).json({ message: 'Conta não encontrada.' })
  const p = bankInput.omit({ producerId: true, isPrimary: true }).partial().extend({ status: z.enum(['ativa', 'inativa']).optional() }).parse(req.body)

  const outcome = await prisma.$transaction(async tx => {
    const cur = await tx.bankAccount.findUnique({ where: { id } })
    if (!cur) return { error: [404, 'Conta não encontrada.'] as const }
    if (p.status === 'inativa' && cur.isPrimary) {
      return { error: [409, 'Defina outra conta como principal antes de desativar esta.'] as const }
    }
    const nextPixType = p.pixType !== undefined ? p.pixType : cur.pixType
    const nextPixKey = nextPixType ? (p.pixKey !== undefined ? (p.pixKey || null) : cur.pixKey) : null
    const row = await tx.bankAccount.update({
      where: { id },
      data: {
        ...p,
        ...(p.holderDocument ? { holderDocument: digits(p.holderDocument) } : {}),
        pixType: nextPixKey ? nextPixType : null,
        pixKey: nextPixKey,
      },
    })
    return { row }
  })

  if ('error' in outcome && outcome.error) return res.status(outcome.error[0]).json({ message: outcome.error[1] })
  await audit(req, req.auth!.id, found.producerId, 'update', 'bank-account', String(id))
  res.json(outcome.row)
})

bankAccountsRouter.post('/:id/primary', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const found = await loadAccount(req, id)
  if (!found) return res.status(404).json({ message: 'Conta não encontrada.' })

  const outcome = await prisma.$transaction(async tx => {
    const cur = await tx.bankAccount.findUnique({ where: { id } })
    if (!cur) return { error: [404, 'Conta não encontrada.'] as const }
    if (cur.status !== 'ativa') return { error: [409, 'Reative a conta antes de torná-la principal.'] as const }
    await tx.bankAccount.updateMany({ where: { producerId: cur.producerId }, data: { isPrimary: false } })
    await tx.bankAccount.update({ where: { id }, data: { isPrimary: true } })
    return { ok: true }
  })
  if ('error' in outcome && outcome.error) return res.status(outcome.error[0]).json({ message: outcome.error[1] })
  await audit(req, req.auth!.id, found.producerId, 'primary', 'bank-account', String(id))
  res.json({ ok: true })
})

bankAccountsRouter.delete('/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const found = await loadAccount(req, id)
  if (!found) return res.status(404).json({ message: 'Conta não encontrada.' })

  const outcome = await prisma.$transaction(async tx => {
    const cur = await tx.bankAccount.findUnique({ where: { id } })
    if (!cur) return { error: [404, 'Conta não encontrada.'] as const }
    if (cur.isPrimary) return { error: [409, 'Defina outra conta como principal antes de excluir esta.'] as const }
    const [payouts, lines] = await Promise.all([
      tx.payout.count({ where: { bankAccountId: id } }),
      tx.bankStatementLine.count({ where: { bankAccountId: id } }),
    ])
    if (payouts > 0) return { error: [409, 'Conta já usada em repasses: desative em vez de excluir.'] as const }
    if (lines > 0) return { error: [409, 'Conta possui linhas de extrato bancário importadas: desative em vez de excluir.'] as const }
    await tx.bankAccount.delete({ where: { id } })
    return { ok: true }
  })

  if ('error' in outcome && outcome.error) return res.status(outcome.error[0]).json({ message: outcome.error[1] })
  await audit(req, req.auth!.id, found.producerId, 'delete', 'bank-account', String(id))
  res.status(204).end()
})
