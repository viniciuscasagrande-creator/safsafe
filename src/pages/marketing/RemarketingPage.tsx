import { useEffect, useMemo, useState } from 'react'
import {
  Clock3, CreditCard, Download, FileBarChart, GitBranch, LayoutDashboard, Mail, MessageCircle, Repeat2,
  ShoppingCart, Target, TrendingUp, UserRoundCheck, Users, Workflow, Zap,
} from 'lucide-react'
import type { EventItem } from '../../data/events'
import type { PageKey } from '../../components/layout/ModuleSidebar'
import RecoveryCenterPage from './RecoveryCenterPage'
import {
  getAutomationFlows, getRecoveries, getRecoveryDashboard,
  type AutomationFlow, type RecoveryDashboard, type RecoveryOpportunity,
} from '../../services/api'
import { downloadCsv, Empty, EventFilter, HubGrid, Intro, Kpi, labelOf, money, num, pct, type HubItem } from './shared'

type Mode = 'hub' | 'dashboard' | 'carts' | 'audiences' | 'segments' | 'flows' | 'whatsapp' | 'email' | 'payments' | 'inactive' | 'postevent' | 'automation' | 'reports'
type Props = {
  events: EventItem[]
  producerName: string
  producerId: number | null
  mode: Mode
  notify: (m: string) => void
  onNavigate: (p: PageKey) => void
}

const hubItems: HubItem[] = [
  { page: 'remarketing-dashboard', title: 'Dashboard', desc: 'Recuperação, receita e conversão.', icon: LayoutDashboard },
  { page: 'remarketing-carts', title: 'Carrinhos Abandonados', desc: 'Compras interrompidas e recuperação.', icon: ShoppingCart },
  { page: 'remarketing-audiences', title: 'Públicos', desc: 'Audiências prontas para ativação.', icon: Users },
  { page: 'remarketing-segments', title: 'Segmentações', desc: 'Regras e grupos inteligentes.', icon: GitBranch },
  { page: 'remarketing-flows', title: 'Fluxos de Recuperação', desc: 'Jornadas automatizadas multicanal.', icon: Repeat2 },
  { page: 'remarketing-whatsapp', title: 'WhatsApp Remarketing', desc: 'Recuperações pelo WhatsApp.', icon: MessageCircle },
  { page: 'remarketing-email', title: 'E-mail Remarketing', desc: 'Recuperações por e-mail.', icon: Mail },
  { page: 'remarketing-payments', title: 'Recuperação de Pagamento', desc: 'PIX e cartões pendentes.', icon: CreditCard },
  { page: 'remarketing-inactive', title: 'Clientes Inativos', desc: 'Reativação e recorrência.', icon: UserRoundCheck },
  { page: 'remarketing-postevent', title: 'Pós-Evento', desc: 'Relacionamento depois do evento.', icon: Clock3 },
  { page: 'remarketing-automation', title: 'Remarketing Automático', desc: 'Gatilhos e fila de envio.', icon: Zap },
  { page: 'remarketing-reports', title: 'Relatórios', desc: 'Receita recuperada e exportação CSV.', icon: FileBarChart },
]

const kindLabel: Record<string, string> = { carrinho: 'Carrinho', pagamento: 'Pagamento', inativo: 'Cliente inativo', pos_evento: 'Pós-evento' }

export default function RemarketingPage({ events, producerName, producerId, mode, notify, onNavigate }: Props) {
  const pid = producerId || undefined

  if (mode === 'hub') return (
    <section className="growth-page">
      <Intro tone="remarketing" eyebrow="REMARKETING" title="Hub Remarketing" text={`${producerName} · recupere vendas e reengaje participantes.`} />
      <HubGrid items={hubItems} tone="remarketing" onNavigate={onNavigate} />
    </section>
  )
  if (mode === 'dashboard') return <Dashboard producerId={pid} producerName={producerName} events={events} notify={notify} onNavigate={onNavigate} />
  if (mode === 'reports') return <Reports producerId={pid} producerName={producerName} events={events} notify={notify} />
  if (mode === 'audiences' || mode === 'segments') {
    const title = mode === 'audiences' ? 'Públicos' : 'Segmentações'
    return (
      <section className="growth-page">
        <Intro tone="remarketing" eyebrow="REMARKETING" title={title} text={producerName} />
        <Empty icon={mode === 'audiences' ? Users : GitBranch} title={`${title} em construção`}
          text={mode === 'audiences'
            ? 'Públicos montados a partir de compradores, carrinhos abandonados e participantes, com exportação para Meta e Google, estão na próxima etapa da reconstrução.'
            : 'Regras de segmentação (evento, valor gasto, recência, canal de origem) estão na próxima etapa da reconstrução.'}>
          <button className="btn primary" onClick={() => onNavigate('remarketing-carts')}><ShoppingCart size={16} /> Ver carrinhos abandonados</button>
        </Empty>
      </section>
    )
  }
  return <RecoveryCenterPage producerId={producerId} producerName={producerName} events={events} mode={mode} notify={notify} />
}

