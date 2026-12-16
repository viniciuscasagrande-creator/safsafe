import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { Eye } from 'lucide-react'
import Header from './components/layout/Header'
import ModuleSidebar, { type ModuleKey, type PageKey } from './components/layout/ModuleSidebar'
import EventContextSidebar from './components/layout/EventContextSidebar'
import AppFooter from './components/layout/AppFooter'
import ScrollTop from './components/layout/ScrollTop'
import PayoutRequestModal from './components/financeiro/PayoutRequestModal'
import PageErrorBoundary, { RESUME_KEY } from './components/layout/PageErrorBoundary'
import CommandPalette, { readList, rememberPage, type PaletteItem } from './components/layout/CommandPalette'
import type { EventItem } from './data/events'
import type { Participant } from './data/participants'
import LoginPage from './pages/auth/LoginPage'
import { can, canAccess, isGlobalAdmin, pageAllowed, type AppUser, type Producer } from './auth/model'
import {
  login as apiLogin, logoutApi, setApiToken, clearApiToken, hasStoredToken, getMe, getProducers, getUsers,
  getEvents, createEvent, updateEvent, getParticipantsApi, createCheckin, resolvePublicTracking,
} from './services/api'
import { safeHttpUrl } from './utils/format'

const EventsPage = lazy(() => import('./pages/eventos/EventsPage'))
const EventFormPage = lazy(() => import('./pages/eventos/EventFormPage'))
const LotsPage = lazy(() => import('./pages/eventos/LotsPage'))
const ParticipantsPage = lazy(() => import('./pages/eventos/ParticipantsPage'))
const FacialPage = lazy(() => import('./pages/eventos/FacialPage'))
const FinancePage = lazy(() => import('./pages/financeiro/FinancePage'))
const FinanceDashboardPage = lazy(() => import('./pages/financeiro/FinanceDashboardPage'))
const FinanceBalancesPage = lazy(() => import('./pages/financeiro/FinanceBalancesPage'))
const FinanceStatementPage = lazy(() => import('./pages/financeiro/FinanceStatementPage'))
const FinancePayoutsPage = lazy(() => import('./pages/financeiro/FinancePayoutsPage'))
const FinanceCashFlowPage = lazy(() => import('./pages/financeiro/FinanceCashFlowPage'))
const FinanceReceivablesPage = lazy(() => import('./pages/financeiro/FinanceReceivablesPage'))
const FinancePayablesPage = lazy(() => import('./pages/financeiro/FinancePayablesPage'))
const FinanceReconciliationPage = lazy(() => import('./pages/financeiro/FinanceReconciliationPage'))
const FinanceBankAccountsPage = lazy(() => import('./pages/financeiro/FinanceBankAccountsPage'))
const FinanceAdvancePage = lazy(() => import('./pages/financeiro/FinanceAdvancePage'))
const FinanceExpensesPage = lazy(() => import('./pages/financeiro/FinanceExpensesPage'))
const FinanceBorderoPage = lazy(() => import('./pages/financeiro/FinanceBorderoPage'))
const FinanceiroConsolidadoPage = lazy(() => import('./pages/financeiro/FinanceiroConsolidadoPage'))
const AccountingDashboardPage = lazy(() => import('./pages/contabilidade/AccountingDashboardPage'))
const AccountingChartPage = lazy(() => import('./pages/contabilidade/AccountingChartPage'))
const AccountingEntriesPage = lazy(() => import('./pages/contabilidade/AccountingEntriesPage'))
const AccountingJournalPage = lazy(() => import('./pages/contabilidade/AccountingJournalPage'))
const AccountingLedgerPage = lazy(() => import('./pages/contabilidade/AccountingLedgerPage'))
const ModulePlaceholder = lazy(() => import('./pages/comum/ModulePlaceholder'))
const POSPage = lazy(() => import('./pages/operacao/POSPage'))
const UsersPage = lazy(() => import('./pages/admin/UsersPage'))
const AdminHubPage = lazy(() => import('./pages/admin/AdminHubPage'))
const ProducersPage = lazy(() => import('./pages/admin/ProducersPage'))
const PermissionsPage = lazy(() => import('./pages/admin/PermissionsPage'))
const AuditPage = lazy(() => import('./pages/admin/AuditPage'))
const SecurityPage = lazy(() => import('./pages/admin/SecurityPage'))
const OperationsPage = lazy(() => import('./pages/operacao/OperationsPage'))
const MarketingPage = lazy(() => import('./pages/marketing/MarketingPage'))
const RemarketingPage = lazy(() => import('./pages/marketing/RemarketingPage'))
const SupportPage = lazy(() => import('./pages/operacao/SupportPage'))
const CommunicationPage = lazy(() => import('./pages/marketing/CommunicationPage'))
const EventContextPage = lazy(() => import('./pages/eventos/EventContextPage'))
const GlobalDashboardPage = lazy(() => import('./pages/dashboards/GlobalDashboardPage'))
const ProfileDashboardPage = lazy(() => import('./pages/dashboards/ProfileDashboardPage'))

