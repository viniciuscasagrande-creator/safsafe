import { Building2, ShieldCheck, UserCog, ScrollText, LockKeyhole, ArrowRight } from 'lucide-react'
import { isGlobalAdmin, type AppUser } from '../../auth/model'
import type { PageKey } from '../../components/layout/ModuleSidebar'

const cards: [PageKey, string, string, any, boolean][] = [
  ['admin-users', 'Usuários e Acessos', 'Crie usuários, vincule produtoras e controle status.', UserCog, false],
  ['admin-producers', 'Produtoras', 'Cadastre produtoras e acompanhe situação da conta.', Building2, true],
  ['admin-permissions', 'Perfis e Permissões', 'Defina o que cada perfil pode visualizar e alterar.', ShieldCheck, true],
  ['admin-audit', 'Logs de Auditoria', 'Rastreie ações críticas executadas no sistema.', ScrollText, false],
  ['admin-security', 'Segurança', 'Políticas de senha, sessão e proteção de acesso.', LockKeyhole, true],
]

export default function AdminHubPage({ onNavigate, user }: { onNavigate: (p: PageKey) => void; user?: AppUser }) {
  const global = !user || isGlobalAdmin(user)
  const visible = cards.filter(([, , , , globalOnly]) => !globalOnly || global)

  return (
    <div className="admin-hub">
      <div className="admin-intro">
        <p className="eyebrow">ADMINISTRAÇÃO</p>
        <h2>Central Administrativa</h2>
        <p>Gerencie estrutura, acessos e segurança do ambiente multi-produtor.</p>
      </div>
      <div className="admin-card-grid">
        {visible.map(([key, title, desc, Icon]) => (
          <button type="button" className="admin-module-card" key={key} onClick={() => onNavigate(key)}>
            <span className="admin-card-icon"><Icon size={25} /></span>
            <span><strong>{title}</strong><small>{desc}</small></span>
            <ArrowRight className="admin-card-arrow" size={18} />
          </button>
        ))}
      </div>
    </div>
  )
}