function useRemarketingData(producerId: number | undefined, eventId: number | undefined, notify: (m: string) => void) {
  const [dashboard, setDashboard] = useState<RecoveryDashboard | null>(null)
  const [rows, setRows] = useState<RecoveryOpportunity[]>([])
  const [flows, setFlows] = useState<AutomationFlow[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    setLoading(true)
    Promise.all([getRecoveryDashboard(producerId, eventId), getRecoveries(producerId, eventId), getAutomationFlows(producerId, eventId)])
      .then(([d, r, f]) => { if (active) { setDashboard(d); setRows(r); setFlows(f) } })
      .catch(e => notify(e.message))
      .finally(() => active && setLoading(false))
    return () => { active = false }
  }, [producerId, eventId])
  return { dashboard, rows, flows, loading }
}

function byKind(rows: RecoveryOpportunity[]) {
  const map = new Map<string, { kind: string; total: number; recovered: number; potential: number; revenue: number }>()
  for (const r of rows) {
    const row = map.get(r.kind) || { kind: r.kind, total: 0, recovered: 0, potential: 0, revenue: 0 }
    row.total++
    row.potential += r.amountCents
    if (r.status === 'recuperado') { row.recovered++; row.revenue += r.revenueCents }
    map.set(r.kind, row)
  }
  return [...map.values()]
}

/* ---------- Dashboard ---------- */

function Dashboard({ producerId, producerName, events, notify, onNavigate }: { producerId?: number; producerName: string; events: EventItem[]; notify: (m: string) => void; onNavigate: (p: PageKey) => void }) {
  const [eventId, setEventId] = useState<number | undefined>()
  const { dashboard: d, rows, flows, loading } = useRemarketingData(producerId, eventId, notify)
  const total = rows.length
  const channels = useMemo(() => Object.entries(d?.byChannel || {}).sort((a, b) => b[1].revenueCents - a[1].revenueCents), [d])
  const channelRevenue = channels.reduce((n, [, c]) => n + c.revenueCents, 0)
  const activeFlows = flows.filter(f => f.status === 'ativo')

  return (
    <section className="growth-page">
      <EventFilter producerName={producerName} events={events} eventId={eventId} onChange={setEventId} />
      <Intro tone="remarketing" eyebrow="REMARKETING" title="Dashboard Remarketing" text={loading ? 'Carregando dados...' : `${total} oportunidade(s) de recuperação no contexto.`}>
        <button className="btn secondary" onClick={() => onNavigate('remarketing-reports')}><FileBarChart size={17} /> Relatórios</button>
        <button className="btn primary" onClick={() => onNavigate('remarketing-carts')}><ShoppingCart size={17} /> Carrinhos</button>
      </Intro>

      <div className="growth-kpis">
        <Kpi label="Oportunidades abertas" value={num(d?.open || 0)} sub={`${num(d?.inRecovery || 0)} em recuperação`} icon={ShoppingCart} />
        <Kpi label="Potencial em aberto" value={money(d?.potentialCents || 0)} sub="Valor dos carrinhos e pagamentos" icon={Target} />
        <Kpi label="Receita recuperada" value={money(d?.recoveredCents || 0)} sub={`${num(d?.recovered || 0)} venda(s) recuperada(s)`} icon={TrendingUp} />
        <Kpi label="Taxa de recuperação" value={pct(d?.recovered || 0, total)} sub="Recuperadas ÷ oportunidades" icon={Repeat2} />
      </div>

      {!loading && !total && !flows.length ? (
        <Empty icon={Repeat2} title="Sem oportunidades ainda" text="Carrinhos abandonados e pagamentos pendentes aparecem aqui automaticamente quando os links UTM registram abandono." />
      ) : (
        <div className="growth-grid">
          <article className="growth-panel">
            <div className="panel-head"><div><h3>Recuperação por canal</h3><p>Tentativas, vendas recuperadas e receita</p></div></div>
            <div className="channel-list">
              {channels.map(([channel, c]) => (
                <div className="channel-row" key={channel}>
                  <div><span>{labelOf(channel)} · {num(c.recovered)}/{num(c.attempts)} tentativas</span><b>{money(c.revenueCents)}</b></div>
                  <div className="channel-track"><i style={{ width: channelRevenue ? `${(c.revenueCents / channelRevenue) * 100}%` : '0%' }} /></div>
                </div>
              ))}
              {!channels.length && <p className="muted">Nenhuma tentativa de contato registrada.</p>}
            </div>
          </article>
          <article className="growth-panel">
            <div className="panel-head">
              <div><h3>Fluxos ativos</h3><p>{activeFlows.length} de {flows.length} automação(ões)</p></div>
              <button className="btn secondary" onClick={() => onNavigate('remarketing-flows')}><Workflow size={16} /> Ver fluxos</button>
            </div>
            <div className="flow-list">
              {activeFlows.slice(0, 6).map(f => (
                <div className="flow-row" key={f.id}>
                  <span><b>{f.name}</b><small>{labelOf(f.channel)} · {num(f.sentCount)} envio(s) · {num(f.convertedCount)} conversão(ões)</small></span>
                  <i>{money(f.revenueCents)}</i>
                </div>
              ))}
              {!activeFlows.length && <p className="muted">Nenhum fluxo ativo.</p>}
            </div>
          </article>
        </div>
      )}
    </section>
  )
}

