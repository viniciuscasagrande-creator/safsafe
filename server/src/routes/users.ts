import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { globalAdmin } from '../auth.js'
import { audit } from '../audit.js'
import { forgetUser, requireAuth, type AuthRequest } from '../middleware/auth.js'
import { MAX_PASSWORD_BYTES, checkPassword, getPolicy } from '../security.js'

export const usersRouter = Router()
usersRouter.use(requireAuth)

const roles = ['admin-master', 'admin', 'producer-admin', 'producer-finance', 'producer-operation', 'producer-marketing', 'viewer'] as const
const globalRoles = ['admin-master', 'admin']
const select = { id: true, name: true, email: true, role: true, producerId: true, status: true, lastLogin: true, lockedUntil: true }

/** Quem pode gerenciar usuários: admins globais (todos) e producer-admin (só da própria produtora). */
function canManage(req: AuthRequest) { return globalAdmin(req.auth!.role) || req.auth!.role === 'producer-admin' }
/** Só o Admin Master cria/edita perfis globais; producer-admin nunca. */
function canGrant(req: AuthRequest, role: string) { return !globalRoles.includes(role) || req.auth!.role === 'admin-master' }

async function loadTarget(req: AuthRequest, id: number) {
  const target = await prisma.user.findUnique({ where: { id } })
  if (!target) return { error: [404, 'Usuário não encontrado.'] as const }
  if (!globalAdmin(req.auth!.role) && (!req.auth!.producerId || target.producerId !== req.auth!.producerId)) {
    return { error: [404, 'Usuário não encontrado.'] as const }
  }
  if (globalRoles.includes(target.role) && req.auth!.role !== 'admin-master') {
    return { error: [403, 'Só o Admin Master altera administradores.'] as const }
  }
  return { target }
}

async function resolveProducer(req: AuthRequest, role: string, producerId: number | null | undefined) {
  if (globalRoles.includes(role)) return { producerId: null }
  const target = globalAdmin(req.auth!.role) ? producerId ?? null : req.auth!.producerId ?? null
  if (!target) return { error: 'Selecione a produtora deste usuário.' }
  const prod = await prisma.producer.findUnique({ where: { id: target } })
  if (!prod) return { error: 'Produtora não encontrada.' }
  if (prod.status !== 'ativo') return { error: 'Não é possível vincular usuário a uma produtora inativa.' }
  return { producerId: target }
}

usersRouter.get('/', async (req: AuthRequest, res) => {
  if (!canManage(req)) return res.status(403).json({ message: 'Sem permissão.' })
  const where = globalAdmin(req.auth!.role) ? {} : { producerId: req.auth!.producerId ?? -1 }
  res.json(await prisma.user.findMany({ where, select, orderBy: { name: 'asc' } }))
})

usersRouter.post('/', async (req: AuthRequest, res) => {
  if (!canManage(req)) return res.status(403).json({ message: 'Sem permissão.' })
  const p = z.object({
    name: z.string().trim().min(2, 'informe o nome').max(120),
    email: z.string().trim().email('e-mail inválido').max(254),
    password: z.string().min(1, 'informe a senha').max(MAX_PASSWORD_BYTES),
    role: z.enum(roles),
    producerId: z.number().int().positive().nullable().optional(),
  }).parse(req.body)
  if (!canGrant(req, p.role)) return res.status(403).json({ message: 'Perfil não permitido para você.' })
  const weak = checkPassword(p.password, await getPolicy())
  if (weak) return res.status(400).json({ message: weak })
  const prod = await resolveProducer(req, p.role, p.producerId)
  if ('error' in prod) return res.status(400).json({ message: prod.error })
  const email = p.email.toLowerCase()
  if (await prisma.user.findUnique({ where: { email } })) return res.status(409).json({ message: 'Já existe um usuário com este e-mail.' })
  const u = await prisma.user.create({
    data: { name: p.name, email, passwordHash: await bcrypt.hash(p.password, 12), role: p.role, producerId: prod.producerId },
    select,
  })
  await audit(req, req.auth!.id, prod.producerId, 'create', 'user', String(u.id), { role: u.role })
  res.status(201).json(u)
})