const titleMap: Partial<Record<PageKey, string>> = {
  'profile-dashboard': 'Meu Dashboard',
  'global-dashboard': 'Visão Geral Administrativa',
  'events': 'Todos os Eventos',
  'operations': 'Núcleo Operacional',
  'new-event': 'Novo Evento',
  'edit-event': 'Editar Evento',
  'lots': 'Configurar Lotes',
  'participants': 'Participantes',
  'facial': 'Status Faciais',
  'event-dashboard': 'Dashboard do Evento',
  'event-tickets': 'Consultar Ingresso',
  'event-courtesy': 'Cortesias',
  'event-reports': 'Relatórios do Evento',
  'event-details': 'Detalhes do Evento',
  'event-pixel': 'Pixel GA',
  'event-utm': 'Central UTM & Conversões',
  'event-ga4': 'Analytics GA4',
  'event-traffic': 'Tráfego Site',
  'event-meta-ads': 'Campanhas Meta Ads',
  'event-remarketing': 'Remarketing',
  'event-users': 'Usuários do Evento',
  'event-audit': 'Logs do Evento',
  'event-permissions': 'Permissões do Evento',

  // FINANCEIRO
  'finance-dashboard': 'Dashboard Financeiro',
  'finance-hub': 'Hub Financeiro',
  'finance': 'Saldos & Carteira',
  'finance-statement': 'Extrato Financeiro',
  'finance-cashflow': 'Fluxo de Caixa',
  'finance-receivables': 'Contas a Receber',
  'finance-payables': 'Contas a Pagar',
  'finance-payouts': 'Solicitações de Repasse',
  'finance-advance': 'Antecipações de Receitas',
  'finance-reconciliation': 'Conciliação Bancária',
  'finance-bank-accounts': 'Contas Bancárias',
  'finance-expenses': 'Controle de Despesas',
  'finance-bordero': 'Borderô Financeiro',
  'finance-consolidated': 'Resumo Financeiro Consolidado',
  'finance-spread': 'Financeiro Spread & Adquirentes',
  'finance-split': 'Split Financeiro',
  'finance-methods': 'Métodos de Pagamento',
  'finance-reports': 'Relatórios Financeiros',
  'finance-sales': 'Vendas e Faturamento',
  'finance-bank': 'Conciliação Bancária',
  'finance-intelligence': 'Inteligência Financeira',
  'finance-custom': 'Pagamentos Customizados',
  'finance-operators': 'Operadoras de Cartão',
  'finance-negotiations': 'Negociações Financeiras',
  'finance-refunds': 'Devoluções / Estornos',

  // CONTABILIDADE
  'accounting-dashboard': 'Dashboard Contábil',
  'accounting-chart': 'Plano de Contas',
  'accounting-journal': 'Livro Diário',
  'accounting-ledger': 'Livro Razão',
  'accounting-entries': 'Lançamentos Contábeis',
  'accounting-cost-centers': 'Centro de Custos & Rateios',
  'accounting-reconciliation': 'Conciliação Contábil',
  'accounting-audit': 'Auditoria Contábil',
  'accounting-closing': 'Fechamento Contábil Periódico',
  'accounting-taxes': 'Apuração de Impostos',
  'accounting-nfse': 'NFS-e (Notas Fiscais de Serviços)',
  'accounting-nfe': 'NF-e (Notas de Produtos & PDV)',
  'accounting-sped': 'Declarações Fiscais & SPED',
  'accounting-obligations': 'Agenda de Obrigações Fiscais',
  'accounting-dre': 'DRE — Demonstração do Resultado',
  'accounting-balance-sheet': 'Balanço Patrimonial (BP)',
  'accounting-trial-balance': 'Balancete de Verificação',
  'accounting-cashflow': 'DFC — Fluxo de Caixa Contábil',
  'accounting-journal-rep': 'Livro Diário Oficial',
  'accounting-ledger-rep': 'Livro Razão Oficial',
  'accounting-exports': 'Exportações Contábeis (SPED / CNAB)',
  'accounting-settings': 'Configurações Contábeis',
  'accounting-companies': 'Empresas do Grupo DiskIngressos',
  'accounting-integrations': 'Integrações de Software Contábil',

  // POS
  'pos': 'Hub POS / PDV',
  'pos-terminals': 'Terminais POS',
  'pos-sales': 'Vendas Presenciais',
  'pos-closing': 'Fechamento de Caixa',

  // MARKETING
  'marketing-hub': 'Hub Marketing',
  'marketing-dashboard': 'Dashboard Marketing',
  'marketing-campaigns': 'Campanhas',
  'marketing-create': 'Criar Campanha',
  'marketing-automations': 'Automações',
  'marketing-whatsapp': 'WhatsApp',
  'marketing-email': 'E-mail Marketing',
  'marketing-coupons': 'Cupons e Promoções',
  'marketing-links': 'Links, UTMs e QR Codes',
  'marketing-affiliates': 'Afiliados e Parceiros',
  'marketing-tracking': 'Pixel & Analytics',
  'marketing-communications': 'Integrações de Comunicação',
  'marketing-reports': 'Relatórios de Marketing',

  // REMARKETING
  'remarketing-hub': 'Hub Remarketing',
  'remarketing-dashboard': 'Dashboard Remarketing',
  'remarketing-carts': 'Carrinhos Abandonados',
  'remarketing-audiences': 'Públicos',
  'remarketing-segments': 'Segmentações',
  'remarketing-flows': 'Fluxos de Recuperação',
  'remarketing-whatsapp': 'WhatsApp Remarketing',
  'remarketing-email': 'E-mail Remarketing',
  'remarketing-payments': 'Recuperação de Pagamento',
  'remarketing-inactive': 'Clientes Inativos',
  'remarketing-postevent': 'Pós-Evento',
  'remarketing-automation': 'Remarketing Automático',
  'remarketing-reports': 'Relatórios de Remarketing',

  // SAC
  'sac-hub': 'Hub de Atendimento',
  'sac-dashboard': 'Dashboard SAC',
  'sac-tickets': 'Chamados',
  'sac-new': 'Abrir Chamado',
  'sac-sla': 'SLA & ITIL',
  'sac-integrations': 'Integrações do SAC',
  'sac-knowledge': 'Base de Conhecimento',
  'sac-reports': 'Relatórios SAC',

  // ADMIN
  'admin-hub': 'Central Administrativa',
  'admin-users': 'Usuários e Acessos',
  'admin-producers': 'Produtoras',
  'admin-permissions': 'Perfis e Permissões',
  'admin-audit': 'Logs de Auditoria',
  'admin-security': 'Segurança'
}

