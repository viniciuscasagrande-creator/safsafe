export type Role = 'admin-master' | 'admin' | 'producer-admin' | 'producer-finance' | 'producer-operation' | 'producer-marketing' | 'viewer'
export type Producer = { id:number; name:string; document:string; status:'ativo'|'inativo' }
export type AppUser = {
  id:number; name:string; email:string; password?:string; role:Role; producerId:number|null;
  status:'ativo'|'inativo'; lastLogin?:string; lockedUntil?:string|null
  /** Matriz efetiva vinda do servidor (login e /auth/me). Ausente no modo demonstração. */
  permissions?:Record<string,Record<'view'|'create'|'edit'|'delete',boolean>>
}

export const producers:Producer[] = [
  {id:1,name:'DiskIngressos Produções',document:'12.345.678/0001-90',status:'ativo'},
  {id:2,name:'FEP Eventos',document:'98.765.432/0001-10',status:'ativo'},
]

export const seedUsers:AppUser[] = [
  {id:1,name:'Administrador Master',email:'admin@diskingressos.com.br',password:'Admin@123',role:'admin-master',producerId:null,status:'ativo',lastLogin:'26/08/2026 17:44'},
  {id:2,name:'Vinicius Casagrande',email:'vinicius@diskingressos.com.br',password:'Produtor@123',role:'producer-admin',producerId:1,status:'ativo',lastLogin:'26/08/2026 16:52'},
  {id:3,name:'Financeiro FEP',email:'financeiro@fep.com.br',password:'Financeiro@123',role:'producer-finance',producerId:2,status:'ativo',lastLogin:'25/08/2026 09:12'},
  {id:4,name:'Marketing Disk',email:'marketing@diskingressos.com.br',password:'Marketing@123',role:'producer-marketing',producerId:1,status:'ativo'},
  {id:5,name:'Operação Disk',email:'operacao@diskingressos.com.br',password:'Operacao@123',role:'producer-operation',producerId:1,status:'ativo'},
  {id:6,name:'Consulta Disk',email:'consulta@diskingressos.com.br',password:'Consulta@123',role:'viewer',producerId:1,status:'ativo'},
]

export const roleLabel:Record<Role,string> = {
  'admin-master':'Admin Master','admin':'Admin','producer-admin':'Produtor Admin','producer-finance':'Produtor Financeiro',
  'producer-operation':'Produtor Operacional','producer-marketing':'Produtor Marketing','viewer':'Somente leitura'
}

export function isGlobalAdmin(user:AppUser){return user.role==='admin-master'||user.role==='admin'}
const areaModule={events:'events',finance:'finance',pos:'pos',admin:'admin',marketing:'marketing',remarketing:'marketing',sac:'sac'} as const
/** Ação permitida pela matriz do servidor. Sem matriz (demo), não restringe. */
export function can(user:AppUser, module:string, action:'view'|'create'|'edit'|'delete'='view'){
  if(user.role==='admin-master'||!user.permissions) return true
  return !!user.permissions[module]?.[action]
}
export function canAccess(user:AppUser, area:'events'|'finance'|'pos'|'admin'|'marketing'|'remarketing'|'sac'){
  // A matriz só restringe: o perfil precisa ter a área pela regra base E ter "visualizar" liberado.
  return baseAccess(user,area)&&can(user,areaModule[area],'view')
}
function baseAccess(user:AppUser, area:'events'|'finance'|'pos'|'admin'|'marketing'|'remarketing'|'sac'){
  if(isGlobalAdmin(user)) return true
  if(area==='admin') return user.role==='producer-admin'
  if(area==='finance') return ['producer-admin','producer-finance','viewer'].includes(user.role)
  if(area==='pos') return ['producer-admin','producer-operation','viewer'].includes(user.role)
  if(area==='marketing'||area==='remarketing') return ['producer-admin','producer-marketing','viewer'].includes(user.role)
  if(area==='sac') return ['producer-admin','producer-operation','viewer'].includes(user.role)
  return ['producer-admin','producer-operation','producer-marketing','viewer'].includes(user.role)
}

/** Páginas que só fazem sentido com permissão de escrita (abrir formulário de criação/edição). */
const PAGE_ACTION:Record<string,[string,'create'|'edit']>={
  'new-event':['events','create'],'edit-event':['events','edit'],'marketing-create':['marketing','create'],'sac-new':['sac','create'],
}
export function pageAllowed(user:AppUser,page:string){const need=PAGE_ACTION[page];return !need||can(user,need[0],need[1])}