usersRouter.patch('/:id', async (req: AuthRequest, res) => {
  if (!canManage(req)) return res.status(403).json({ message: 'Sem permissão.' })
  const id = Number(req.params.id)
  const found = await loadTarget(req, id)
  if ('error' in found) return res.status(found.error![0]).json({ message: found.error![1] })
  const p = z.object({
    name: z.string().trim().min(2, 'informe o nome').max(120).optional(),
    role: z.enum(roles).optional(),
    producerId: z.number().int().positive().nullable().optional(),
    password: z.string().min(1).max(MAX_PASSWORD_BYTES).optional(),
  }).parse(req.body)
  const role = p.role ?? found.target.role
  if (p.password) {
    const weak = checkPassword(p.password, await getPolicy())
    if (weak) return res.status(400).json({ message: weak })
  }
  if (id === req.auth!.id && p.role && p.role !== found.target.role) return res.status(400).json({ message: 'Você não pode alterar o próprio perfil.' })
  if (!canGrant(req, role)) return res.status(403).json({ message: 'Perfil não permitido para você.' })
  const prod = await resolveProducer(req, role, p.producerId !== undefined ? p.producerId : found.target.producerId)
  if ('error' in prod) return res.status(400).json({ message: prod.error })

  const revoke = Boolean(p.password || role !== found.target.role || prod.producerId !== found.target.producerId)
  const u = await prisma.user.update({
    where: { id },
    data: {
      ...(p.name ? { name: p.name } : {}),
      role,
      producerId: prod.producerId,
      ...(p.password ? { passwordHash: await bcrypt.hash(p.password, 12) } : {}),
      ...(revoke ? { sessionsRevokedAt: new Date() } : {}),
    },
    select,
  })
  forgetUser(id)
  await audit(req, req.auth!.id, u.producerId, 'update', 'user', String(id), { name: p.name, role: p.role, producerId: p.producerId, passwordReset: !!p.password })
  res.json(u)
})

usersRouter.patch('/:id/status', async (req: AuthRequest, res) => {
  if (!canManage(req)) return res.status(403).json({ message: 'Sem permissão.' })
  const id = Number(req.params.id)
  if (id === req.auth!.id) return res.status(400).json({ message: 'Você não pode desativar a própria conta.' })
  const found = await loadTarget(req, id)
  if ('error' in found) return res.status(found.error![0]).json({ message: found.error![1] })
  const { status } = z.object({ status: z.enum(['ativo', 'inativo']) }).parse(req.body)
  // Desativar encerra as sessões abertas; reativar exige novo login de qualquer forma.
  const u = await prisma.user.update({ where: { id }, data: { status, ...(status === 'inativo' ? { sessionsRevokedAt: new Date() } : {}) }, select })
  forgetUser(id)
  await audit(req, req.auth!.id, found.target.producerId, 'status', 'user', String(id), { status })
  res.json(u)
})

usersRouter.post('/:id/revoke-sessions', async (req: AuthRequest, res) => {
  if (!canManage(req)) return res.status(403).json({ message: 'Sem permissão.' })
  const id = Number(req.params.id)
  let targetProducerId: number | null = req.auth!.producerId ?? null
  if (id !== req.auth!.id) {
    const found = await loadTarget(req, id)
    if ('error' in found) return res.status(found.error![0]).json({ message: found.error![1] })
    targetProducerId = found.target.producerId
  }
  await prisma.user.update({ where: { id }, data: { sessionsRevokedAt: new Date() } })
  forgetUser(id)
  await audit(req, req.auth!.id, targetProducerId, 'revoke-sessions', 'user', String(id))
  res.json({ ok: true })
})

usersRouter.post('/:id/unlock', async (req: AuthRequest, res) => {
  if (!canManage(req)) return res.status(403).json({ message: 'Sem permissão.' })
  const id = Number(req.params.id)
  const found = await loadTarget(req, id)
  if ('error' in found) return res.status(found.error![0]).json({ message: found.error![1] })
  const u = await prisma.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null }, select })
  await audit(req, req.auth!.id, found.target.producerId, 'unlock', 'user', String(id))
  res.json(u)
})