function moduleFor(page: PageKey, user?: AppUser | null): ModuleKey {
  if (page === 'profile-dashboard') {
    if (user?.role === 'producer-finance') return 'finance'
    if (user?.role === 'producer-marketing') return 'marketing'
    return 'events'
  }
  if (page === 'global-dashboard' || page.startsWith('admin-')) return 'admin'
  if (page.startsWith('finance-') || page === 'finance') return 'finance'
  if (page.startsWith('accounting-')) return 'accounting'
  if (page.startsWith('pos')) return 'pos'
  if (page.startsWith('marketing-')) return 'marketing'
  if (page.startsWith('remarketing-')) return 'remarketing'
  if (page.startsWith('sac-')) return 'sac'
  if (page === 'facial') return 'events'
  return 'events'
}

function areaFor(page: PageKey): 'events' | 'finance' | 'pos' | 'admin' | 'marketing' | 'remarketing' | 'sac' {
  if (page === 'global-dashboard' || page.startsWith('admin-') || ['event-users', 'event-audit', 'event-permissions'].includes(page)) return 'admin'
  if (page.startsWith('finance-') || page === 'finance' || page.startsWith('accounting-')) return 'finance'
  if (page.startsWith('pos')) return 'pos'
  if (page.startsWith('marketing-') || ['event-pixel', 'event-utm', 'event-ga4', 'event-traffic', 'event-meta-ads'].includes(page)) return 'marketing'
  if (page.startsWith('remarketing-') || page === 'event-remarketing') return 'remarketing'
  if (page.startsWith('sac-')) return 'sac'
  return 'events'
}

/** Módulo de permissão (servidor) da página: igual à área, com Remarketing em Marketing e Participantes à parte. */
function permModuleFor(page: PageKey): string {
  const area = areaFor(page)
  if (area === 'remarketing') return 'marketing'
  if (area === 'events' && /participant|checkin|facial/.test(page)) return 'participants'
  return area
}

/** Pode abrir a página: área pela regra base e "visualizar" no módulo de permissão dela. */
function canView(user: AppUser, page: PageKey) {
  return canAccess(user, areaFor(page)) && can(user, permModuleFor(page), 'view')
}

function firstPageFor(user: AppUser): PageKey {
  if (isGlobalAdmin(user)) return 'global-dashboard'
  return 'profile-dashboard'
}

/** Resolve links curtos públicos `/r/:code` antes da barreira de login. */
function TrackingRedirect({ code }: { code: string }) {
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    resolvePublicTracking(code)
      .then(res => {
        if (!active) return
        const target = safeHttpUrl(res.destination)
        if (target === '#') {
          setError('Destino do link inválido.')
          return
        }
        window.location.replace(target)
      })
      .catch(err => {
        if (active) setError(err instanceof Error ? err.message : 'Link rastreável não encontrado.')
      })
    return () => { active = false }
  }, [code])

  return (
    <div className="login-page" style={{ display: 'grid', placeItems: 'center', minHeight: '100vh', padding: 24 }}>
      <div className="login-card" style={{ maxWidth: 420, textAlign: 'center' }}>
        <h2>{error ? 'Link indisponível' : 'Redirecionando...'}</h2>
        <p>{error || 'Validando campanha e encaminhando para o destino oficial.'}</p>
        {error && <button type="button" className="login-submit" onClick={() => window.location.assign('/login')}>Ir para o painel</button>}
      </div>
    </div>
  )
}

