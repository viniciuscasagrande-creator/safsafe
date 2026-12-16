import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { can, canAccess, isGlobalAdmin, pageAllowed, type AppUser } from '../../auth/model'
import {
  ArrowLeft, WalletCards, HandCoins, TrendingUp, ReceiptText, TrendingDown, Landmark, PenTool, Scale,
  ChartNoAxesCombined, Split, Brain, CreditCard, Settings, ShieldCheck, LayoutDashboard, Ticket,
  PlusSquare, SlidersHorizontal, Users, ScanFace, BarChart3, CircleGauge, MonitorSmartphone, ShoppingCart,
  LockKeyhole, MessageCircle, Megaphone, Repeat2, Building2, ChevronRight, UserCog, ScrollText,
  Mail, Tags, Bot, Target, QrCode, UsersRound, ShoppingBag, GitBranch, CreditCard as CreditCardIcon,
  UserRoundCheck, Headphones, Clock3, BookOpen, Link2, FileBarChart, Zap, FileSpreadsheet,
  ArrowDownLeft, ArrowUpRight, Percent, BookMarked, ClipboardList, Building, FileCheck, Sparkles,
  Layers, Lock, CheckCircle2, ChevronDown, ListTree, NotebookTabs, BookOpenText, CalendarCheck2, ArrowLeftRight,
  Search, Star, X, PanelLeftClose, PanelLeftOpen
} from 'lucide-react'

export type ModuleKey = 'events' | 'finance' | 'accounting' | 'pos' | 'facial' | 'admin' | 'marketing' | 'remarketing' | 'sac'

export type PageKey =
  | 'profile-dashboard' | 'global-dashboard' | 'events' | 'operations' | 'new-event' | 'lots' | 'participants' | 'edit-event' | 'event-dashboard'
  | 'event-tickets' | 'event-courtesy' | 'event-reports' | 'event-details' | 'event-pixel' | 'event-utm' | 'event-ga4' | 'event-traffic' | 'event-meta-ads' | 'event-remarketing' | 'event-users' | 'event-audit' | 'event-permissions'
  | 'facial'
  // FINANCEIRO
  | 'finance-dashboard' | 'finance-hub' | 'finance' | 'finance-statement' | 'finance-cashflow' | 'finance-receivables' | 'finance-payables'
  | 'finance-payouts' | 'finance-advance' | 'finance-reconciliation' | 'finance-bank-accounts' | 'finance-expenses' | 'finance-bordero' | 'finance-consolidated'
  | 'finance-spread' | 'finance-split' | 'finance-methods' | 'finance-reports' | 'finance-sales' | 'finance-bank' | 'finance-intelligence' | 'finance-custom' | 'finance-operators' | 'finance-negotiations' | 'finance-refunds'
  // CONTABILIDADE
  | 'accounting-dashboard' | 'accounting-chart' | 'accounting-journal' | 'accounting-ledger' | 'accounting-entries' | 'accounting-cost-centers'
  | 'accounting-reconciliation' | 'accounting-audit' | 'accounting-closing'
  | 'accounting-taxes' | 'accounting-nfse' | 'accounting-nfe' | 'accounting-sped' | 'accounting-obligations'
  | 'accounting-dre' | 'accounting-balance-sheet' | 'accounting-trial-balance' | 'accounting-cashflow' | 'accounting-journal-rep' | 'accounting-ledger-rep' | 'accounting-exports'
  | 'accounting-settings' | 'accounting-companies' | 'accounting-integrations'
  // POS & ADMIN & OUTROS
  | 'pos' | 'pos-terminals' | 'pos-sales' | 'pos-closing'
  | 'admin-hub' | 'admin-users' | 'admin-producers' | 'admin-permissions' | 'admin-audit' | 'admin-security'
  | 'marketing-hub' | 'marketing-dashboard' | 'marketing-campaigns' | 'marketing-create' | 'marketing-automations' | 'marketing-whatsapp' | 'marketing-email' | 'marketing-coupons' | 'marketing-links' | 'marketing-affiliates' | 'marketing-tracking' | 'marketing-communications' | 'marketing-reports'
  | 'remarketing-hub' | 'remarketing-dashboard' | 'remarketing-carts' | 'remarketing-audiences' | 'remarketing-segments' | 'remarketing-flows' | 'remarketing-whatsapp' | 'remarketing-email' | 'remarketing-payments' | 'remarketing-inactive' | 'remarketing-postevent' | 'remarketing-automation' | 'remarketing-reports'
  | 'sac-hub' | 'sac-dashboard' | 'sac-tickets' | 'sac-new' | 'sac-sla' | 'sac-integrations' | 'sac-knowledge' | 'sac-reports'

