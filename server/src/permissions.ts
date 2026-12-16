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
let inflight: Promise<void> | null = null

export async function loadOverrides(force = false) {
  if (!force && Date.now() - loadedAt < 60_000) return
  if (inflight && !force) return inflight
  inflight = (async () => {
    const rows = await prisma.rolePermission.findMany()
    overrides = new Map(rows.map(r => [`${r.role}|${r.module}|${r.action}`, r.allowed]))
    loadedAt = Date.now()
  })().finally(() => { inflight = null })
  return inflight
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

/** Rotas autenticadas que não pertencem a um módulo RBAC (fail-closed para qualquer outra). */
export const AUTH_BYPASS_BASES = ['/api/auth']

export function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.toLowerCase().replace(/\/+$/, '')
}

export function moduleOf(baseUrl: string): Module | null {
  const b = normalizeBaseUrl(baseUrl)
  return PREFIX.find(([p]) => b === p || b.startsWith(`${p}/`))?.[1] ?? null
}

/**
 * Classifica o método + caminho na ação RBAC correta, tratando endpoints POST
 * somente-leitura, ações operacionais e criação de sub-recursos sob :id.
 */
export function actionOf(method: string, path: string, baseUrl = ''): Action {
  const m = method.toUpperCase()
  const p = path.toLowerCase().replace(/\/+$/, '') || '/'
  const b = normalizeBaseUrl(baseUrl)

  if (m === 'GET' || m === 'HEAD' || m === 'OPTIONS') return 'view'
  if (m === 'DELETE') return 'delete'
  if (m === 'POST') {
    // POST somente-leitura (preview / validação sem mutação)
    if (b === '/api/growth' && (p === '/coupons/validate' || p === '/segments/preview')) return 'view'
    // Ações operacionais sem id na rota -> edit
    if (
      (b === '/api/pos' && p === '/terminals/sync') ||
      (b === '/api/automation' && p === '/recoveries/process-queue') ||
      (b === '/api/finance/reconciliation' && p === '/auto') ||
      (b === '/api/marketing' && p === '/utm/abandon-sweep')
    ) return 'edit'
    // Criação de sub-recursos sob :id -> create
    if (
      (b === '/api/support' && /^\/tickets\/\d+\/messages$/.test(p)) ||
      (b === '/api/finance/reconciliation' && /^\/\d+\/create-expense$/.test(p))
    ) return 'create'

    if (!p.split('/').some(seg => /^\d+$/.test(seg))) return 'create'
  }
  return 'edit'
}

export function isOpenRead(baseUrl: string, action: Action) {
  return action === 'view' && OPEN_READS.includes(normalizeBaseUrl(baseUrl))
}

/**
 * Permite que `producer-operation` (PDV/Operação) valide e resgate cupons sem abrir todo o módulo Marketing.
 */
export function isOperationCouponAccess(role: string, baseUrl: string, method: string, path: string): boolean {
  if (role !== 'producer-operation') return false
  if (normalizeBaseUrl(baseUrl) !== '/api/growth' || method.toUpperCase() !== 'POST') return false
  const p = path.toLowerCase().replace(/\/+$/, '')
  if (p === '/coupons/validate') return allowed(role, 'pos', 'view')
  if (/^\/coupons\/\d+\/redeem$/.test(p)) return allowed(role, 'pos', 'edit')
  return false
}

export const MODULE_LABEL: Record<Module, string> = {
  events: 'Eventos', participants: 'Participantes', pos: 'POS / PDV', finance: 'Financeiro', marketing: 'Marketing', sac: 'Atendimento / SAC', admin: 'Administração',
}
export const ACTION_LABEL: Record<Action, string> = { view: 'visualizar', create: 'criar', edit: 'editar', delete: 'excluir' }