export default function App() {
  const shortLinkMatch = typeof window !== 'undefined' ? window.location.pathname.match(/^\/r\/([^/]+)$/i) : null
  if (shortLinkMatch) {
    return <TrackingRedirect code={decodeURIComponent(shortLinkMatch[1])} />
  }

  const [users, setUsers] = useState<AppUser[]>([])
  const [producers, setProducers] = useState<Producer[]>([])
  const [user, setUser] = useState<AppUser | null>(null)
  const [selectedProducer, setSelectedProducer] = useState<number | 'all'>('all')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'ativos' | 'inativos' | 'todos'>('todos')
  const [view, setView] = useState<'horizontal' | 'compact'>('horizontal')
  const [page, setPage] = useState<PageKey>('events')
  const [events, setEvents] = useState<EventItem[]>([])
  const [participants, setParticipants] = useState<Participant[]>([])
  const [selectedEvent, setSelectedEvent] = useState<EventItem | null>(null)
  const [toast, setToast] = useState('')
  const toastTimer = useRef<number | null>(null)
  const loadSeq = useRef(0)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [favorites, setFavorites] = useState<PageKey[]>(() => readList('disk_fav_pages'))
  const [payoutOpen, setPayoutOpen] = useState(false)
  const [payoutRefresh, setPayoutRefresh] = useState(0)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('disk_sidebar_collapsed') === '1')
  useEffect(() => { localStorage.setItem('disk_fav_pages', JSON.stringify(favorites)) }, [favorites])
  useEffect(() => { localStorage.setItem('disk_sidebar_collapsed', collapsed ? '1' : '0') }, [collapsed])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPaletteOpen(o => !o) }
      // Modais legados (utm-modal-*) fecham pelo clique no fundo; Esc faz o mesmo.
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.ds-modal-backdrop, .ds-palette-backdrop')) {
        const legacy = document.querySelectorAll<HTMLElement>('.utm-modal-backdrop')
        legacy[legacy.length - 1]?.click()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const toggleFavorite = (key: PageKey) => setFavorites(f => f.includes(key) ? f.filter(k => k !== key) : [...f, key].slice(-12))

  const module = useMemo(() => moduleFor(page, user), [page, user])
  const notify = (m: string) => {
    setToast(m)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => { setToast(''); toastTimer.current = null }, 2800)
  }
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current) }, [])

  const eventContextPages = new Set<PageKey>([
    'event-dashboard', 'event-tickets', 'event-courtesy', 'event-reports', 'event-details',
    'event-pixel', 'event-utm', 'event-ga4', 'event-traffic', 'event-meta-ads', 'event-remarketing',
    'event-users', 'event-audit', 'event-permissions'
  ])

  const inEventContext = !!selectedEvent && eventContextPages.has(page)
  const scopedProducerId = user ? (isGlobalAdmin(user) ? (selectedProducer === 'all' ? null : selectedProducer) : user.producerId) : null
  const scopedProducerName = scopedProducerId === null ? 'Todas as produtoras' : (producers.find(p => p.id === scopedProducerId)?.name || 'Produtora')
  const visibleEvents = useMemo(() => !user ? [] : events.filter(e => scopedProducerId === null || e.producerId === scopedProducerId), [events, user, scopedProducerId])
  const visibleEventIds = useMemo(() => new Set(visibleEvents.map(e => e.id)), [visibleEvents])
  const visibleParticipants = useMemo(() => participants.filter(p => visibleEventIds.has(p.eventId)), [participants, visibleEventIds])

  const normalizeEvents = (rows: any[]): EventItem[] =>
    rows.map((e: any) => ({
      id: e.id,
      code: String(e.code),
      title: e.title,
      venue: e.venue,
      city: e.city,
      date: e.date,
      endDate: e.endDate || undefined,
      total: ((e.totalCents || 0) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      sales: e.sales || 0,
      available: e.available || 0,
      courtesy: e.courtesy || 0,
      occupancy: `${Number(e.occupancy || 0).toFixed(1)}%`,
      cover: e.cover || 'nature',
      badge: e.badge || undefined,
      status: e.status || 'ativo',
      description: e.description || undefined,
      category: e.category || undefined,
      producer: e.producer?.name || '',
      visibility: e.visibility || 'publico',
      producerId: e.producerId
    }))

  const normalizeParticipants = (rows: any[]): Participant[] =>
    rows.map((p: any) => {
      const latestCheckin = Array.isArray(p.checkIns) ? p.checkIns[0] : null
      const firstTicket = Array.isArray(p.tickets) ? p.tickets[0] : null
      const rawFacial = String(p.facialStatus || 'pendente').toLowerCase()
      const facial: Participant['facial'] = rawFacial === 'aprovado' ? 'aprovado' : rawFacial === 'pendente' || rawFacial === 'revisao' ? 'pendente' : 'nao-cadastrado'
      return {
        id: p.id,
        name: p.name,
        email: p.email || '',
        document: p.document || '',
        eventId: p.eventId,
        ticket: firstTicket?.status ? `Ingresso (${firstTicket.status})` : 'Ingresso',
        order: firstTicket?.code || `PART-${p.id}`,
        purchaseDate: p.createdAt ? new Date(p.createdAt).toLocaleString('pt-BR') : '—',
        value: 0,
        facial,
        checkin: latestCheckin?.status === 'presente' ? 'presente' : 'pendente',
        checkinTime: latestCheckin?.checkedAt ? new Date(latestCheckin.checkedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : undefined,
        gate: latestCheckin?.gate || undefined,
      }
    })

  const loadScopeData = async (u: AppUser, producerSelection: number | 'all'): Promise<EventItem[]> => {
    const seq = ++loadSeq.current
    const requested = isGlobalAdmin(u) ? (producerSelection === 'all' ? undefined : producerSelection) : (u.producerId || undefined)
    try {
      const [eventRows, partRows] = await Promise.all([
        getEvents(requested),
        can(u, 'participants', 'view') ? getParticipantsApi(undefined, requested).catch(() => []) : Promise.resolve([]),
      ])
      if (seq !== loadSeq.current) return []
      const normalized = normalizeEvents(eventRows)
      setEvents(normalized)
      setParticipants(normalizeParticipants(partRows))
      return normalized
    } catch (err) {
      if (seq === loadSeq.current) notify(err instanceof Error ? err.message : 'Falha ao carregar dados.')
      return []
    }
  }

  const applyPathname = (u: AppUser, availableEvents: EventItem[]) => {
    if (typeof window === 'undefined') return false
    const path = window.location.pathname
    if (path === '/eventos') {
      if (canView(u, 'events')) { setSelectedEvent(null); setPage('events'); return true }
      return false
    }
    const evMatch = path.match(/^\/eventos\/([^/]+)\/([^/]+)$/i)
    if (evMatch) {
      const [, code, sub] = evMatch
      const found = availableEvents.find(e => e.code === decodeURIComponent(code))
      const target = `event-${sub}` as PageKey
      if (found && eventContextPages.has(target) && canView(u, target) && pageAllowed(u, target)) {
        setSelectedEvent(found)
        setPage(target)
        return true
      }
    }
    if (path === '/dashboard' && !isGlobalAdmin(u)) {
      setSelectedEvent(null)
      setPage('profile-dashboard')
      return true
    }
    return false
  }

  useEffect(() => {
    if (!user) return
    const onPop = () => {
      if (!applyPathname(user, events)) {
        setSelectedEvent(null)
        setPage(firstPageFor(user))
      }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [user, events])

  useEffect(() => {
    if (typeof window !== 'undefined' && window.location.pathname === '/login') {
      clearApiToken()
      setUser(null)
      return
    }
    if (!hasStoredToken()) return
    let active = true
    ;(async () => {
      try {
        const u = await getMe()
        if (!active) return
        setUser(u)
        const producerSelection: number | 'all' = isGlobalAdmin(u) ? 'all' : (u.producerId || 'all')
        setSelectedProducer(producerSelection)
        const resume = sessionStorage.getItem(RESUME_KEY) as PageKey | null
        sessionStorage.removeItem(RESUME_KEY)
        const [loadedEvents] = await Promise.all([
          loadScopeData(u, producerSelection),
          getProducers().then(p => { if (active) setProducers(p) }).catch(() => {}),
          isGlobalAdmin(u) ? getUsers().then(us => { if (active) setUsers(us) }).catch(() => {}) : Promise.resolve(),
        ])
        if (!active) return
        if (resume && resume in titleMap && canView(u, resume) && pageAllowed(u, resume)) {
          setPage(resume)
        } else if (!applyPathname(u, loadedEvents)) {
          setPage(firstPageFor(u))
        }
      } catch {
        clearApiToken()
        if (active) setUser(null)
      }
    })()
    return () => { active = false }
  }, [])

  if (!user) {
    return (
      <LoginPage
        onLogin={async (email, password, remember) => {
          const result = await apiLogin(email, password)
          setApiToken(result.token, remember)
          const u = result.user
          const producerSelection: number | 'all' = isGlobalAdmin(u) ? 'all' : (u.producerId || 'all')
          setUser(u)
          setSelectedProducer(producerSelection)
          setPage(firstPageFor(u))
          await Promise.all([
            loadScopeData(u, producerSelection),
            getProducers().then(setProducers).catch(() => {}),
            isGlobalAdmin(u) ? getUsers().then(setUsers).catch(() => {}) : Promise.resolve(),
          ])
          window.history.pushState({}, '', isGlobalAdmin(u) ? '/' : '/dashboard')
          return u
        }}
      />
    )
  }

  const editEvent = (e: EventItem) => { setSelectedEvent(e); setPage('edit-event') }
  const openLots = (e: EventItem) => { setSelectedEvent(e); setPage('lots') }
  const openEventContext = (e: EventItem) => {
    setSelectedEvent(e)
    setPage('event-dashboard')
    window.history.pushState({}, '', `/eventos/${e.code}/dashboard`)
    window.scrollTo({ top: 0 })
  }
  const openDashboard = openEventContext

  const saveEvent = async (event: EventItem) => {
    const producerId = isGlobalAdmin(user) ? (scopedProducerId || producers[0]?.id) : user.producerId
    if (!producerId) {
      notify('Selecione uma produtora para salvar o evento.')
      throw new Error('Selecione uma produtora para salvar o evento.')
    }
    const statusMap: Record<string, 'ativo' | 'rascunho' | 'encerrado' | 'cancelado' | 'pausado'> = {
      ativo: 'ativo', rascunho: 'rascunho', pausado: 'pausado', encerrado: 'encerrado', cancelado: 'cancelado', inativo: 'pausado',
    }
    const payload = {
      code: event.code,
      title: event.title.trim(),
      venue: event.venue.trim(),
      city: event.city.trim(),
      date: event.date.trim(),
      endDate: event.endDate?.trim() || undefined,
      available: Number.isFinite(event.available) ? Math.max(0, Math.trunc(event.available)) : 0,
      cover: event.cover || 'nature',
      badge: event.badge || undefined,
      status: statusMap[event.status] || 'rascunho',
      description: event.description || undefined,
      category: event.category || undefined,
      visibility: (event.visibility === 'privado' ? 'privado' : 'publico') as 'publico' | 'privado' | 'oculto',
    }
    const exists = event.id > 0 && events.some(e => e.id === event.id)
    if (exists) {
      await updateEvent(event.id, payload)
    } else {
      await createEvent({ ...payload, producerId })
    }
    await loadScopeData(user, selectedProducer)
    notify(exists ? 'Alterações salvas com sucesso.' : 'Evento criado com sucesso.')
    setSelectedEvent(null)
    setPage('events')
  }

  const navigate = (next: PageKey) => {
    const resolved: PageKey = next === 'profile-dashboard' && isGlobalAdmin(user) ? 'global-dashboard' : next
    if (resolved !== 'profile-dashboard' && !canView(user, resolved)) {
      notify('Seu perfil não possui permissão para este módulo.')
      return
    }
    if (!pageAllowed(user, resolved)) {
      notify('Seu perfil não possui permissão para esta tela.')
      return
    }
    if (resolved === 'new-event') setSelectedEvent(null)
    setPage(resolved)
    rememberPage(resolved)
    if (selectedEvent && eventContextPages.has(resolved)) {
      window.history.pushState({}, '', `/eventos/${selectedEvent.code}/${resolved.replace('event-', '')}`)
    } else if (resolved === 'events') {
      window.history.pushState({}, '', '/eventos')
    } else if (resolved === 'global-dashboard') {
      window.history.pushState({}, '', '/')
    } else if (resolved === 'profile-dashboard') {
      window.history.pushState({}, '', '/dashboard')
    }
    window.scrollTo({ top: 0 })
  }

  const toggleCheckin = async (id: number) => {
    const target = visibleParticipants.find(p => p.id === id)
    if (!target) return
    if (target.checkin === 'presente') {
      notify('Check-in já confirmado no servidor para este participante.')
      return
    }
    try {
      await createCheckin({ eventId: target.eventId, participantId: target.id, gate: 'Portão A', method: 'manual' })
      await loadScopeData(user, selectedProducer)
      notify(`Check-in de ${target.name} confirmado.`)
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Falha ao registrar check-in.')
    }
  }

  const financePlaceholder = [
    'finance-spread', 'finance-split', 'finance-intelligence',
    'finance-methods', 'finance-custom', 'finance-operators',
    'finance-negotiations', 'finance-refunds', 'finance-reports'
  ] as PageKey[]

  const accountingPlaceholder = [
    'accounting-cost-centers', 'accounting-reconciliation', 'accounting-audit',
    'accounting-closing', 'accounting-taxes', 'accounting-nfse', 'accounting-nfe', 'accounting-sped',
    'accounting-obligations', 'accounting-dre', 'accounting-balance-sheet', 'accounting-trial-balance',
    'accounting-cashflow', 'accounting-journal-rep', 'accounting-ledger-rep', 'accounting-exports',
    'accounting-settings', 'accounting-companies', 'accounting-integrations'
  ] as PageKey[]

  const logout = () => {
    void logoutApi().catch(() => {})
    clearApiToken()
    setUser(null)
    setEvents([])
    setParticipants([])
    setUsers([])
    setProducers([])
    setQuery('')
    setSelectedEvent(null)
    setSelectedProducer('all')
    setPayoutOpen(false)
    setFavorites([])
    localStorage.removeItem('disk_recent_pages')
    localStorage.removeItem('disk_fav_pages')
    window.history.replaceState({}, '', '/login')
  }

  const paletteItems: PaletteItem[] = (Object.entries(titleMap) as [PageKey, string][])
    .filter(([key]) => !key.startsWith('event-') && key !== 'edit-event' && key !== 'finance-consolidated')
    .filter(([key]) => key !== 'new-event' || ['producer-admin', 'admin-master', 'admin'].includes(user.role))
    .filter(([key]) => key !== 'global-dashboard' || isGlobalAdmin(user))
    .filter(([key]) => key !== 'profile-dashboard' || !isGlobalAdmin(user))
    .filter(([key]) => key === 'profile-dashboard' || canView(user, key))
    .filter(([key]) => pageAllowed(user, key))
    .map(([key, label]) => ({ key, label }))

  // Botões marcados com data-perm somem quando o perfil não tem a ação no módulo da página.
  const permModule = permModuleFor(page)
  const denied = (['create', 'edit', 'delete'] as const).filter(a => !can(user, permModule, a))
  const readOnly = denied.includes('create') && denied.includes('edit') && page !== 'profile-dashboard' && page !== 'global-dashboard'

  return (
    <div className={`app-shell phase6-shell phase7-shell ${collapsed && !inEventContext ? 'sidebar-collapsed' : ''}`}>
      <Header
        query={query}
        onQuery={setQuery}
        user={user}
        producers={producers}
        selectedProducer={selectedProducer}
        onProducer={async v => {
          setSelectedProducer(v)
          setSelectedEvent(null)
          await loadScopeData(user, v)
          if (isGlobalAdmin(user)) setPage(v === 'all' ? 'global-dashboard' : 'events')
        }}
        onLogout={logout}
        onOpenPalette={() => setPaletteOpen(true)}
      />

      {inEventContext && selectedEvent ? (
        <EventContextSidebar
          event={selectedEvent}
          page={page}
          onNavigate={navigate}
          onBack={() => {
            setSelectedEvent(null)
            setPage('events')
            window.history.pushState({}, '', '/eventos')
            window.scrollTo({ top: 0 })
          }}
          canAdmin={canAccess(user, 'admin')}
          user={user}
        />
      ) : (
        <ModuleSidebar
          module={module}
          page={page}
          onNavigate={navigate}
          onHome={() => navigate(isGlobalAdmin(user) ? 'global-dashboard' : 'profile-dashboard')}
          canAdmin={canAccess(user, 'admin')}
          user={user}
          favorites={favorites}
          onToggleFavorite={toggleFavorite}
          collapsed={collapsed}
          onToggleCollapse={() => setCollapsed(c => !c)}
        />
      )}

      <div className="module-titlebar">
        <h1>{titleMap[page] || 'DiskIngressos'}</h1>
        <div className="scope-pill">
          {inEventContext && selectedEvent
            ? `Evento ${selectedEvent.code}`
            : scopedProducerId === null
            ? 'Visão global'
            : producers.find(p => p.id === scopedProducerId)?.name}
        </div>
      </div>

      <main className={`content phase6-content ${denied.map(a => `perm-no-${a}`).join(' ')}`}>
        {readOnly && <div className="readonly-banner" role="note"><Eye size={15} /> Acesso somente de leitura neste módulo.</div>}
        <PageErrorBoundary resetKey={page} onHome={() => setPage(firstPageFor(user))}>
        <Suspense fallback={<div className="page-loading">Carregando…</div>}>
        {page === 'profile-dashboard' && !isGlobalAdmin(user) && (
          <ProfileDashboardPage
            user={user}
            producer={producers.find(p => p.id === user.producerId)}
            events={visibleEvents}
            participants={visibleParticipants}
            onNavigate={navigate}
          />
        )}
        {(page === 'global-dashboard' || page === 'profile-dashboard') && isGlobalAdmin(user) && (
          <GlobalDashboardPage
            events={events}
            producers={producers}
            users={users}
            onAllEvents={async () => {
              setSelectedProducer('all')
              await loadScopeData(user, 'all')
              setPage('events')
            }}
            onSelectProducer={async id => {
              setSelectedProducer(id)
              setSelectedEvent(null)
              await loadScopeData(user, id)
              setPage('events')
            }}
          />
        )}

        {/* ADMIN */}
        {page === 'admin-hub' && <AdminHubPage onNavigate={navigate} user={user} />}
        {page === 'admin-users' && <UsersPage users={users} setUsers={setUsers} currentUser={user} producers={producers} notify={notify} />}
        {page === 'admin-producers' && isGlobalAdmin(user) && <ProducersPage producers={producers} setProducers={setProducers} notify={notify} users={users} events={events} />}
        {page === 'admin-permissions' && isGlobalAdmin(user) && <PermissionsPage notify={notify} />}
        {page === 'admin-audit' && <AuditPage notify={notify} />}
        {page === 'admin-security' && isGlobalAdmin(user) && <SecurityPage notify={notify} />}

        {/* OPERATIONS & EVENTS */}
        {page === 'operations' && (
          <OperationsPage
            producerId={scopedProducerId}
            producerName={scopedProducerId === null ? 'Todas as produtoras' : (producers.find(p => p.id === scopedProducerId)?.name || 'Produtora')}
            notify={notify}
          />
        )}
        {page === 'events' && (
          <EventsPage
            events={visibleEvents}
            query={query}
            status={status}
            setStatus={setStatus}
            view={view}
            setView={setView}
            onEdit={editEvent}
            onLots={openLots}
            onDashboard={openDashboard}
            onOpen={openEventContext}
          />
        )}
        {page === 'new-event' && <EventFormPage mode="new" producerName={scopedProducerName} onCancel={() => setPage('events')} onSave={saveEvent} />}
        {page === 'edit-event' && <EventFormPage mode="edit" event={selectedEvent} producerName={selectedEvent?.producer || scopedProducerName} onCancel={() => setPage('events')} onSave={saveEvent} />}
        {page === 'lots' && <LotsPage events={visibleEvents} selectedEvent={selectedEvent} onSelect={setSelectedEvent} onBack={() => setPage('events')} notify={notify} />}
        {page === 'participants' && <ParticipantsPage events={visibleEvents} participants={visibleParticipants} onToggleCheckin={toggleCheckin} />}
        {page === 'facial' && <FacialPage participants={visibleParticipants} />}

        {/* EVENT CONTEXT */}
        {selectedEvent && eventContextPages.has(page) && visibleEvents.some(e => e.id === selectedEvent.id) && (
          <EventContextPage event={selectedEvent} participants={visibleParticipants} page={page} onNavigate={navigate} notify={notify} />
        )}

        {/* FINANCEIRO DASHBOARD (API real) */}
        {(page === 'finance-dashboard' || page === 'finance-hub') && (
          <FinanceDashboardPage events={visibleEvents} producerId={scopedProducerId} producerName={scopedProducerName} notify={notify} onNavigate={navigate} onRequestPayout={() => setPayoutOpen(true)} />
        )}

        {/* OPERAÇÕES FINANCEIRAS INTEGRADAS (API real) */}
        {page === 'finance' && (
          <FinanceBalancesPage events={visibleEvents} producerId={scopedProducerId} producerName={scopedProducerName} notify={notify} onNavigate={navigate} onRequestPayout={() => setPayoutOpen(true)} />
        )}
        {page === 'finance-statement' && (
          <FinanceStatementPage events={visibleEvents} producerId={scopedProducerId} producerName={scopedProducerName} notify={notify} onNavigate={navigate} />
        )}
        {page === 'finance-payouts' && (
          <FinancePayoutsPage notify={notify} producerId={scopedProducerId} producerName={scopedProducerName} isPlatform={isGlobalAdmin(user)} onRequestPayout={() => setPayoutOpen(true)} refreshKey={payoutRefresh} />
        )}
        {page === 'finance-cashflow' && (
          <FinanceCashFlowPage events={visibleEvents} producerId={scopedProducerId} producerName={scopedProducerName} notify={notify} onNavigate={navigate} />
        )}
        {page === 'finance-receivables' && (
          <FinanceReceivablesPage events={visibleEvents} notify={notify} onNavigate={navigate} />
        )}
        {page === 'finance-payables' && (
          <FinancePayablesPage events={visibleEvents} notify={notify} producerId={scopedProducerId} producerName={scopedProducerName} />
        )}

        {/* FASE 17.5: CONCILIAÇÃO BANCÁRIA, CONTAS BANCÁRIAS E ANTECIPAÇÕES */}
        {(page === 'finance-reconciliation' || page === 'finance-bank') && (
          <FinanceReconciliationPage events={visibleEvents} notify={notify} onNavigate={navigate} producerId={scopedProducerId} producerName={scopedProducerName} />
        )}
        {page === 'finance-bank-accounts' && (
          <FinanceBankAccountsPage notify={notify} producerId={scopedProducerId} producerName={scopedProducerName} isPlatform={isGlobalAdmin(user)} onRequestPayout={() => setPayoutOpen(true)} />
        )}
        {page === 'finance-advance' && (
          <FinanceAdvancePage events={visibleEvents} notify={notify} onNavigate={navigate} />
        )}

        {/* FASE 17.6: DESPESAS, BORDERÔ E CONSOLIDAÇÃO FINAL */}
        {page === 'finance-expenses' && (
          <FinanceExpensesPage events={visibleEvents} notify={notify} producerId={scopedProducerId} producerName={scopedProducerName} />
        )}
        {page === 'finance-bordero' && (
          <FinanceBorderoPage events={visibleEvents} notify={notify} onNavigate={navigate} />
        )}
        {page === 'finance-consolidated' && (
          <FinanceiroConsolidadoPage events={visibleEvents} notify={notify} onNavigate={navigate} />
        )}

        {/* FASE 18.1, 18.2 & 18.3: CONTABILIDADE INTEGRADA */}
        {page === 'accounting-dashboard' && (
          <AccountingDashboardPage events={visibleEvents} notify={notify} onNavigate={navigate} />
        )}
        {page === 'accounting-chart' && (
          <AccountingChartPage events={visibleEvents} notify={notify} onNavigate={navigate} />
        )}
        {page === 'accounting-entries' && (
          <AccountingEntriesPage events={visibleEvents} notify={notify} onNavigate={navigate} />
        )}
        {page === 'accounting-journal' && (
          <AccountingJournalPage events={visibleEvents} notify={notify} onNavigate={navigate} />
        )}
        {page === 'accounting-ledger' && (
          <AccountingLedgerPage events={visibleEvents} notify={notify} onNavigate={navigate} />
        )}

        {/* OUTRAS TELAS FINANCEIRAS */}
        {page === 'finance-sales' && <FinancePage events={visibleEvents} initialTab="sales" notify={notify} onRequestPayout={() => setPayoutOpen(true)} />}

        {financePlaceholder.includes(page) && (
          <ModulePlaceholder
            title={titleMap[page] || 'Módulo Financeiro'}
            description="Estrutura e dados corporativos integrados ao padrão DiskIngressos. Partidas dobradas, liquidação e conciliação ativas."
            onBack={() => setPage('finance-dashboard')}
          />
        )}

        {/* CONTABILIDADE PLACEHOLDERS / DASHBOARD */}
        {accountingPlaceholder.includes(page) && (
          <ModulePlaceholder
            title={titleMap[page] || 'Contabilidade Integrada'}
            description="Módulo contábil e fiscal em preparação para integração com a API."
            onBack={() => setPage('accounting-dashboard')}
            backLabel="Voltar à Contabilidade"
          />
        )}

        {/* MARKETING */}
        {page === 'marketing-communications' && (
          <CommunicationPage
            producerId={scopedProducerId}
            producerName={scopedProducerId === null ? 'Todas as produtoras' : (producers.find(p => p.id === scopedProducerId)?.name || 'Produtora')}
            notify={notify}
          />
        )}
        {page.startsWith('marketing-') && page !== 'marketing-communications' && (
          <MarketingPage
            events={visibleEvents}
            producerId={scopedProducerId}
            producerName={scopedProducerId === null ? 'Todas as produtoras' : (producers.find(p => p.id === scopedProducerId)?.name || 'Produtora')}
            mode={({
              'marketing-hub': 'hub', 'marketing-dashboard': 'dashboard', 'marketing-campaigns': 'campaigns',
              'marketing-create': 'create', 'marketing-automations': 'automations', 'marketing-whatsapp': 'whatsapp',
              'marketing-email': 'email', 'marketing-coupons': 'coupons', 'marketing-links': 'links',
              'marketing-affiliates': 'affiliates', 'marketing-tracking': 'tracking', 'marketing-reports': 'reports'
            } as Record<string, any>)[page]}
            notify={notify}
            onNavigate={navigate}
          />
        )}

        {/* REMARKETING */}
        {page.startsWith('remarketing-') && (
          <RemarketingPage
            events={visibleEvents}
            producerId={scopedProducerId}
            producerName={scopedProducerId === null ? 'Todas as produtoras' : (producers.find(p => p.id === scopedProducerId)?.name || 'Produtora')}
            mode={({
              'remarketing-hub': 'hub', 'remarketing-dashboard': 'dashboard', 'remarketing-carts': 'carts',
              'remarketing-audiences': 'audiences', 'remarketing-segments': 'segments', 'remarketing-flows': 'flows',
              'remarketing-whatsapp': 'whatsapp', 'remarketing-email': 'email', 'remarketing-payments': 'payments',
              'remarketing-inactive': 'inactive', 'remarketing-postevent': 'postevent', 'remarketing-automation': 'automation',
              'remarketing-reports': 'reports'
            } as Record<string, any>)[page]}
            notify={notify}
            onNavigate={navigate}
          />
        )}

        {/* SAC */}
        {page.startsWith('sac-') && (
          <SupportPage
            events={visibleEvents}
            producerId={scopedProducerId}
            producerName={scopedProducerId === null ? 'Todas as produtoras' : (producers.find(p => p.id === scopedProducerId)?.name || 'Produtora')}
            mode={({
              'sac-hub': 'hub', 'sac-dashboard': 'dashboard', 'sac-tickets': 'tickets', 'sac-new': 'new',
              'sac-sla': 'sla', 'sac-integrations': 'integrations', 'sac-knowledge': 'knowledge', 'sac-reports': 'reports'
            } as Record<string, any>)[page]}
            notify={notify}
            onNavigate={navigate}
          />
        )}

        {/* POS */}
        {page === 'pos' && <POSPage events={visibleEvents} producerId={scopedProducerId} producerName={scopedProducerName} initialTab="overview" notify={notify} />}
        {page === 'pos-terminals' && <POSPage events={visibleEvents} producerId={scopedProducerId} producerName={scopedProducerName} initialTab="terminals" notify={notify} />}
        {page === 'pos-sales' && <POSPage events={visibleEvents} producerId={scopedProducerId} producerName={scopedProducerName} initialTab="sales" notify={notify} />}
        {page === 'pos-closing' && <POSPage events={visibleEvents} producerId={scopedProducerId} producerName={scopedProducerName} initialTab="closing" notify={notify} />}
        </Suspense>
        </PageErrorBoundary>
        <PayoutRequestModal open={payoutOpen} onClose={() => setPayoutOpen(false)} producerId={scopedProducerId} producerName={scopedProducerName} notify={notify} onDone={() => setPayoutRefresh(n => n + 1)} />
      </main>

      <AppFooter />
      <ScrollTop />
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={paletteItems} favorites={favorites} onSelect={navigate} />
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  )
}
