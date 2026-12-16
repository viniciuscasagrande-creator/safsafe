import { Router } from 'express'
import { z } from 'zod'
import crypto from 'node:crypto'
import { prisma } from '../prisma.js'

export const trackingPublicRouter = Router()

const MAX_INT4 = 2_147_483_647

const eventSchema = z.object({
  sessionKey: z.string().trim().min(8).max(128),
  action: z.enum(['view_content', 'added', 'checkout', 'removed']),
  customerName: z.string().trim().max(120).optional().nullable(),
  customerEmail: z.string().trim().email().max(254).optional().nullable(),
  customerPhone: z.string().trim().max(32).optional().nullable(),
  ticketSummary: z.string().trim().max(240).optional().nullable(),
  amountCents: z.number().int().nonnegative().max(MAX_INT4).optional(),
})

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

trackingPublicRouter.post('/resolve/:code', async (req, res) => {
  const code = String(req.params.code || '').trim()
  if (!code || code.length > 64) return res.status(404).json({ message: 'Link rastreável não encontrado.' })

  const link = await prisma.trackingLink.findUnique({
    where: { code },
    include: { event: { select: { id: true, status: true } }, producer: { select: { status: true } } },
  })
  if (!link || !link.eventId || link.producer?.status !== 'ativo') {
    return res.status(404).json({ message: 'Link rastreável não encontrado.' })
  }
  if (!isSafeHttpUrl(link.destination)) {
    return res.status(400).json({ message: 'Destino do link inválido.' })
  }

  const sessionKey = crypto.randomBytes(18).toString('hex')
  const rawVisitor = typeof req.body?.visitorKey === 'string' ? req.body.visitorKey.trim().slice(0, 128) : ''
  const visitorKey = rawVisitor || null
  const now = new Date()
  const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)

  const attribution = await prisma.$transaction(async tx => {
    const created = await tx.trackingAttribution.create({
      data: {
        sessionKey,
        visitorKey,
        landingUrl: link.destination,
        trackingLinkId: link.id,
        producerId: link.producerId,
        eventId: link.eventId!,
        firstSeenAt: now,
        lastActivityAt: now,
        expiresAt,
      },
    })
    await tx.trackingLink.update({ where: { id: link.id }, data: { clicks: { increment: 1 } } })
    await tx.trackingJourneyAction.create({
      data: { action: 'view_content', trackingLinkId: link.id, producerId: link.producerId, eventId: link.eventId! },
    })
    return created
  })

  res.status(201).json({
    sessionKey,
    expiresAt,
    attributionId: attribution.id,
    destination: link.destination,
    utm: { source: link.source, medium: link.medium, campaign: link.campaign, content: link.content, term: link.term },
  })
})

trackingPublicRouter.post('/events', async (req, res) => {
  const parsed = eventSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: 'Evento de tracking inválido.', issues: parsed.error.issues })
  const body = parsed.data
  const attr = await prisma.trackingAttribution.findUnique({ where: { sessionKey: body.sessionKey } })
  if (!attr || attr.expiresAt < new Date() || attr.status === 'converted') {
    return res.status(404).json({ message: 'Sessão de atribuição inválida ou expirada.' })
  }

  const nextCartValue =
    body.action === 'removed'
      ? (body.amountCents !== undefined ? body.amountCents : 0)
      : (body.amountCents !== undefined ? body.amountCents : attr.cartValueCents)

  const row = await prisma.$transaction(async tx => {
    const action = await tx.trackingJourneyAction.create({
      data: {
        action: body.action,
        customerName: body.customerName || null,
        customerEmail: body.customerEmail ? body.customerEmail.toLowerCase() : null,
        ticketSummary: body.ticketSummary || null,
        amountCents: body.amountCents ?? 0,
        trackingLinkId: attr.trackingLinkId,
        producerId: attr.producerId,
        eventId: attr.eventId,
      },
    })
    await tx.trackingAttribution.update({
      where: { id: attr.id },
      data: {
        lastActivityAt: new Date(),
        customerName: body.customerName || attr.customerName,
        customerEmail: body.customerEmail ? body.customerEmail.toLowerCase() : attr.customerEmail,
        customerPhone: body.customerPhone || attr.customerPhone,
        cartValueCents: nextCartValue,
        status: 'active',
        abandonedAt: null,
      },
    })
    return action
  })
  res.status(201).json({ ok: true, action: row.action })
})
