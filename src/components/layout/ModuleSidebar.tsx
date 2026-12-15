import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { canAccess, type AppUser } from '../../auth/model'
import {
  ArrowLeft, WalletCards, HandCoins, TrendingUp, ReceiptText, TrendingDown, Landmark, PenTool, Scale,
  ChartNoAxesCombined, Split, Brain, CreditCard, Settings, ShieldCheck, LayoutDashboard, Ticket,
  PlusSquare, SlidersHorizontal, Users, ScanFace, BarChart3, CircleGauge, MonitorSmartphone, ShoppingCart,
  LockKeyhole, MessageCircle, Megaphone, Repeat2, Building2, ChevronRight, UserCog, ScrollText,
  Mail, Tags, Bot, Target, QrCode, UsersRound, ShoppingBag, GitBranch, CreditCard as CreditCardIcon,
  UserRoundCheck, Headphones, Clock3, BookOpen, Link2, FileBarChart, Zap, FileSpreadsheet,
  ArrowDownLeft, ArrowUpRight, Percent, BookMarked, ClipboardList, Building, FileCheck, Sparkles,
  Layers, Lock, CheckCircle2, ChevronDown, ListTree, NotebookTabs, BookOpenText, CalendarCheck2, ArrowLeftRight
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
  { key: 'finance-consolidated', label: 'Consolidado (12)', icon: CheckCircle2, badge: 'Fase 17' },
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

export default function ModuleSidebar({ module, page, onNavigate, onHome, canAdmin = true, user }: Props) {
  const [openFinance, setOpenFinance] = useState(true)
  const [openAccounting, setOpenAccounting] = useState(true)
  const [openMarketing, setOpenMarketing] = useState(module === 'marketing')
  const [openRemarketing, setOpenRemarketing] = useState(module === 'remarketing')
  useEffect(() => {
    if (module === 'marketing') setOpenMarketing(true)
    if (module === 'remarketing') setOpenRemarketing(true)
  }, [module])
  const showMarketing = !user || canAccess(user, 'marketing')
  const showRemarketing = !user || canAccess(user, 'remarketing')

  return (
    <aside className="module-sidebar">
      <div className="sidebar-top-bar">
        <button className="back-module" onClick={onHome}>
          <ArrowLeft size={18} />
          <span>Navegação</span>
        </button>
        <button
          className="sidebar-quick-swap"
          onClick={() => onNavigate(module === 'finance' ? 'events' : 'finance-dashboard')}
          title="Alternar Visão"
        >
          <ArrowLeftRight size={18} />
        </button>
      </div>

      {/* Commercial Tier Indicator */}
      <div className="sidebar-tier-badge">
        <span className="tier-tag expert">
          <Sparkles size={11} /> NÍVEL EXPERT ATIVO
        </span>
        <small>Financeiro + Contabilidade Integrada</small>
      </div>

      <nav className="module-nav">
        <div className="module-caption">MENU PRINCIPAL</div>
        {mainItems.map((it, index) => {
          if (it.key === 'new-event' && user && user.role !== 'producer-admin' && user.role !== 'admin-master' && user.role !== 'admin') return null
          if (it.key === 'admin-hub' && !canAdmin) return null
          return (
            <NavItem
              key={`${it.key}-${index}`}
              item={it}
              active={page === it.key || (it.key === 'events' && ['edit-event', 'event-dashboard'].includes(page))}
              onNavigate={onNavigate}
            />
          )
        })}

        {/* Collapsible Section: Financeiro */}
        <CollapsibleSection
          label="Financeiro"
          open={openFinance}
          onToggle={() => setOpenFinance(!openFinance)}
        >
          {financeItems.map((it, index) => (
            <NavItem
              key={`fin-${it.key}-${index}`}
              item={it}
              active={page === it.key || (it.key === 'finance-dashboard' && page === 'finance-hub')}
              onNavigate={onNavigate}
              indent
            />
          ))}
        </CollapsibleSection>

        {/* Collapsible Section: Contabilidade */}
        <CollapsibleSection
          label="Contabilidade"
          open={openAccounting}
          onToggle={() => setOpenAccounting(!openAccounting)}
        >
          {accountingItems.map((it, index) => (
            <NavItem
              key={`acc-${it.key}-${index}`}
              item={it}
              active={page === it.key}
              onNavigate={onNavigate}
              indent
            />
          ))}
        </CollapsibleSection>

        {/* Collapsible Section: Marketing */}
        {showMarketing && (
          <CollapsibleSection
            label="Marketing"
            open={openMarketing}
            onToggle={() => setOpenMarketing(!openMarketing)}
          >
            {marketingItems.map(it => (
              <NavItem key={`mkt-${it.key}`} item={it} active={page === it.key} onNavigate={onNavigate} indent />
            ))}
          </CollapsibleSection>
        )}

        {/* Collapsible Section: Remarketing */}
        {showRemarketing && (
          <CollapsibleSection
            label="Remarketing"
            open={openRemarketing}
            onToggle={() => setOpenRemarketing(!openRemarketing)}
          >
            {remarketingItems.map(it => (
              <NavItem key={`rmk-${it.key}`} item={it} active={page === it.key} onNavigate={onNavigate} indent />
            ))}
          </CollapsibleSection>
        )}
      </nav>
    </aside>
  )
}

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
  indent = false
}: {
  item: Item
  active: boolean
  onNavigate: (p: PageKey) => void
  indent?: boolean
}) {
  const Icon = item.icon
  return (
    <button
      className={`module-nav-item ${active ? 'active' : ''} ${indent ? 'indent' : ''}`}
      onClick={() => onNavigate(item.key)}
    >
      <Icon size={19} strokeWidth={1.9} />
      <span>{item.label}</span>
      {item.tier === 'expert' && <span className="expert-dot" title="Recurso Expert" />}
    </button>
  )
}
