import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { audit } from '../audit.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { ownsProducer, requestedProducerId, writeProducerId } from '../tenant.js'
import { balanceOf, withProducerLock } from './financeOperations.js'

export const ordersRouter = Router()
ordersRouter.use(requireAuth)

const MAX_INT4 = 2_147_483_647

const createInput = z.object({
  code: z.string().trim().min(3).max(64),
  buyerName: z.string().trim().min(2).max(160),
  buyerEmail: z.string().trim().email().max(254),
  buyerDocument: z.string().trim().max(32).optional(),
  channel: z.enum(['web', 'pdv', 'app', 'cortesia', 'api']).optional(),
  paymentMethod: z.enum(['pix', 'credito', 'debito', 'boleto', 'dinheiro', 'cortesia']),
  status: z.enum(['pendente', 'pago']).default('pago'),
  quantity: z.number().int().min(1).max(100),
  grossCents: z.number().int().nonnegative().max(MAX_INT4).optional(),
  feeCents: z.number().int().nonnegative().max(MAX_INT4).default(0),
  eventId: z.number().int().positive(),
  producerId: z.number().int().positive().optional(),
  lotId: z.number().int().positive().optional(),
  attributionSessionKey: z.string().trim().min(8).max(128).optional(),
})

const ORDER_FLOW: Record<string, string[]> = {
  pendente: ['pago', 'cancelado'],
  pago: ['cancelado', 'estornado'],
}

ordersRouter.get('/', async (req: AuthRequest, res) => {
  const producerId = requestedProducerId(req)
  const eventId = req.query.eventId ? Number(req.query.eventId) : undefined
  const status = typeof req.query.status === 'string' ? req.query.status : undefined
  res.json(await prisma.order.findMany({
    where: { ...(producerId ? { producerId } : {}), ...(eventId ? { eventId } : {}), ...(status ? { status } : {}) },
    include: { event: { select: { id: true, title: true } }, tickets: true, posTransaction: true },
    orderBy: { createdAt: 'desc' },
    take: 500,
  }))
})

