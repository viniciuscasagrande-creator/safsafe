import { useEffect, useMemo, useState } from 'react'
import {
  BarChart3, Bot, CircleGauge, Download, FileBarChart, LayoutDashboard, Link2, Mail, MessageCircle,
  MousePointerClick, Plus, QrCode, Tags, Target, TrendingUp, UsersRound, WalletCards,
} from 'lucide-react'
import type { EventItem } from '../../data/events'
import type { PageKey } from '../../components/layout/ModuleSidebar'
import AutomationCenterPage from './AutomationCenterPage'
import Modal from '../../components/ui/Modal'
import CouponsPage from './CouponsPage'
import AffiliatesPage from './AffiliatesPage'
import UtmConversionsCenter from '../../components/marketing/UtmConversionsCenter'
import TrackingIntegrationsManager from '../../components/marketing/TrackingIntegrationsManager'
import {
  createMarketingCampaign, getMarketingCampaigns, getTrackingLinks, updateMarketingCampaign,
  type MarketingCampaign, type TrackingLink,
} from '../../services/api'
import { downloadCsv, Empty, EventFilter, HubGrid, Intro, Kpi, labelOf, money, num, pct, type HubItem } from './shared'

type Mode = 'hub' | 'dashboard' | 'campaigns' | 'create' | 'automations' | 'whatsapp' | 'email' | 'coupons' | 'links' | 'affiliates' | 'tracking' | 'reports'
type Props = {
  events: EventItem[]
  producerName: string
  producerId: number | null
  mode: Mode
  notify: (m: string) => void
  onNavigate: (p: PageKey) => void
}

const hubItems: HubItem[] = [
  { page: 'marketing-dashboard', title: 'Dashboard', desc: 'Receita, conversões, funil e canais.', icon: LayoutDashboard },
  { page: 'marketing-campaigns', title: 'Campanhas', desc: 'Criação, status e métricas por campanha.', icon: Target },
  { page: 'marketing-automations', title: 'Automações', desc: 'Fluxos automáticos de comunicação.', icon: Bot },
  { page: 'marketing-whatsapp', title: 'WhatsApp', desc: 'Templates de mensagens.', icon: MessageCircle },
  { page: 'marketing-email', title: 'E-mail Marketing', desc: 'Templates e disparos de e-mail.', icon: Mail },
  { page: 'marketing-coupons', title: 'Cupons e Promoções', desc: 'Ofertas, vouchers e descontos.', icon: Tags },
  { page: 'marketing-links', title: 'Links, UTMs e QR Codes', desc: 'Rastreamento de origem e conversão.', icon: QrCode },
  { page: 'marketing-affiliates', title: 'Afiliados e Parceiros', desc: 'Performance de parceiros e comissões.', icon: UsersRound },
  { page: 'marketing-tracking', title: 'Pixel & Analytics', desc: 'Meta Pixel, Conversion API, GA4.', icon: CircleGauge },
  { page: 'marketing-communications', title: 'Integrações de Comunicação', desc: 'Canais, fila de envio e LGPD.', icon: Link2 },
  { page: 'marketing-reports', title: 'Relatórios', desc: 'ROI, ROAS, canais e exportação CSV.', icon: FileBarChart },
]

