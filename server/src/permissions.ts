// Permissões por perfil × módulo × ação, aplicadas a toda rota autenticada (ver requireAuth).
//
// CEILING é o máximo que cada perfil pode ter: reflete o que o produto prevê para o perfil.
// A tela "Perfis e Permissões" só restringe dentro desse teto (tabela RolePermission);
// nunca concede além dele. Admin Master sempre tem tudo e não é editável.
import { prisma } from './prisma.js'

export const MODULES = ['events', 'participants', 'pos', 'finance', 'marketing', 'sac', 'admin'] as const
export const ACTIONS = ['view', 'create', 'edit', 'delete'] as const
export const ROLES = ['admin-master', 'admin', 'producer-admin', 'producer-finance', 'producer-operation', 'producer-marketing', 'viewer'] as const
export type Module = typeof MODULES[number]
export type Action = typeof ACTIONS[number]
export type Matrix = Record<Module, Record<Action, boolean>>

const all: Action[] = ['view', 'create', 'edit', 'delete']
const write: Action[] = ['view', 'create', 'edit']
const read: Action[] = ['view']

const CEILING: Record<string, Partial<Record<Module, Action[]>>> = {
  'admin-master': Object.fromEntries(MODULES.map(m => [m, all])),
  admin: Object.fromEntries(MODULES.map(m => [m, all])),
  'producer-admin': Object.fromEntries(MODULES.map(m => [m, all])),
  'producer-finance': { events: read, finance: write },
  'producer-operation': { events: write, participants: write, pos: write, sac: write },
  'producer-marketing': { events: read, participants: read, marketing: all },
  viewer: { events: read, participants: read, pos: read, finance: read, marketing: read, sac: read },
}

/** Células que nunca podem ser desligadas: a lista de eventos alimenta os filtros de todos os módulos. */
export const LOCKED: { module: Module; action: Action }[] = [{ module: 'events', action: 'view' }]
const isLocked = (m: Module, a: Action) => LOCKED.some(l => l.module === m && l.action === a)

export function ceiling(role: string, m: Module, a: Action) {
  return !!CEILING[role]?.[m]?.includes(a)
}

// Restrições gravadas (role|module|action -> allowed). Recarregadas após salvar.
let overrides = new Map<string, boolean>()
let loadedAt = 0
export async function loadOverrides(force = false) {
  if (!force && Date.now() - loadedAt < 60_000) return
  const rows = await prisma.rolePermission.findMany()
  overrides = new Map(rows.map(r => [`${r.role}|${r.module}|${r.action}`, r.allowed]))
  loadedAt = Date.now()
}

export function allowed(role: string, m: Module, a: Action) {
  if (role === 'admin-master') return true
  if (!ceiling(role, m, a)) return false
  if (isLocked(m, a)) return true
  return overrides.get(`${role}|${m}|${a}`) ?? true
}

export function matrixFor(role: string): Matrix {
  return Object.fromEntries(MODULES.map(m => [m, Object.fromEntries(ACTIONS.map(a => [a, allowed(role, m, a)]))])) as Matrix
}

/** Para a tela de administração: permitido, editável (dentro do teto e não travado) e padrão. */
export function describeRole(role: string) {
  return Object.fromEntries(MODULES.map(m => [m, Object.fromEntries(ACTIONS.map(a => [a, {
    allowed: allowed(role, m, a),
    editable: role !== 'admin-master' && ceiling(role, m, a) && !isLocked(m, a),
  }]))]))
}

// ---- Rota -> módulo / método -> ação ----
const PREFIX: [string, Module][] = [
  ['/api/events', 'events'], ['/api/lots', 'events'], ['/api/tickets', 'events'], ['/api/orders', 'events'], ['/api/operations', 'events'],
  ['/api/participants', 'participants'], ['/api/checkins', 'participants'],
  ['/api/pos', 'pos'],
  ['/api/finance', 'finance'],
  ['/api/marketing', 'marketing'], ['/api/automation', 'marketing'], ['/api/growth', 'marketing'], ['/api/communication', 'marketing'],
  ['/api/support', 'sac'],
  ['/api/users', 'admin'], ['/api/producers', 'admin'], ['/api/audit', 'admin'], ['/api/permissions', 'admin'], ['/api/security', 'admin'],
]

/** Leituras que qualquer usuário autenticado precisa (ex.: nome da própria produtora no topo). */
const OPEN_READS = ['/api/producers']

export function moduleOf(baseUrl: string): Module | null {
  return PREFIX.find(([p]) => baseUrl === p || baseUrl.startsWith(`${p}/`))?.[1] ?? null
}

/** GET = ver; DELETE = excluir; POST sem id na rota = criar; demais POST/PATCH/PUT = editar. */
export function actionOf(method: string, path: string): Action {
  const m = method.toUpperCase()
  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return 'view'
  if (m === 'DELETE') return 'delete'
  if (m === 'POST' && !path.split('/').some(seg => /^\d+$/.test(seg))) return 'create'
  return 'edit'
}

export function isOpenRead(baseUrl: string, action: Action) {
  return action === 'view' && OPEN_READS.includes(baseUrl)
}

export const MODULE_LABEL: Record<Module, string> = {
  events: 'Eventos', participants: 'Participantes', pos: 'POS / PDV', finance: 'Financeiro', marketing: 'Marketing', sac: 'Atendimento / SAC', admin: 'Administração',
}
export const ACTION_LABEL: Record<Action, string> = { view: 'visualizar', create: 'criar', edit: 'editar', delete: 'excluir' }
