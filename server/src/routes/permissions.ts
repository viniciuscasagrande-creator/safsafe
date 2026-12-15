import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../prisma.js'
import { audit } from '../audit.js'
import { requireAuth, requireRoles, type AuthRequest } from '../middleware/auth.js'
import { ACTIONS, MODULES, MODULE_LABEL, ROLES, ceiling, describeRole, loadOverrides, LOCKED } from '../permissions.js'

export const permissionsRouter = Router()
permissionsRouter.use(requireAuth)

/** Admin Master edita todos os perfis; Admin edita só os perfis de produtora. */
const editableRoles = (actor: string) => ROLES.filter(r => r !== 'admin-master' && (actor === 'admin-master' || r !== 'admin'))

permissionsRouter.get('/', requireRoles('admin-master', 'admin'), async (req: AuthRequest, res) => {
  await loadOverrides(true)
  res.json({
    modules: MODULES.map(m => ({ key: m, label: MODULE_LABEL[m] })),
    actions: ACTIONS,
    locked: LOCKED,
    editableRoles: editableRoles(req.auth!.role),
    roles: Object.fromEntries(ROLES.map(r => [r, describeRole(r)])),
  })
})

const changeSchema = z.object({
  role: z.enum(ROLES), changes: z.array(z.object({ module: z.enum(MODULES), action: z.enum(ACTIONS), allowed: z.boolean() })).max(200),
})

permissionsRouter.put('/', requireRoles('admin-master', 'admin'), async (req: AuthRequest, res) => {
  const { role, changes } = changeSchema.parse(req.body)
  if (!editableRoles(req.auth!.role).includes(role)) return res.status(403).json({ message: 'Você não pode alterar este perfil.' })
  const valid = changes.filter(c => ceiling(role, c.module, c.action) && !LOCKED.some(l => l.module === c.module && l.action === c.action))
  await prisma.$transaction(valid.map(c => c.allowed
    // Permitido é o padrão: remove a restrição em vez de gravar "true".
    ? prisma.rolePermission.deleteMany({ where: { role, module: c.module, action: c.action } })
    : prisma.rolePermission.upsert({
        where: { role_module_action: { role, module: c.module, action: c.action } },
        create: { role, module: c.module, action: c.action, allowed: false },
        update: { allowed: false },
      })))
  await loadOverrides(true)
  await audit(req, req.auth!.id, null, 'permissions.update', 'RolePermission', role, { changes: valid })
  res.json({ ok: true, applied: valid.length, ignored: changes.length - valid.length, role: describeRole(role) })
})

permissionsRouter.delete('/:role', requireRoles('admin-master', 'admin'), async (req: AuthRequest, res) => {
  const role = z.enum(ROLES).parse(req.params.role)
  if (!editableRoles(req.auth!.role).includes(role)) return res.status(403).json({ message: 'Você não pode alterar este perfil.' })
  const { count } = await prisma.rolePermission.deleteMany({ where: { role } })
  await loadOverrides(true)
  await audit(req, req.auth!.id, null, 'permissions.reset', 'RolePermission', role, { removed: count })
  res.json({ ok: true, role: describeRole(role) })
})