/* ---------- Relatórios ---------- */

function Reports({ producerId, producerName, events, notify }: { producerId?: number; producerName: string; events: EventItem[]; notify: (m: string) => void }) {
  const [eventId, setEventId] = useState<number | undefined>()
  const { dashboard: d, rows, loading } = useRemarketingData(producerId, eventId, notify)
  const kinds = byKind(rows)
  const campaigns = d?.campaigns || []
  const stamp = new Date().toISOString().slice(0, 10)

  const exportRows = () => downloadCsv(`remarketing-${stamp}.csv`,
    ['Código', 'Cliente', 'E-mail', 'Telefone', 'Tipo', 'Evento', 'Campanha UTM', 'Canal', 'Valor', 'Status', 'Tentativas', 'Receita recuperada'],
    rows.map(r => [r.code, r.customerName, r.email || '', r.phone || '', kindLabel[r.kind] || r.kind, r.event?.title || '',
      r.trackingLink?.campaign || r.trackingLink?.name || '', labelOf(r.preferredChannel), money(r.amountCents), r.status.replace('_', ' '),
      r.attemptCount || 0, money(r.revenueCents)]))

  const exportCampaigns = () => downloadCsv(`remarketing-campanhas-${stamp}.csv`,
    ['Campanha UTM', 'Origem', 'Oportunidades', 'Recuperadas', 'Taxa', 'Receita'],
    campaigns.map(c => [c.campaign, labelOf(c.source), c.opportunities, c.recovered, pct(c.recovered, c.opportunities), money(c.revenueCents)]))

  return (
    <section className="growth-page">
      <EventFilter producerName={producerName} events={events} eventId={eventId} onChange={setEventId} />
      <Intro tone="remarketing" eyebrow="REMARKETING" title="Relatórios de Remarketing" text={loading ? 'Carregando dados...' : 'Recuperação por tipo e por campanha de origem. Exporte em CSV para abrir no Excel.'}>
        <button className="btn secondary" disabled={!rows.length} onClick={exportRows}><Download size={16} /> Exportar oportunidades</button>
      </Intro>

      <article className="growth-panel">
        <div className="panel-head"><div><h3>Por tipo de oportunidade</h3><p>{rows.length} oportunidade(s)</p></div></div>
        <div className="table-scroll">
          <table className="growth-table">
            <thead><tr><th>Tipo</th><th>Oportunidades</th><th>Recuperadas</th><th>Taxa</th><th>Potencial</th><th>Receita recuperada</th></tr></thead>
            <tbody>
              {kinds.map(k => (
                <tr key={k.kind}><td><strong>{kindLabel[k.kind] || k.kind}</strong></td><td>{k.total}</td><td>{k.recovered}</td><td>{pct(k.recovered, k.total)}</td><td>{money(k.potential)}</td><td>{money(k.revenue)}</td></tr>
              ))}
              {!kinds.length && <tr><td colSpan={6}>Nenhuma oportunidade no contexto.</td></tr>}
            </tbody>
          </table>
        </div>
      </article>

      <article className="growth-panel">
        <div className="panel-head">
          <div><h3>Por campanha de origem (UTM)</h3><p>A receita recuperada fica atribuída ao link que iniciou a jornada</p></div>
          <button className="btn secondary" disabled={!campaigns.length} onClick={exportCampaigns}><Download size={16} /> Exportar CSV</button>
        </div>
        <div className="table-scroll">
          <table className="growth-table">
            <thead><tr><th>Campanha</th><th>Origem</th><th>Oportunidades</th><th>Recuperadas</th><th>Taxa</th><th>Receita</th></tr></thead>
            <tbody>
              {campaigns.map(c => (
                <tr key={c.campaign}><td><strong>{c.campaign}</strong></td><td>{labelOf(c.source)}</td><td>{c.opportunities}</td><td>{c.recovered}</td><td>{pct(c.recovered, c.opportunities)}</td><td>{money(c.revenueCents)}</td></tr>
              ))}
              {!campaigns.length && <tr><td colSpan={6}>Nenhuma oportunidade vinculada a link UTM.</td></tr>}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  )
}