type Props = {
  module: ModuleKey
  page: PageKey
  onNavigate: (p: PageKey) => void
  onHome: () => void
  canAdmin?: boolean
  user?: AppUser
  favorites?: PageKey[]
  onToggleFavorite?: (p: PageKey) => void
  collapsed?: boolean
  onToggleCollapse?: () => void
}

type Item = {
  key: PageKey
  label: string
  icon: ComponentType<{ size?: number; strokeWidth?: number }>
  badge?: string
  tier?: 'standard' | 'advanced' | 'expert'
}

// 1. MENU PRINCIPAL
const mainItems: Item[] = [
  { key: 'profile-dashboard', label: 'Dashboard', icon: BarChart3 },
  { key: 'events', label: 'Todos os Eventos', icon: Ticket },
  { key: 'operations', label: 'Núcleo Operacional', icon: ChartNoAxesCombined },
  { key: 'new-event', label: 'Novo Evento', icon: PlusSquare },
  { key: 'lots', label: 'Configurar Lotes', icon: SlidersHorizontal },
  { key: 'participants', label: 'Participantes', icon: Users },
  { key: 'facial', label: 'Status Faciais', icon: ScanFace },
  { key: 'pos', label: 'Terminais POS', icon: MonitorSmartphone },
  { key: 'sac-hub', label: 'Atendimento / SAC', icon: Headphones },
  { key: 'marketing-hub', label: 'Marketing', icon: Megaphone },
  { key: 'remarketing-hub', label: 'Remarketing', icon: Repeat2 },
  { key: 'admin-hub', label: 'Administração', icon: Building2 },
]

// 2. FINANCEIRO
const financeItems: Item[] = [
  { key: 'finance-dashboard', label: 'Dashboard Financeiro', icon: BarChart3 },
  { key: 'finance', label: 'Saldos & Carteira', icon: WalletCards },
  { key: 'finance-statement', label: 'Extrato', icon: ReceiptText },
  { key: 'finance-cashflow', label: 'Fluxo de Caixa', icon: TrendingUp },
  { key: 'finance-receivables', label: 'Contas a Receber', icon: ArrowDownLeft, tier: 'advanced' },
  { key: 'finance-payables', label: 'Contas a Pagar', icon: ArrowUpRight, tier: 'advanced' },
  { key: 'finance-payouts', label: 'Repasses', icon: Landmark },
  { key: 'finance-advance', label: 'Antecipações', icon: Zap },
  { key: 'finance-reconciliation', label: 'Conciliação Bancária', icon: Scale, tier: 'advanced' },
  { key: 'finance-bank-accounts', label: 'Contas Bancárias', icon: Building },
  { key: 'finance-expenses', label: 'Despesas', icon: TrendingDown },
  { key: 'finance-bordero', label: 'Borderô', icon: FileSpreadsheet },
]

