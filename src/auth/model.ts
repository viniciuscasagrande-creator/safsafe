export type Role =
  | 'admin-master'
  | 'admin'
  | 'producer-admin'
  | 'producer-finance'
  | 'producer-operation'
  | 'producer-marketing'
  | 'viewer'

export type Producer = {
  id: number
  name: string
  document: string
  status: 'ativo' | 'inativo'
  _count?: { events: number; users: number }
}

export type AppUser = {
  id: number
  name: string
  email: string
  role: Role
  producerId: number | null
  status: 'ativo' | 'inativo'
  lastLogin?: string
  lockedUntil?: string | null
  /** Matriz efetiva vinda do servidor (login e /auth/me). */
  permissions?: Record<string, Record<'view' | 'create' | 'edit' | 'delete', boolean>>
}

export const roleLabel: Record<Role, string> = {
  'admin-master': 'Admin Master',
  admin: 'Admin',
  'producer-admin': 'Produtor Admin',
  'producer-finance': 'Produtor Financeiro',
  'producer-operation': 'Produtor Operacional',
  'producer-marketing': 'Produtor Marketing',
  viewer: 'Somente leitura',
}

export function isGlobalAdmin(user: AppUser) {
  return user.role === 'admin-master' || user.role === 'admin'
}

const areaModule = {
  events: 'events',
  finance: 'finance',
  pos: 'pos',
  admin: 'admin',
  marketing: 'marketing',
  remarketing: 'marketing',
  sac: 'sac',
} as const

/** Ação permitida pela matriz do servidor (fail-closed quando a matriz não estiver presente para não-masters). */
export function can(user: AppUser, module: string, action: 'view' | 'create' | 'edit' | 'delete' = 'view') {
  if (user.role === 'admin-master') return true
  if (!user.permissions) return false
  return !!user.permissions[module]?.[action]
}

export function canAccess(user: AppUser, area: 'events' | 'finance' | 'pos' | 'admin' | 'marketing' | 'remarketing' | 'sac') {
  // A matriz só restringe: o perfil precisa ter a área pela regra base E ter "visualizar" liberado.
  return baseAccess(user, area) && can(user, areaModule[area], 'view')
}

function baseAccess(user: AppUser, area: 'events' | 'finance' | 'pos' | 'admin' | 'marketing' | 'remarketing' | 'sac') {
  if (isGlobalAdmin(user)) return true
  if (area === 'admin') return user.role === 'producer-admin'
  if (area === 'finance') return ['producer-admin', 'producer-finance', 'viewer'].includes(user.role)
  if (area === 'pos') return ['producer-admin', 'producer-operation', 'viewer'].includes(user.role)
  if (area === 'marketing' || area === 'remarketing') return ['producer-admin', 'producer-marketing', 'viewer'].includes(user.role)
  if (area === 'sac') return ['producer-admin', 'producer-operation', 'viewer'].includes(user.role)
  // Eventos (leitura alimenta filtros de todos os módulos, inclusive producer-finance)
  return ['producer-admin', 'producer-finance', 'producer-operation', 'producer-marketing', 'viewer'].includes(user.role)
}

/** Páginas administrativas exclusivas de administradores globais. */
export const GLOBAL_ADMIN_ONLY_PAGES = new Set(['global-dashboard', 'admin-producers', 'admin-permissions', 'admin-security'])

/** Páginas que exigem permissão específica para abrir. */
const PAGE_ACTION: Record<string, [string, 'view' | 'create' | 'edit']> = {
  'new-event': ['events', 'create'],
  'edit-event': ['events', 'edit'],
  'marketing-create': ['marketing', 'create'],
  'sac-new': ['sac', 'create'],
  participants: ['participants', 'view'],
  facial: ['participants', 'view'],
}

export function pageAllowed(user: AppUser, page: string) {
  if (GLOBAL_ADMIN_ONLY_PAGES.has(page) && !isGlobalAdmin(user)) return false
  const need = PAGE_ACTION[page]
  return !need || can(user, need[0], need[1])
}
