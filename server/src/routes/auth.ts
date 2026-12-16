import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { signToken } from '../auth.js'
import { audit } from '../audit.js'
import { loadOverrides, matrixFor } from '../permissions.js'
import { MAX_PASSWORD_BYTES, getPolicy } from '../security.js'
import { createRateLimiter } from '../rateLimit.js'
import { forgetUser, requireAuth, type AuthRequest } from '../middleware/auth.js'

export const authRouter = Router()
const DUMMY_HASH = bcrypt.hashSync('usuario-inexistente', 12)

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: Number(process.env.LOGIN_RATE_LIMIT_MAX || 30),
  message: 'Muitas tentativas de acesso a partir deste endereço. Aguarde alguns minutos.',
})

authRouter.post('/login', loginLimiter, async (req, res) => {
  const parsed = z.object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(MAX_PASSWORD_BYTES),
  }).safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ message: 'Dados inválidos.' })

  const invalid = () => res.status(401).json({ message: 'E-mail ou senha inválidos.' })
  const email = parsed.data.email.toLowerCase()
  const user = await prisma.user.findUnique({ where: { email }, include: { producer: true } })

  // Mesmo custo de bcrypt com ou sem usuário, para não revelar quais e-mails existem pelo tempo de resposta.
  if (!user) {
    await bcrypt.compare(parsed.data.password, DUMMY_HASH)
    await audit(req, null, null, 'login.failed', 'auth', email, { reason: 'not-found' }, 'failed')
    return invalid()
  }

  const policy = await getPolicy()
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    await bcrypt.compare(parsed.data.password, DUMMY_HASH)
    const min = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000)
    return res.status(423).json({
      message: `Acesso bloqueado por excesso de tentativas. Tente novamente em ${min} min ou peça o desbloqueio ao administrador.`,
    })
  }

  if (!(await bcrypt.compare(parsed.data.password, user.passwordHash))) {
    // Incremento atômico evita bypass de bloqueio por tentativas simultâneas (TOCTOU).
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { failedLogins: { increment: 1 } },
      select: { failedLogins: true },
    })
    const lock = policy.lockoutEnabled && updated.failedLogins >= policy.lockoutAttempts
    if (lock) {
      await prisma.user.update({
        where: { id: user.id },
        data: { failedLogins: 0, lockedUntil: new Date(Date.now() + policy.lockoutMinutes * 60000) },
      })
    }
    await audit(req, user.id, user.producerId, lock ? 'login.locked' : 'login.failed', 'auth', String(user.id), { attempt: updated.failedLogins }, 'failed')
    if (lock) {
      return res.status(423).json({ message: `Muitas tentativas incorretas. Acesso bloqueado por ${policy.lockoutMinutes} min.` })
    }
    return invalid()
  }

  if (user.status !== 'ativo') {
    await audit(req, user.id, user.producerId, 'login.blocked', 'auth', String(user.id), { reason: 'user-inactive' }, 'failed')
    return invalid()
  }
  if (user.producerId !== null && user.producer?.status !== 'ativo') {
    await audit(req, user.id, user.producerId, 'login.blocked', 'auth', String(user.id), { reason: 'producer-inactive' }, 'failed')
    return res.status(403).json({ message: 'Sua produtora está inativa. Fale com o administrador.' })
  }

  const now = new Date()
  await prisma.user.update({ where: { id: user.id }, data: { lastLogin: now, failedLogins: 0, lockedUntil: null } })
  const safe = { id: user.id, name: user.name, email: user.email, role: user.role, producerId: user.producerId, status: user.status, lastLogin: now.toISOString() }
  await audit(req, user.id, user.producerId, 'login', 'auth')
  await loadOverrides()
  res.json({
    token: signToken({ id: user.id, name: user.name, email: user.email, role: user.role, producerId: user.producerId }, policy.sessionHours),
    user: { ...safe, permissions: matrixFor(user.role) },
  })
})

authRouter.post('/logout', requireAuth, async (req: AuthRequest, res) => {
  await prisma.user.update({ where: { id: req.auth!.id }, data: { sessionsRevokedAt: new Date() } })
  forgetUser(req.auth!.id)
  await audit(req, req.auth!.id, req.auth!.producerId ?? null, 'logout', 'auth', String(req.auth!.id))
  res.json({ ok: true })
})

authRouter.get('/me', requireAuth, async (req: AuthRequest, res) => {
  const u = await prisma.user.findUnique({
    where: { id: req.auth!.id },
    select: { id: true, name: true, email: true, role: true, producerId: true, status: true, lastLogin: true },
  })
  if (!u) return res.status(404).json({ message: 'Usuário não encontrado.' })
  await loadOverrides()
  res.json({ ...u, permissions: matrixFor(u.role) })
})