// 3. CONTABILIDADE
const accountingItems: Item[] = [
  { key: 'accounting-dashboard', label: 'Dashboard Contábil', icon: BarChart3 },
  { key: 'accounting-chart', label: 'Plano de Contas', icon: ListTree },
  { key: 'accounting-entries', label: 'Lançamentos', icon: NotebookTabs },
  { key: 'accounting-journal', label: 'Livro Diário', icon: BookOpenText },
  { key: 'accounting-ledger', label: 'Livro Razão', icon: BookMarked },
  { key: 'accounting-cost-centers', label: 'Centro de Custos', icon: Building2, tier: 'advanced' },
  { key: 'accounting-reconciliation', label: 'Conciliação Contábil', icon: Scale, tier: 'advanced' },
  { key: 'accounting-audit', label: 'Auditoria', icon: ShieldCheck, tier: 'expert' },
  { key: 'accounting-closing', label: 'Fechamento', icon: CalendarCheck2, tier: 'advanced' },
  { key: 'accounting-dre', label: 'DRE / Balancete', icon: FileSpreadsheet },
]

// 4. MARKETING
const marketingItems: Item[] = [
  { key: 'marketing-dashboard', label: 'Dashboard Marketing', icon: LayoutDashboard },
  { key: 'marketing-campaigns', label: 'Campanhas', icon: Target },
  { key: 'marketing-create', label: 'Criar Campanha', icon: PlusSquare },
  { key: 'marketing-automations', label: 'Automações', icon: Bot },
  { key: 'marketing-whatsapp', label: 'WhatsApp', icon: MessageCircle },
  { key: 'marketing-email', label: 'E-mail Marketing', icon: Mail },
  { key: 'marketing-coupons', label: 'Cupons e Promoções', icon: Tags },
  { key: 'marketing-links', label: 'Links, UTMs e QR Codes', icon: QrCode },
  { key: 'marketing-affiliates', label: 'Afiliados e Parceiros', icon: UsersRound },
  { key: 'marketing-tracking', label: 'Pixel & Analytics', icon: CircleGauge },
  { key: 'marketing-communications', label: 'Integrações de Comunicação', icon: Link2 },
  { key: 'marketing-reports', label: 'Relatórios', icon: FileBarChart },
]

// 5. REMARKETING
const remarketingItems: Item[] = [
  { key: 'remarketing-dashboard', label: 'Dashboard Remarketing', icon: LayoutDashboard },
  { key: 'remarketing-carts', label: 'Carrinhos Abandonados', icon: ShoppingCart },
  { key: 'remarketing-audiences', label: 'Públicos', icon: Users },
  { key: 'remarketing-segments', label: 'Segmentações', icon: GitBranch },
  { key: 'remarketing-flows', label: 'Fluxos de Recuperação', icon: Repeat2 },
  { key: 'remarketing-whatsapp', label: 'WhatsApp Remarketing', icon: MessageCircle },
  { key: 'remarketing-email', label: 'E-mail Remarketing', icon: Mail },
  { key: 'remarketing-payments', label: 'Recuperação de Pagamento', icon: CreditCardIcon },
  { key: 'remarketing-inactive', label: 'Clientes Inativos', icon: UserRoundCheck },
  { key: 'remarketing-postevent', label: 'Pós-Evento', icon: Clock3 },
  { key: 'remarketing-automation', label: 'Remarketing Automático', icon: Zap },
  { key: 'remarketing-reports', label: 'Relatórios', icon: FileBarChart },
]