ordersRouter.post('/', async (req: AuthRequest, res) => {
  const p = createInput.parse(req.body)
  const producerId = writeProducerId(req, p.producerId)
  if (!producerId) return res.status(400).json({ message: 'Produtora obrigatória.' })
  const event = await prisma.event.findUnique({ where: { id: p.eventId } })
  if (!event || event.producerId !== producerId) return res.status(404).json({ message: 'Evento não encontrado.' })

  const outcome = await withProducerLock(producerId, () =>
    prisma.$transaction(async tx => {
      let computedGross: number
      if (p.lotId) {
        const lot = await tx.lot.findUnique({ where: { id: p.lotId } })
        if (!lot || lot.eventId !== p.eventId || lot.producerId !== producerId) {
          return { error: [400, 'Lote inválido para este evento.'] as const }
        }
        if (lot.status !== 'ativo') {
          return { error: [409, 'Este lote não está ativo para vendas.'] as const }
        }
        const now = new Date()
        if (lot.startsAt && now < lot.startsAt) return { error: [409, 'As vendas deste lote ainda não iniciaram.'] as const }
        if (lot.endsAt && now > lot.endsAt) return { error: [409, 'As vendas deste lote já foram encerradas.'] as const }

        // Incremento condicional atômico impede overselling concorrente.
        const maxSoldBefore = lot.capacity - p.quantity
        if (maxSoldBefore < 0) return { error: [409, 'Quantidade solicitada excede a capacidade do lote.'] as const }
        const reserved = await tx.lot.updateMany({
          where: { id: p.lotId, status: 'ativo', sold: { lte: maxSoldBefore } },
          data: { sold: { increment: p.quantity } },
        })
        if (reserved.count !== 1) return { error: [409, 'Estoque insuficiente neste lote.'] as const }

        computedGross = lot.priceCents * p.quantity
      } else {
        if (p.grossCents === undefined) return { error: [400, 'Informe o lote ou o valor bruto da venda.'] as const }
        computedGross = p.grossCents
      }

      if (!Number.isSafeInteger(computedGross) || computedGross > MAX_INT4) {
        return { error: [400, 'Valor da venda fora do limite permitido.'] as const }
      }
      if (p.feeCents > computedGross) {
        return { error: [400, 'A taxa não pode ser maior que o valor bruto.'] as const }
      }
      // `netCents` é sempre calculado no servidor — nunca confiado do cliente.
      const computedNet = computedGross - p.feeCents

      const attribution = p.attributionSessionKey
        ? await tx.trackingAttribution.findUnique({ where: { sessionKey: p.attributionSessionKey } })
        : null
      if (p.attributionSessionKey && (!attribution || attribution.eventId !== p.eventId || attribution.producerId !== producerId || attribution.expiresAt < new Date() || attribution.status === 'converted')) {
        return { error: [400, 'Sessão UTM inválida, expirada ou já convertida para esta venda.'] as const }
      }

      const order = await tx.order.create({
        data: {
          code: p.code,
          buyerName: p.buyerName,
          buyerEmail: p.buyerEmail.toLowerCase(),
          buyerDocument: p.buyerDocument,
          channel: p.channel,
          paymentMethod: p.paymentMethod,
          status: p.status,
          quantity: p.quantity,
          grossCents: computedGross,
          feeCents: p.feeCents,
          netCents: computedNet,
          eventId: p.eventId,
          producerId,
        },
      })

      const baseUnit = Math.floor(computedGross / p.quantity)
      const remainder = computedGross - baseUnit * p.quantity
      for (let i = 0; i < p.quantity; i++) {
        await tx.ticket.create({
          data: {
            code: `${p.code}-T${i + 1}`,
            priceCents: baseUnit + (i === 0 ? remainder : 0),
            producerId,
            eventId: p.eventId,
            orderId: order.id,
            lotId: p.lotId,
          },
        })
      }

      const nextAvailable = Math.max(0, event.available - p.quantity)
      const totalCap = event.sales + p.quantity + nextAvailable
      const nextOccupancy = totalCap > 0 ? Number((((event.sales + p.quantity) / totalCap) * 100).toFixed(2)) : event.occupancy
      await tx.event.update({
        where: { id: p.eventId },
        data: {
          sales: { increment: p.quantity },
          totalCents: { increment: computedGross },
          available: nextAvailable,
          occupancy: nextOccupancy,
        },
      })

      await tx.financialTransaction.create({
        data: {
          code: `FIN-${p.code}`,
          type: 'entrada',
          category: 'venda',
          description: `Venda ${p.code}`,
          amountCents: computedNet,
          status: p.status === 'pago' ? 'liquidado' : 'pendente',
          producerId,
          eventId: p.eventId,
          orderId: order.id,
        },
      })

      if (attribution) {
        await tx.trackingAttribution.update({
          where: { id: attribution.id },
          data: {
            status: 'converted',
            orderId: order.id,
            customerName: p.buyerName,
            customerEmail: p.buyerEmail.toLowerCase(),
            cartValueCents: computedGross,
            lastActivityAt: new Date(),
            convertedAt: new Date(),
          },
        })
        await tx.trackingJourneyAction.create({
          data: {
            action: 'finalized',
            orderCode: p.code,
            customerName: p.buyerName,
            customerEmail: p.buyerEmail.toLowerCase(),
            ticketSummary: `${p.quantity} ingresso(s)`,
            amountCents: computedGross,
            trackingLinkId: attribution.trackingLinkId,
            producerId,
            eventId: p.eventId,
          },
        })
        await tx.trackingLink.update({ where: { id: attribution.trackingLinkId }, data: { conversions: { increment: 1 } } })
      }
      return { order }
    }),
  )

  if ('error' in outcome && outcome.error) return res.status(outcome.error[0]).json({ message: outcome.error[1] })
  await audit(req, req.auth!.id, producerId, 'create', 'order', String(outcome.order.id), { code: p.code, grossCents: outcome.order.grossCents })
  res.status(201).json(outcome.order)
})