export default function MarketingPage({ events, producerName, producerId, mode, notify, onNavigate }: Props) {
  const pid = producerId || undefined

  if (mode === 'hub') return (
    <section className="growth-page">
      <Intro eyebrow="MARKETING & GROWTH" title="Hub Marketing" text={`${producerName} · aquisição, campanhas, automações e mensuração.`} />
      <HubGrid items={hubItems} tone="marketing" onNavigate={onNavigate} />
    </section>
  )
  if (mode === 'dashboard') return <Dashboard producerId={pid} producerName={producerName} events={events} notify={notify} onNavigate={onNavigate} />
  if (mode === 'reports') return <Reports producerId={pid} producerName={producerName} events={events} notify={notify} />
  if (mode === 'campaigns' || mode === 'create') return <Campaigns producerId={pid} events={events} createOnly={mode === 'create'} notify={notify} onNavigate={onNavigate} />
  if (mode === 'links') return <Links events={events} notify={notify} />
  if (mode === 'tracking') return <section className="growth-page"><TrackingIntegrationsManager producerId={producerId} events={events} notify={notify} /></section>
  if (mode === 'automations' || mode === 'whatsapp' || mode === 'email') return <AutomationCenterPage producerId={producerId} producerName={producerName} events={events} mode={mode} notify={notify} />

  if (mode === 'coupons') return <CouponsPage producerId={producerId} producerName={producerName} events={events} notify={notify} />
  return <AffiliatesPage producerId={producerId} producerName={producerName} events={events} notify={notify} />
}

/* ---------- dados compartilhados por Dashboard e Relatórios ---------- */

function useMarketingData(producerId: number | undefined, eventId: number | undefined, notify: (m: string) => void) {
  const [campaigns, setCampaigns] = useState<MarketingCampaign[]>([])
  const [links, setLinks] = useState<TrackingLink[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let active = true
    setLoading(true)
    Promise.all([getMarketingCampaigns(producerId, eventId), getTrackingLinks(producerId, eventId)])
      .then(([c, l]) => { if (active) { setCampaigns(c); setLinks(l) } })
      .catch(e => notify(e.message))
      .finally(() => active && setLoading(false))
    return () => { active = false }
  }, [producerId, eventId])
  return { campaigns, links, loading }
}

function totals(campaigns: MarketingCampaign[]) {
  return campaigns.reduce((t, c) => ({
    revenue: t.revenue + c.revenueCents,
    spent: t.spent + c.spentCents,
    budget: t.budget + c.budgetCents,
    impressions: t.impressions + c.impressions,
    clicks: t.clicks + c.clicks,
    conversions: t.conversions + c.conversions,
  }), { revenue: 0, spent: 0, budget: 0, impressions: 0, clicks: 0, conversions: 0 })
}

function bySource(links: TrackingLink[]) {
  const map = new Map<string, { source: string; links: number; clicks: number; conversions: number }>()
  for (const l of links) {
    const key = l.source || 'direto'
    const row = map.get(key) || { source: key, links: 0, clicks: 0, conversions: 0 }
    row.links++; row.clicks += l.clicks; row.conversions += l.conversions
    map.set(key, row)
  }
  return [...map.values()].sort((a, b) => b.conversions - a.conversions)
}

function roas(revenue: number, spent: number) {
  return spent ? `${(revenue / spent).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}x` : '—'
}

/* ---------- Dashboard ---------- */

