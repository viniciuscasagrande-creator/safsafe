import type { ComponentType } from 'react'
import {
  Activity, ArrowLeft, BarChart3, CalendarDays, ChevronRight, CircleGauge, FileBarChart2,
  Link2, MapPin, Megaphone, MousePointerClick, ScanLine, ScrollText, Settings2, ShieldCheck,
  Tags, Ticket, UserCog, Users, WalletCards, Waves
} from 'lucide-react'
import { can, canAccess, type AppUser } from '../../auth/model'
import type { EventItem } from '../../data/events'
import type { PageKey } from './ModuleSidebar'

type Item = { key: PageKey; label: string; icon: ComponentType<{ size?: number }> }
type Props = { event: EventItem; page: PageKey; onNavigate: (page: PageKey) => void; onBack: () => void; canAdmin?: boolean; user?: AppUser }

const eventItems: Item[] = [
  { key: 'event-dashboard', label: 'Dashboard', icon: CircleGauge },
  { key: 'event-tickets', label: 'Consultar Ingresso', icon: Ticket },
  { key: 'event-courtesy', label: 'Cortesias', icon: Tags },
  { key: 'event-reports', label: 'Relatórios', icon: FileBarChart2 },
  { key: 'event-details', label: 'Detalhes', icon: Settings2 },
]
const marketingSettings: Item[] = [
  { key: 'event-pixel', label: 'Pixel GA', icon: ScanLine },
  { key: 'event-utm', label: 'Central UTM & Conversões', icon: Link2 },
  { key: 'event-ga4', label: 'Analytics GA4', icon: BarChart3 },
  { key: 'event-traffic', label: 'Tráfego Site', icon: MousePointerClick },
  { key: 'event-meta-ads', label: 'Campanhas Meta Ads', icon: Megaphone },
]
const remarketingItem: Item = { key: 'event-remarketing', label: 'Remarketing', icon: Waves }
const adminItems: Item[] = [
  { key: 'event-users', label: 'Usuários', icon: Users },
  { key: 'event-audit', label: 'Logs', icon: ScrollText },
  { key: 'event-permissions', label: 'Permissões', icon: ShieldCheck },
]

export default function EventContextSidebar({ event, page, onNavigate, onBack, canAdmin = true, user }: Props) {
  const showMarketing = !user || canAccess(user, 'marketing')
  const showRemarketing = !user || canAccess(user, 'remarketing')
  const showParticipants = !user || can(user, 'participants', 'view')
  const showEvents = !user || canAccess(user, 'events')
  const visibleSettings = [
    ...(showMarketing ? marketingSettings : []),
    ...(showRemarketing ? [remarketingItem] : []),
  ]

  return (
    <aside className="module-sidebar event-context-sidebar">
      <button type="button" className="back-module event-back" onClick={onBack}>
        <ArrowLeft size={20} /><span>Voltar</span><i><ArrowLeft size={15} /><ChevronRight size={15} /></i>
      </button>
      <div className="event-context-summary">
        <div className={`event-context-cover ${event.cover}`}><span>{event.code}</span></div>
        <div className="event-context-copy">
          <strong>{event.code} - {event.title}</strong>
          <span><MapPin size={12} />{event.venue}</span>
          <span><CalendarDays size={12} />{event.date}</span>
        </div>
      </div>
      <nav className="module-nav event-context-nav">
        <p className="module-caption">EVENTO</p>
        {eventItems.map(item => <Nav key={item.key} item={item} page={page} onNavigate={onNavigate} />)}
        {visibleSettings.length > 0 && (
          <>
            <div className="nav-divider" />
            <p className="module-caption">CONFIGURAÇÕES</p>
            {visibleSettings.map(item => <Nav key={item.key} item={item} page={page} onNavigate={onNavigate} />)}
          </>
        )}
        {canAdmin && (
          <>
            <div className="nav-divider" />
            <p className="module-caption">ADMINISTRAÇÃO</p>
            {adminItems.map(item => <Nav key={item.key} item={item} page={page} onNavigate={onNavigate} />)}
          </>
        )}
        <div className="nav-divider" />
        {showEvents && <button type="button" className="module-nav-item" onClick={() => onNavigate('lots')}><WalletCards size={19} /><span>Configurar Lotes</span></button>}
        {showParticipants && <button type="button" className="module-nav-item" onClick={() => onNavigate('participants')}><UserCog size={19} /><span>Participantes</span></button>}
        {showEvents && <button type="button" className="module-nav-item" onClick={() => onNavigate('operations')}><Activity size={19} /><span>Núcleo Operacional</span></button>}
      </nav>
    </aside>
  )
}

function Nav({ item, page, onNavigate }: { item: Item; page: PageKey; onNavigate: (p: PageKey) => void }) {
  const Icon = item.icon
  return (
    <button type="button" className={`module-nav-item ${page === item.key ? 'active' : ''}`} onClick={() => onNavigate(item.key)}>
      <Icon size={20} /><span>{item.label}</span>
    </button>
  )
}