export default function ModuleSidebar({ module, page, onNavigate, onHome, canAdmin = true, user, favorites = [], onToggleFavorite, collapsed = false, onToggleCollapse }: Props) {
  const [openFinance, setOpenFinance] = useState(module === 'finance')
  const [openAccounting, setOpenAccounting] = useState(module === 'accounting')
  const [openMarketing, setOpenMarketing] = useState(module === 'marketing')
  const [openRemarketing, setOpenRemarketing] = useState(module === 'remarketing')
  const [filter, setFilter] = useState('')
  useEffect(() => {
    if (module === 'finance') setOpenFinance(true)
    if (module === 'accounting') setOpenAccounting(true)
    if (module === 'marketing') setOpenMarketing(true)
    if (module === 'remarketing') setOpenRemarketing(true)
  }, [module])

  const showFinance = !user || canAccess(user, 'finance')
  const showEvents = !user || canAccess(user, 'events')
  const showMarketing = !user || canAccess(user, 'marketing')
  const showRemarketing = !user || canAccess(user, 'remarketing')
  const effectiveMain: Item[] = mainItems.map(it =>
    it.key === 'profile-dashboard' && user && isGlobalAdmin(user)
      ? { ...it, key: 'global-dashboard' as PageKey, label: 'Visão Global' }
      : it,
  )
  const visibleMain = effectiveMain.filter(it => {
    if (it.key === 'new-event' && user && !['producer-admin', 'admin-master', 'admin'].includes(user.role)) return false
    if (user && !pageAllowed(user, it.key)) return false
    if (it.key === 'admin-hub' && !canAdmin) return false
    if (['events', 'operations', 'lots'].includes(it.key) && !showEvents) return false
    // Módulos com permissão própria: não mostra o que o perfil não pode nem consultar.
    if (user && ['participants', 'facial'].includes(it.key) && !can(user, 'participants')) return false
    if (user && it.key === 'pos' && !canAccess(user, 'pos')) return false
    if (user && it.key === 'sac-hub' && !canAccess(user, 'sac')) return false
    if (it.key === 'marketing-hub' && !showMarketing) return false
    if (it.key === 'remarketing-hub' && !showRemarketing) return false
    return true
  })

  const term = normalize(filter.trim())
  const match = (it: Item) => !term || normalize(it.label).includes(term)
  const filtering = term.length > 0
  const allowed = (items: Item[]) => (user ? items.filter(it => pageAllowed(user, it.key)) : items)
  const sections = [
    { key: 'fin', label: 'Financeiro', items: showFinance ? allowed(financeItems) : [], open: openFinance, toggle: () => setOpenFinance(v => !v) },
    { key: 'acc', label: 'Contabilidade', items: showFinance ? allowed(accountingItems) : [], open: openAccounting, toggle: () => setOpenAccounting(v => !v) },
    { key: 'mkt', label: 'Marketing', items: showMarketing ? allowed(marketingItems) : [], open: openMarketing, toggle: () => setOpenMarketing(v => !v) },
    { key: 'rmk', label: 'Remarketing', items: showRemarketing ? allowed(remarketingItems) : [], open: openRemarketing, toggle: () => setOpenRemarketing(v => !v) },
  ]
  const allItems = [...visibleMain, ...sections.flatMap(s => s.items)]
  const favItems = favorites.map(k => allItems.find(i => i.key === k)).filter(Boolean) as Item[]
  const isActive = (it: Item) => page === it.key
    || (it.key === 'events' && ['edit-event', 'event-dashboard'].includes(page))
    || (it.key === 'finance-dashboard' && page === 'finance-hub')
  const nav = (it: Item, indent = false, prefix = '') => (
    <NavItem key={`${prefix}${it.key}`} item={it} active={isActive(it)} onNavigate={onNavigate} indent={indent}
      favorite={favorites.includes(it.key)} onToggleFavorite={onToggleFavorite} collapsed={collapsed} />
  )
  const mainMatches = visibleMain.filter(match)
  const anyMatch = mainMatches.length > 0 || sections.some(s => s.items.some(match))

  return (
    <aside className="module-sidebar">
      <div className="sidebar-top-bar">
        <button className="back-module" onClick={onHome} title="Início">
          <ArrowLeft size={18} />
          <span>Navegação</span>
        </button>
        {showEvents && showFinance && (
          <button
            type="button"
            className="sidebar-quick-swap"
            onClick={() => onNavigate(module === 'finance' ? 'events' : 'finance-dashboard')}
            title="Alternar Visão"
            aria-label="Alternar entre Eventos e Financeiro"
          >
            <ArrowLeftRight size={18} />
          </button>
        )}
      </div>

      <div className="nav-tools">
        <label className="nav-filter" title="Filtrar menu">
          <Search size={15} />
          <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="Filtrar menu" aria-label="Filtrar menu"
            onKeyDown={e => { if (e.key === 'Escape') setFilter('') }} />
          {filter && <button type="button" className="nav-clear" onClick={() => setFilter('')} aria-label="Limpar filtro"><X size={13} /></button>}
        </label>
        {onToggleCollapse && (
          <button type="button" className="nav-icon-btn" onClick={onToggleCollapse} title={collapsed ? 'Expandir menu' : 'Recolher menu'} aria-label={collapsed ? 'Expandir menu' : 'Recolher menu'}>
            {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
          </button>
        )}
      </div>

      {!filtering && !collapsed && showFinance && (
        <div className="sidebar-tier-badge">
          <span className="tier-tag expert">
            <Sparkles size={11} /> GESTÃO INTEGRADA
          </span>
          <small>Financeiro + Operação em tempo real</small>
        </div>
      )}

      <nav className="module-nav">
        {!filtering && favItems.length > 0 && (
          <>
            <div className="module-caption">Favoritos</div>
            {favItems.map(it => nav(it, false, 'fav-'))}
          </>
        )}

        {mainMatches.length > 0 && <div className="module-caption">Menu principal</div>}
        {mainMatches.map(it => nav(it))}

        {sections.map(sec => {
          const items = sec.items.filter(match)
          if (!items.length) return null
          return (
            <CollapsibleSection key={sec.key} label={sec.label} open={filtering || collapsed || sec.open} onToggle={sec.toggle}>
              {items.map(it => nav(it, true, `${sec.key}-`))}
            </CollapsibleSection>
          )
        })}

        {!anyMatch && <div className="nav-empty">Nada encontrado para “{filter}”.</div>}
      </nav>
    </aside>
  )
}

const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()

function CollapsibleSection({
  label,
  open,
  onToggle,
  children
}: {
  label: string
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <div className="collapsible-nav-section">
      <button type="button" className="collapsible-section-head" onClick={onToggle}>
        <span>{label}</span>
        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
      </button>
      {open && <div className="collapsible-section-body">{children}</div>}
    </div>
  )
}

function NavItem({
  item,
  active,
  onNavigate,
  indent = false,
  favorite = false,
  onToggleFavorite,
  collapsed = false,
}: {
  item: Item
  active: boolean
  onNavigate: (p: PageKey) => void
  indent?: boolean
  favorite?: boolean
  onToggleFavorite?: (p: PageKey) => void
  collapsed?: boolean
}) {
  const Icon = item.icon
  return (
    <div className={`module-nav-item ${active ? 'active' : ''} ${indent ? 'indent' : ''}`}>
      <button
        type="button"
        style={{ all: 'unset', display: 'flex', alignItems: 'center', gap: 'inherit', flex: 1, minWidth: 0, cursor: 'pointer', height: '100%' }}
        onClick={() => onNavigate(item.key)}
        title={collapsed ? item.label : undefined}
        aria-current={active ? 'page' : undefined}
      >
        <Icon size={19} strokeWidth={1.9} />
        <span>{item.label}</span>
        {item.tier === 'expert' && <span className="expert-dot" title="Recurso Expert" />}
      </button>
      {onToggleFavorite && (
        <button
          type="button"
          className={`nav-fav ${favorite ? 'on' : ''}`}
          style={{ border: 0, background: 'transparent', cursor: 'pointer' }}
          title={favorite ? 'Remover dos favoritos' : 'Adicionar aos favoritos'}
          aria-label={favorite ? `Remover ${item.label} dos favoritos` : `Adicionar ${item.label} aos favoritos`}
          onClick={e => { e.stopPropagation(); onToggleFavorite(item.key) }}
        >
          <Star size={14} />
        </button>
      )}
    </div>
  )
}