function Dashboard({ producerId, producerName, events, notify, onNavigate }: { producerId?: number; producerName: string; events: EventItem[]; notify: (m: string) => void; onNavigate: (p: PageKey) => void }) {
  const [eventId, setEventId] = useState<number | undefined>()
  const { campaigns, links, loading } = useMarketingData(producerId, eventId, notify)
  const t = useMemo(() => totals(campaigns), [campaigns])
  const linkClicks = links.reduce((n, l) => n + l.clicks, 0)

  const channels = useMemo(() => {
    const map = new Map<string, number>()
    campaigns.forEach(c => map.set(c.channel, (map.get(c.channel) || 0) + c.revenueCents))
    return [...map.entries()].sort((a, b) => b[1] - a[1])
  }, [campaigns])

  const funnel = [
    { label: 'Impressões', n: t.impressions },
    { label: 'Cliques em campanhas', n: t.clicks },
    { label: 'Cliques em links UTM', n: linkClicks },
    { label: 'Conversões', n: t.conversions },
  ]
  const funnelMax = Math.max(...funnel.map(f => f.n), 1)

  return (
    <section className="growth-page">
      <EventFilter producerName={producerName} events={events} eventId={eventId} onChange={setEventId} />
      <Intro eyebrow="MARKETING & GROWTH" title="Dashboard Marketing" text={loading ? 'Carregando dados...' : `${campaigns.length} campanha(s) e ${links.length} link(s) rastreável(is) no contexto.`}>
        <button className="btn secondary" onClick={() => onNavigate('marketing-reports')}><FileBarChart size={17} /> Relatórios</button>
        <button data-perm="create" className="btn primary" onClick={() => onNavigate('marketing-create')}><Plus size={17} /> Criar Campanha</button>
      </Intro>

      <div className="growth-kpis">
        <Kpi label="Receita gerada" value={money(t.revenue)} sub="Soma das campanhas" icon={WalletCards} />
        <Kpi label="Conversões" value={num(t.conversions)} sub={`Taxa sobre cliques: ${pct(t.conversions, t.clicks)}`} icon={MousePointerClick} />
        <Kpi label="Investimento" value={money(t.spent)} sub={`Orçamento: ${money(t.budget)}`} icon={TrendingUp} />
        <Kpi label="ROAS" value={roas(t.revenue, t.spent)} sub="Receita ÷ investimento" icon={BarChart3} />
      </div>

      {!loading && !campaigns.length && !links.length ? (
        <Empty icon={Target} title="Nenhuma campanha ainda" text="Crie a primeira campanha ou um link UTM para começar a medir resultados.">
          <button data-perm="create" className="btn primary" onClick={() => onNavigate('marketing-create')}><Plus size={16} /> Criar campanha</button>
        </Empty>
      ) : (
        <div className="growth-grid">
          <article className="growth-panel">
            <div className="panel-head"><div><h3>Funil</h3><p>Da impressão até a conversão</p></div></div>
            <div className="funnel">
              {funnel.map(f => (
                <div key={f.label} className="funnel-step" style={{ width: `${Math.max(28, (f.n / funnelMax) * 100)}%` }}>
                  <span>{f.label}</span><b>{num(f.n)}</b>
                </div>
              ))}
            </div>
          </article>
          <article className="growth-panel">
            <div className="panel-head"><div><h3>Receita por canal</h3><p>Participação de cada canal na receita das campanhas</p></div></div>
            <div className="channel-list">
              {channels.map(([channel, revenue]) => (
                <div className="channel-row" key={channel}>
                  <div><span>{labelOf(channel)}</span><b>{pct(revenue, t.revenue, 0)}</b></div>
                  <div className="channel-track"><i style={{ width: t.revenue ? `${(revenue / t.revenue) * 100}%` : '0%' }} /></div>
                </div>
              ))}
              {!channels.length && <p className="muted">Sem receita registrada.</p>}
            </div>
          </article>
        </div>
      )}

      {campaigns.length > 0 && (
        <article className="growth-panel">
          <div className="panel-head"><div><h3>Melhores campanhas</h3><p>Ordenadas por receita</p></div></div>
          <div className="table-scroll">
            <table className="growth-table">
              <thead><tr><th>Campanha</th><th>Canal</th><th>Evento</th><th>Receita</th><th>Conversões</th><th>ROAS</th></tr></thead>
              <tbody>
                {[...campaigns].sort((a, b) => b.revenueCents - a.revenueCents).slice(0, 5).map(c => (
                  <tr key={c.id}>
                    <td><strong>{c.name}</strong></td><td>{labelOf(c.channel)}</td><td>{c.event?.title || 'Todos'}</td>
                    <td>{money(c.revenueCents)}</td><td>{num(c.conversions)}</td><td>{roas(c.revenueCents, c.spentCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      )}
    </section>
  )
}

/* ---------- Relatórios ---------- */

function Reports({ producerId, producerName, events, notify }: { producerId?: number; producerName: string; events: EventItem[]; notify: (m: string) => void }) {
  const [eventId, setEventId] = useState<number | undefined>()
  const { campaigns, links, loading } = useMarketingData(producerId, eventId, notify)
  const t = totals(campaigns)
  const sources = bySource(links)
  const stamp = new Date().toISOString().slice(0, 10)

  const exportCampaigns = () => downloadCsv(`campanhas-${stamp}.csv`,
    ['Campanha', 'Canal', 'Status', 'Evento', 'Orçamento', 'Investido', 'Receita', 'Impressões', 'Cliques', 'CTR', 'Conversões', 'CPA', 'ROAS'],
    campaigns.map(c => [c.name, labelOf(c.channel), c.status, c.event?.title || 'Todos', money(c.budgetCents), money(c.spentCents), money(c.revenueCents),
      c.impressions, c.clicks, pct(c.clicks, c.impressions, 2), c.conversions, c.conversions ? money(c.spentCents / c.conversions) : '—', roas(c.revenueCents, c.spentCents)]))

  const exportSources = () => downloadCsv(`origens-utm-${stamp}.csv`,
    ['Origem', 'Links', 'Cliques', 'Conversões', 'Taxa de conversão'],
    sources.map(s => [labelOf(s.source), s.links, s.clicks, s.conversions, pct(s.conversions, s.clicks, 2)]))

  return (
    <section className="growth-page">
      <EventFilter producerName={producerName} events={events} eventId={eventId} onChange={setEventId} />
      <Intro eyebrow="MARKETING & GROWTH" title="Relatórios de Marketing" text={loading ? 'Carregando dados...' : 'Desempenho por campanha e por origem de tráfego. Exporte em CSV para abrir no Excel.'} />

      <div className="growth-kpis">
        <Kpi label="Receita" value={money(t.revenue)} icon={WalletCards} />
        <Kpi label="Investido" value={money(t.spent)} icon={TrendingUp} />
        <Kpi label="CPA médio" value={t.conversions ? money(t.spent / t.conversions) : '—'} sub="Investido ÷ conversões" icon={Target} />
        <Kpi label="ROAS" value={roas(t.revenue, t.spent)} icon={BarChart3} />
      </div>

      <article className="growth-panel">
        <div className="panel-head">
          <div><h3>Por campanha</h3><p>{campaigns.length} campanha(s)</p></div>
          <button className="btn secondary" disabled={!campaigns.length} onClick={exportCampaigns}><Download size={16} /> Exportar CSV</button>
        </div>
        <div className="table-scroll">
          <table className="growth-table">
            <thead><tr><th>Campanha</th><th>Canal</th><th>Status</th><th>Investido</th><th>Receita</th><th>CTR</th><th>Conversões</th><th>CPA</th><th>ROAS</th></tr></thead>
            <tbody>
              {campaigns.map(c => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong><small className="phase13-cell-sub">{c.event?.title || 'Todos os eventos'}</small></td>
                  <td>{labelOf(c.channel)}</td>
                  <td><span className={`status-badge ${c.status === 'ativa' ? 'green' : 'orange'}`}>{c.status}</span></td>
                  <td>{money(c.spentCents)}</td><td>{money(c.revenueCents)}</td>
                  <td>{pct(c.clicks, c.impressions, 2)}</td><td>{num(c.conversions)}</td>
                  <td>{c.conversions ? money(c.spentCents / c.conversions) : '—'}</td><td>{roas(c.revenueCents, c.spentCents)}</td>
                </tr>
              ))}
              {!campaigns.length && <tr><td colSpan={9}>Nenhuma campanha no contexto.</td></tr>}
            </tbody>
          </table>
        </div>
      </article>

      <article className="growth-panel">
        <div className="panel-head">
          <div><h3>Por origem (links UTM)</h3><p>{links.length} link(s) rastreável(is)</p></div>
          <button className="btn secondary" disabled={!sources.length} onClick={exportSources}><Download size={16} /> Exportar CSV</button>
        </div>
        <div className="table-scroll">
          <table className="growth-table">
            <thead><tr><th>Origem</th><th>Links</th><th>Cliques</th><th>Conversões</th><th>Taxa de conversão</th></tr></thead>
            <tbody>
              {sources.map(s => (
                <tr key={s.source}><td><strong>{labelOf(s.source)}</strong></td><td>{s.links}</td><td>{num(s.clicks)}</td><td>{num(s.conversions)}</td><td>{pct(s.conversions, s.clicks, 2)}</td></tr>
              ))}
              {!sources.length && <tr><td colSpan={5}>Nenhum link UTM no contexto.</td></tr>}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  )
}

/* ---------- Campanhas ---------- */

function Campaigns({ producerId, events, createOnly, notify, onNavigate }: { producerId?: number; events: EventItem[]; createOnly: boolean; notify: (m: string) => void; onNavigate: (p: PageKey) => void }) {
  const [rows, setRows] = useState<MarketingCampaign[]>([])
  const [loading, setLoading] = useState(true)
  const [filterEventId, setFilterEventId] = useState<number | undefined>()
  const [formEventId, setFormEventId] = useState<number | undefined>()
  const [form, setForm] = useState({ name: '', channel: 'instagram', objective: 'conversao', budget: '' })
  const [open, setOpen] = useState(createOnly)
  useEffect(() => { if (createOnly) setOpen(true) }, [createOnly])
  useEffect(() => { setFilterEventId(undefined) }, [producerId])
  // Fechar o modal de "Criar Campanha" leva à lista de campanhas.
  const closeModal = () => { setOpen(false); if (createOnly) onNavigate('marketing-campaigns') }

  const load = () => {
    setLoading(true)
    getMarketingCampaigns(producerId, filterEventId).then(setRows).catch(e => notify(e.message)).finally(() => setLoading(false))
  }
  useEffect(load, [producerId, filterEventId])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await createMarketingCampaign({
        name: form.name, channel: form.channel, objective: form.objective, status: 'rascunho',
        budgetCents: Math.round(Number(form.budget || 0) * 100), producerId, eventId: formEventId,
      })
      setForm({ ...form, name: '', budget: '' })
      setFormEventId(undefined)
      notify('Campanha criada com sucesso.')
      setOpen(false)
      if (createOnly) onNavigate('marketing-campaigns')
      else load()
    } catch (err: any) { notify(err.message) }
  }

  const toggle = async (r: MarketingCampaign) => {
    try {
      await updateMarketingCampaign(r.id, { status: r.status === 'ativa' ? 'pausada' : 'ativa' })
      notify('Status atualizado.')
      load()
    } catch (err: any) { notify(err.message) }
  }

  return (
    <section className="growth-page">
      <Intro eyebrow="MARKETING & GROWTH" title={createOnly ? 'Criar Campanha' : 'Campanhas'} text="Campanhas isoladas por produtora e, opcionalmente, por evento." />
      <article className="growth-panel">
        <div className="list-toolbar">
          <div className="panel-head"><div><h3>Campanhas cadastradas</h3><p>{loading ? 'Carregando...' : `${rows.length} campanha(s)`}</p></div></div>
          <div className="page-actions">
            <select className="toolbar-select" value={filterEventId ?? ''} onChange={e => setFilterEventId(e.target.value ? Number(e.target.value) : undefined)}>
              <option value="">Todos os eventos</option>
              {events.map(ev => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
            </select>
            <button data-perm="create" className="btn primary" onClick={() => setOpen(true)}><Plus size={16} /> Nova campanha</button>
          </div>
        </div>
        <div className="table-scroll">
          <table className="growth-table">
            <thead><tr><th>Campanha</th><th>Canal</th><th>Status</th><th>Evento</th><th>Receita</th><th>Conversões</th><th>Ação</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td><strong>{r.name}</strong></td><td>{labelOf(r.channel)}</td>
                  <td><span className={`status-badge ${r.status === 'ativa' ? 'green' : 'orange'}`}>{r.status}</span></td>
                  <td>{r.event?.title || 'Todos'}</td><td>{money(r.revenueCents)}</td><td>{num(r.conversions)}</td>
                  <td><button data-perm="edit" className="icon-action" onClick={() => toggle(r)}>{r.status === 'ativa' ? 'Pausar' : 'Ativar'}</button></td>
                </tr>
              ))}
              {!loading && !rows.length && <tr><td colSpan={7}>Nenhuma campanha cadastrada.</td></tr>}
            </tbody>
          </table>
        </div>
      </article>

      <Modal open={open} onClose={closeModal} title="Nova campanha" description="Campanha da produtora, opcionalmente vinculada a um evento." icon={Target} size="lg"
        footer={<><button className="btn secondary" onClick={closeModal}>Cancelar</button><button data-perm="create" className="btn primary" form="campaign-form"><Plus size={16} /> Criar campanha</button></>}>
        <form id="campaign-form" className="modal-form-grid" onSubmit={submit}>
          <label>Evento
            <select value={formEventId ?? ''} onChange={e => setFormEventId(e.target.value ? Number(e.target.value) : undefined)}>
              <option value="">Sem evento específico</option>
              {events.map(ev => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
            </select>
          </label>
          <label>Nome<input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Último Lote" /></label>
          <div className="two">
            <label>Canal
              <select value={form.channel} onChange={e => setForm({ ...form, channel: e.target.value })}>
                <option value="instagram">Instagram</option><option value="facebook">Facebook</option><option value="google">Google</option>
                <option value="tiktok">TikTok</option><option value="whatsapp">WhatsApp</option><option value="email">E-mail</option><option value="afiliados">Afiliados</option>
              </select>
            </label>
            <label>Objetivo
              <select value={form.objective} onChange={e => setForm({ ...form, objective: e.target.value })}>
                <option value="conversao">Conversão (vendas)</option><option value="trafego">Tráfego</option><option value="alcance">Alcance</option><option value="engajamento">Engajamento</option>
              </select>
            </label>
          </div>
          <label>Orçamento (R$)<input type="number" min="0" step="0.01" value={form.budget} onChange={e => setForm({ ...form, budget: e.target.value })} /></label>
        </form>
      </Modal>
    </section>
  )
}

/* ---------- Links / UTM ---------- */

function Links({ events, notify }: { events: EventItem[]; notify: (m: string) => void }) {
  const [eventId, setEventId] = useState<number | undefined>(events[0]?.id)
  useEffect(() => {
    setEventId(cur => (cur && events.some(e => e.id === cur) ? cur : events[0]?.id))
  }, [events])
  const selectedEvent = events.find(e => e.id === eventId)
  return (
    <section className="growth-page utm-marketing-entry">
      <div className="growth-intro growth-actions">
        <div>
          <p className="eyebrow">TRACKING / CENTRAL UTM</p>
          <h2>Links, UTMs & Conversões</h2>
          <p>Selecione o evento. Dentro dele, a URL UTM escolhida alimenta toda a análise.</p>
        </div>
        <label className="utm-event-picker">
          <span>Evento em análise</span>
          <select value={eventId ?? ''} onChange={e => setEventId(e.target.value ? Number(e.target.value) : undefined)}>
            <option value="">Selecione um evento</option>
            {events.map(ev => <option key={ev.id} value={ev.id}>{ev.code} · {ev.title}</option>)}
          </select>
        </label>
      </div>
      {selectedEvent
        ? <UtmConversionsCenter event={selectedEvent} notify={notify} />
        : <Empty icon={Link2} title="A Central UTM começa pelo evento" text="Escolha um evento acima para ver e criar links rastreáveis, QR Codes e conversões." />}
    </section>
  )
}
