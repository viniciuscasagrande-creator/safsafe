import { Router } from 'express'
import { z } from 'zod'
import { audit } from '../audit.js'
import { requireAuth, requireRoles, type AuthRequest } from '../middleware/auth.js'
import { describePassword, getPolicy, savePolicy } from '../security.js'

export const securityRouter = Router()
securityRouter.use(requireAuth)

// Leitura também para o Produtor Admin: a tela de usuários mostra a regra de senha.
securityRouter.get('/', requireRoles('admin-master', 'admin', 'producer-admin'), async (_req, res) => {
  const policy = await getPolicy()
  res.json({ policy, passwordRule: describePassword(policy) })
})

const schema = z.object({
  passwordMinLength: z.number().int().min(8, 'mínimo de 8 caracteres').max(64),
  passwordRequireMixed: z.boolean(),
  sessionHours: z.number().int().min(1, 'sessão de pelo menos 1 hora').max(24, 'sessão de no máximo 24 horas'),
  lockoutEnabled: z.boolean(),
  lockoutAttempts: z.number().int().min(3, 'pelo menos 3 tentativas').max(20),
  lockoutMinutes: z.number().int().min(1).max(1440),
})

securityRouter.put('/', requireRoles('admin-master', 'admin'), async (req: AuthRequest, res) => {
  const next = schema.parse(req.body)
  const before = await getPolicy(true)
  await savePolicy(next)
  const changed = Object.fromEntries(
    Object.entries(next)
      .filter(([k, v]) => before[k as keyof typeof before] !== v)
      .map(([k, v]) => [k, { de: before[k as keyof typeof before], para: v }]),
  )
  await audit(req, req.auth!.id, null, 'security.update', 'SecurityPolicy', '1', changed)
  res.json({ policy: next, passwordRule: describePassword(next) })
})
