import { Command, LogOut, Search } from 'lucide-react'
import { isGlobalAdmin, roleLabel, type AppUser, type Producer } from '../../auth/model'

type Props = {
  query: string
  onQuery: (value: string) => void
  user: AppUser
  producers: Producer[]
  selectedProducer: number | 'all'
  onProducer: (v: number | 'all') => void
  onLogout: () => void
  onOpenPalette?: () => void
}

export default function Header({ query, onQuery, user, producers, selectedProducer, onProducer, onLogout, onOpenPalette }: Props) {
  return (
    <header className="topbar global-topbar">
      <div className="brand global-brand"><span className="brand-mark">Di</span><span>DiskIngressos</span></div>
      <div className="search-wrap global-search">
        <Search size={21} />
        <input value={query} onChange={e => onQuery(e.target.value)} placeholder="Buscar eventos..." aria-label="Buscar eventos" />
        {onOpenPalette && (
          <button type="button" className="palette-trigger" onClick={onOpenPalette} title="Ir para qualquer página (Ctrl+K)">
            <Command size={14} /> Ir para <kbd>Ctrl K</kbd>
          </button>
        )}
      </div>
      <div className="profile-area global-profile">
        {isGlobalAdmin(user) && (
          <select
            className="producer-switch"
            aria-label="Filtrar por produtora"
            value={selectedProducer}
            onChange={e => onProducer(e.target.value === 'all' ? 'all' : Number(e.target.value))}
          >
            <option value="all">Todas as produtoras</option>
            {producers.filter(p => p.status === 'ativo').map(p => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        )}
        <div className="avatar">
          {user.name.split(' ').map(x => x[0]).slice(0, 2).join('').toUpperCase()}
          <span className="online" />
        </div>
        <div className="profile-copy">
          <strong>{user.name}</strong>
          <small>{roleLabel[user.role]}</small>
        </div>
        <button type="button" className="logout-btn" onClick={onLogout} title="Sair" aria-label="Sair">
          <LogOut size={18} />
        </button>
      </div>
    </header>
  )
}
