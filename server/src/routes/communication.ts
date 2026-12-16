import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { requireAuth, type AuthRequest } from '../middleware/auth.js'
import { tenantProducerId, tenantWhere } from '../tenant.js'
import { audit } from '../audit.js'
import { normalizeContact } from './automation.js'

export const communicationRouter = Router()
communicationRouter.use(requireAuth)

communicationRouter.get('/summary', async (req: AuthRequest, res) => {
  const where = tenantWhere(req.auth!, req.query.producerId)
  const [channels, activeChannels, queued, sent, failed, optOuts] = await Promise.all([
    prisma.communicationChannel.count({ where }),
    prisma.communicationChannel.count({ where: { ...where, status: 'ativo' } }),
    prisma.automationExecution.count({ where: { ...where, status: 'agendado' } }),
    prisma.automationExecution.count({ where: { ...where, status: 'enviado' } }),
    prisma.automationExecution.count({ where: { ...where, status: 'falhou' } }),
    prisma.contactConsent.count({ where: { ...where, status: 'optout' } }),
  ])
  res.json({ channels, activeChannels, queued, sent, failed, optOuts })
})

communicationRouter.get('/channels', async (req: AuthRequest, res) => {
  const where = tenantWhere(req.auth!, req.query.producerId)
  res.json(await prisma.communicationChannel.findMany({ where, orderBy: { type: 'asc' } }))
})

communicationRouter.patch('/channels/:id', async (req: AuthRequest, res) => {
  const id = Number(req.params.id)
  const where = tenantWhere(req.auth!, req.body?.producerId)
  const exists = await prisma.communicationChannel.findFirst({ where: { id, ...where } })
  if (!exists) return res.status(404).json({ message: 'Canal não encontrado.' })
  const parsed = z.object({
    status: z.enum(['ativo', 'inativo', 'pendente']).optional(),
    provider: z.string().trim().min(1).max(80).optional(),
    sender: z.string().trim().max(160).optional(),
  }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: 'Dados inválidos.' })
  const updated = await prisma.communicationChannel.update({ where: { id }, data: parsed.data })
  await audit(req, req.auth!.id, exists.producerId, 'communication.channel.update', 'CommunicationChannel', String(id), parsed.data)
  res.json(updated)
})

communicationRouter.get('/queue', async (req: AuthRequest, res) => {
  const where = tenantWhere(req.auth!, req.query.producerId)
  res.json(await prisma.automationExecution.findMany({
    where,
    include: { flow: { select: { name: true, trigger: true } } },
    orderBy: { scheduledAt: 'desc' },
    take: 100,
  }))
})

communicationRouter.get('/consents', async (req: AuthRequest, res) => {
  const where = tenantWhere(req.auth!, req.query.producerId)
  res.json(await prisma.contactConsent.findMany({ where, orderBy: { updatedAt: 'desc' }, take: 200 }))
})

communicationRouter.post('/consents', async (req: AuthRequest, res) => {
  const parsed = z.object({
    contact: z.string().trim().min(3).max(254),
    channel: z.enum(['whatsapp', 'email', 'sms']),
    status: z.enum(['optin', 'optout']),
    source: z.string().trim().max(60).default('sistema'),
  }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: 'Dados inválidos.' })
  const producerId = tenantProducerId(req.auth!, req.body?.producerId)
  if (!producerId) return res.status(400).json({ message: 'Selecione uma produtora.' })

  const contact = normalizeContact(parsed.data.contact, parsed.data.channel)
  const key = { producerId_contact_channel: { producerId, contact, channel: parsed.data.channel } }
  const row = await prisma.contactConsent.upsert({
    where: key,
    create: { ...parsed.data, contact, producerId },
    update: { status: parsed.data.status, source: parsed.data.source },
  })
  await audit(req, req.auth!.id, producerId, 'communication.consent.upsert', 'ContactConsent', String(row.id), { channel: row.channel, status: row.status })
  res.json(row)
})