ordersRouter.patch('/:id/status', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const { status } = z.object({ status: z.enum(['pago', 'cancelado', 'estornado']) }).parse(req.body)
  const initial = await prisma.order.findUnique({ where: { id }, include: { tickets: { select: { id: true, lotId: true } } } })
  if (!initial || !ownsProducer(req, initial.producerId)) return res.status(404).json({ message: 'Venda não encontrada.' })

  const outcome = await withProducerLock(initial.producerId, () =>
    prisma.$transaction(async tx => {
      const existing = await tx.order.findUnique({ where: { id }, include: { tickets: { select: { id: true, lotId: true } } } })
      if (!existing) return { error: [404, 'Venda não encontrada.'] as const }
      if (!(ORDER_FLOW[existing.status] ?? []).includes(status)) {
        return { error: [409, `Uma venda "${existing.status}" não pode passar para "${status}".`] as const }
      }

      if (existing.status === 'pago' && (status === 'cancelado' || status === 'estornado')) {
        const bal = await balanceOf(existing.producerId, tx)
        if (bal.balanceCents < existing.netCents) {
          return { error: [409, 'Saldo disponível insuficiente para estornar/cancelar esta venda (repasses já comprometidos).'] as const }
        }
      }

      const claimed = await tx.order.updateMany({ where: { id, status: existing.status }, data: { status } })
      if (claimed.count !== 1) return { error: [409, 'Status alterado simultaneamente. Atualize e tente novamente.'] as const }

      if (status === 'pago') {
        await tx.financialTransaction.updateMany({ where: { orderId: id }, data: { status: 'liquidado', occurredAt: new Date() } })
      } else {
        // Cancelamento ou estorno: invalida ingressos, devolve estoque do lote, ajusta evento e cancela lançamento financeiro.
        await tx.financialTransaction.updateMany({ where: { orderId: id }, data: { status: 'cancelado' } })
        await tx.ticket.updateMany({ where: { orderId: id }, data: { status: 'cancelado' } })

        const byLot = new Map<number, number>()
        for (const t of existing.tickets) {
          if (t.lotId) byLot.set(t.lotId, (byLot.get(t.lotId) ?? 0) + 1)
        }
        for (const [lotId, qty] of byLot) {
          const lot = await tx.lot.findUnique({ where: { id: lotId }, select: { sold: true } })
          if (lot) {
            await tx.lot.update({ where: { id: lotId }, data: { sold: Math.max(0, lot.sold - qty) } })
          }
        }

        const ev = await tx.event.findUnique({ where: { id: existing.eventId }, select: { sales: true, totalCents: true, available: true } })
        if (ev) {
          const nextSales = Math.max(0, ev.sales - existing.quantity)
          const nextTotal = Math.max(0, ev.totalCents - existing.grossCents)
          const nextAvail = ev.available + existing.quantity
          const totalCap = nextSales + nextAvail
          await tx.event.update({
            where: { id: existing.eventId },
            data: {
              sales: nextSales,
              totalCents: nextTotal,
              available: nextAvail,
              occupancy: totalCap > 0 ? Number(((nextSales / totalCap) * 100).toFixed(2)) : 0,
            },
          })
        }
      }

      const updated = await tx.order.findUnique({ where: { id } })
      return { updated, from: existing.status }
    }),
  )

  if ('error' in outcome && outcome.error) return res.status(outcome.error[0]).json({ message: outcome.error[1] })
  await audit(req, req.auth!.id, initial.producerId, 'status', 'order', String(id), { de: outcome.from, para: status })
  res.json(outcome.updated)
})
