// Páginas de marketing dentro do contexto de um evento (GA4, Tráfego, Meta Ads, Remarketing).
// Usam os dados próprios de rastreamento da plataforma, filtrados pelo evento.
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import {
  Activity, BarChart3, CheckCircle2, CircleDollarSign, GitBranch, Globe2, Link2, Megaphone, MousePointerClick, Plus,
  ScanLine, ShoppingCart, Target, Ticket, TrendingUp, Users, Waves,
} from 'lucide-react'
import type { EventItem } from '../../data/events'
import type { PageKey } from '../../components/layout/ModuleSidebar'
import { getEventMarketingOverview, type EventMarketingOverview } from '../../services/api'
import { labelOf, money, num, pct } from '../marketing/shared'

type HeaderProps = { eyebrow: string; title: string; description: string; event: EventItem; action?: ReactNode }
type Props = { event: EventItem; onNavigate: (p: PageKey) => void; notify: (m: string) => void; Header: ComponentType<HeaderProps> }

function useOverview(eventId: number, notify: (m: string) => void) {
  const [data, setData] = useState<EventMarketingOverview | null>(null)
  useEffect(() => {
    let active = true
    setData(null)
    getEventMarketingOverview(eventId).then(d => active && setData(d)).catch(e => notify(e.message))
    return () => { active = false }
  }, [eventId])
  return data
}

function Kpi({ icon: Icon, label, value, note }: { icon: ComponentType<{ size?: number }>; label: string; value: string; note: string }) {
  return <div className="growth-kpi"><div className="kpi-top"><span>{label}</span><Icon size={18} /></div><strong>{value}</strong><small>{note}</small></div>
}

function Loading() {
  return <section className="growth-panel"><p className="muted">Carregando dados do evento...</p></section>
}

function Bars({ rows }: { rows: { label: string; value: number }[] }) {
  const max = Math.max(...rows.map(r => r.value), 1)
  return (
    <div className="metric-bars">
      {rows.map(r => (
        <div className="metric-bar" key={r.label}>
          <div><span>{r.label}</span><strong>{num(r.value)}</strong></div>
          <i><b style={{ width: `${(r.value / max) * 100}%` }} /></i>
        </div>
      ))}
    </div>
  )
}

const funnelSteps: [string, string][] = [
  ['view_content', 'Visualizou o evento'], ['added', 'Adicionou ao carrinho'], ['checkout', 'Iniciou o checkout'],
  ['finalized', 'Compra concluída'], ['abandoned', 'Abandonou'], ['removed', 'Removeu do carrinho'],
]
const providerLabel: Record<string, string> = { meta_pixel: 'Meta Pixel', ga4: 'Google Analytics 4', gtm: 'Google Tag Manager', google_ads: 'Google Ads' }
const scopeLabel: Record<string, string> = { event: 'do evento', producer: 'da produtora', global: 'global' }

/* ---------------- GA4 ---------------- */
export function EventGa4({ event, onNavigate, notify, Header }: Props) {
  const d = useOverview(event.id, notify)
  const ga4 = d?.tracking.find(t => t.provider === 'ga4')
  const f = (k: string) => d?.funnel[k]?.count || 0
  return (
    <div className="event-context-page">
      <Header eyebrow="ANALYTICS" title="Analytics GA4" description="Configuração do GA4 e funil de compra medido pelo rastreamento próprio da plataforma." event={event}
        action={<button className="btn secondary" onClick={() => onNavigate('event-pixel')}><ScanLine size={16} /> Pixels e tags</button>} />
      {!d ? <Loading /> : (
        <>
          <section className="growth-kpis event-context-kpis">
            <Kpi icon={BarChart3} label="GA4" value={ga4 && ga4.mode !== 'disabled' && ga4.externalId ? ga4.externalId : 'Não configurado'} note={ga4 ? `Configuração ${scopeLabel[ga4.scope] || ga4.scope}` : 'Configure em Pixel & Analytics'} />
            <Kpi icon={Users} label="Sessões rastreadas" value={num(d.traffic.sessions)} note="Visitantes vindos de links UTM" />
            <Kpi icon={Activity} label="Visualizações" value={num(f('view_content'))} note="Página do evento" />
            <Kpi icon={TrendingUp} label="Conversão" value={pct(f('finalized'), f('view_content') || d.traffic.sessions)} note="Compras ÷ visualizações" />
          </section>
          <section className="event-context-two-col">
            <div className="growth-panel">
              <div className="panel-head"><h3>Funil de compra</h3><p>Eventos registrados pelo rastreamento próprio</p></div>
              <Bars rows={funnelSteps.map(([k, label]) => ({ label, value: f(k) }))} />
            </div>
            <div className="growth-panel">
              <div className="panel-head"><h3>Tags ativas no evento</h3><p>Evento herda da produtora e do global quando não tem configuração própria</p></div>
              <div className="context-operation-list">
                {d.tracking.filter(t => providerLabel[t.provider]).map(t => (
                  <div className="context-operation-row" key={t.provider}>
                    <span>{providerLabel[t.provider]} <small>({scopeLabel[t.scope] || t.scope})</small></span>
                    <strong>{t.mode === 'disabled' ? 'Desativado' : t.externalId || 'Sem ID'}</strong>
                  </div>
                ))}
                {!d.tracking.length && <p className="muted">Nenhuma tag configurada.</p>}
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  )
}

/* ---------------- Tráfego ---------------- */
export function EventTraffic({ event, onNavigate, notify, Header }: Props) {
  const d = useOverview(event.id, notify)
  return (
    <div className="event-context-page">
      <Header eyebrow="AQUISIÇÃO" title="Tráfego do Evento" description="Cliques e vendas por origem, a partir dos links UTM deste evento." event={event}
        action={<button className="btn primary" onClick={() => onNavigate('event-utm')}><Link2 size={16} /> Central UTM</button>} />
      {!d ? <Loading /> : (
        <>
          <section className="growth-kpis event-context-kpis">
            <Kpi icon={MousePointerClick} label="Cliques" value={num(d.traffic.clicks)} note={`${d.traffic.links.length} link(s) UTM`} />
            <Kpi icon={Globe2} label="Sessões" value={num(d.traffic.sessions)} note="Visitantes atribuídos" />
            <Kpi icon={Ticket} label="Vendas atribuídas" value={num(d.traffic.convertedSessions)} note={`Conversão ${pct(d.traffic.convertedSessions, d.traffic.sessions)}`} />
            <Kpi icon={CircleDollarSign} label="Receita atribuída" value={money(d.traffic.attributedRevenueCents)} note="Pedidos pagos" />
          </section>
          {!d.traffic.sources.length ? (
            <section className="growth-panel feature-empty"><Link2 size={32} /><h3>Sem links UTM neste evento</h3><p>Crie links rastreáveis na Central UTM para medir de onde vêm as visitas.</p></section>
          ) : (
            <section className="event-context-two-col">
              <div className="growth-panel">
                <div className="panel-head"><h3>Origem do tráfego</h3><p>Cliques por origem</p></div>
                <div className="traffic-grid">
                  {d.traffic.sources.map(s => (
                    <div className="traffic-item" key={s.source}><span>{labelOf(s.source)}</span><strong>{num(s.clicks)}</strong><small>{pct(s.clicks, d.traffic.clicks)} · {num(s.conversions)} venda(s)</small></div>
                  ))}
                </div>
              </div>
              <div className="growth-panel">
                <div className="panel-head"><h3>Links com mais cliques</h3></div>
                <div className="context-operation-list">
                  {d.traffic.links.map(l => (
                    <div className="context-operation-row" key={l.id}><span>{l.name}<small> · {labelOf(l.source)}</small></span><strong>{num(l.clicks)} / {num(l.conversions)}</strong></div>
                  ))}
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}

/* ---------------- Meta Ads ---------------- */
export function EventMetaAds({ event, onNavigate, notify, Header }: Props) {
  const d = useOverview(event.id, notify)
  const meta = (d?.campaigns || []).filter(c => ['instagram', 'facebook', 'meta'].includes(c.channel))
  const t = meta.reduce((a, c) => ({ spent: a.spent + c.spentCents, revenue: a.revenue + c.revenueCents, clicks: a.clicks + c.clicks, impressions: a.impressions + c.impressions, conversions: a.conversions + c.conversions }), { spent: 0, revenue: 0, clicks: 0, impressions: 0, conversions: 0 })
  const roas = (r: number, s: number) => (s ? `${(r / s).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}x` : '—')
  return (
    <div className="event-context-page">
      <Header eyebrow="MÍDIA" title="Campanhas Meta Ads" description="Campanhas de Instagram e Facebook vinculadas a este evento." event={event}
        action={<button data-perm="create" className="btn primary" onClick={() => onNavigate('marketing-create')}><Plus size={16} /> Nova campanha</button>} />
      {!d ? <Loading /> : (
        <>
          <section className="growth-kpis event-context-kpis">
            <Kpi icon={CircleDollarSign} label="Investimento" value={money(t.spent)} note={`${meta.length} campanha(s)`} />
            <Kpi icon={MousePointerClick} label="Cliques" value={num(t.clicks)} note={`CTR ${pct(t.clicks, t.impressions, 2)}`} />
            <Kpi icon={Ticket} label="Conversões" value={num(t.conversions)} note="Compras atribuídas" />
            <Kpi icon={TrendingUp} label="ROAS" value={roas(t.revenue, t.spent)} note={`Receita ${money(t.revenue)}`} />
          </section>
          <section className="growth-panel">
            {!meta.length ? (
              <div className="feature-empty"><Megaphone size={32} /><h3>Nenhuma campanha Meta neste evento</h3><p>Crie uma campanha com canal Instagram ou Facebook e vincule a este evento.</p></div>
            ) : (
              <div className="context-table-wrap">
                <table className="context-table">
                  <thead><tr><th>Campanha</th><th>Status</th><th>Investimento</th><th>Receita</th><th>Conversões</th><th>ROAS</th></tr></thead>
                  <tbody>
                    {meta.map(c => (
                      <tr key={c.id}>
                        <td><strong>{c.name}</strong><small>{labelOf(c.channel)}</small></td>
                        <td><span className={`mini-status ${c.status === 'ativa' ? 'ativo' : 'pendente'}`}>{c.status}</span></td>
                        <td>{money(c.spentCents)}</td><td>{money(c.revenueCents)}</td><td>{num(c.conversions)}</td><td><strong>{roas(c.revenueCents, c.spentCents)}</strong></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}

/* ---------------- Remarketing ---------------- */
function Action({ icon: Icon, title, text, onClick }: { icon: ComponentType<{ size?: number }>; title: string; text: string; onClick: () => void }) {
  return <button className="context-module-card" onClick={onClick}><span className="context-module-card-icon"><Icon size={22} /></span><span><strong>{title}</strong><small>{text}</small></span></button>
}

export function EventRemarketing({ event, onNavigate, notify, Header }: Props) {
  const d = useOverview(event.id, notify)
  const r = d?.recovery
  const total = r ? r.open + r.inRecovery + r.recovered : 0
  return (
    <div className="event-context-page">
      <Header eyebrow="RECUPERAÇÃO" title="Remarketing do Evento" description="Carrinhos, pagamentos pendentes e recuperação de vendas deste evento." event={event} />
      {!r ? <Loading /> : (
        <>
          <section className="growth-kpis event-context-kpis">
            <Kpi icon={ShoppingCart} label="Em aberto" value={num(r.open + r.inRecovery)} note={`${num(r.byKind.carrinho || 0)} carrinho(s) · ${num(r.byKind.pagamento || 0)} pagamento(s)`} />
            <Kpi icon={CircleDollarSign} label="Potencial" value={money(r.potentialCents)} note="Ainda não recuperado" />
            <Kpi icon={CheckCircle2} label="Recuperados" value={num(r.recovered)} note={`${pct(r.recovered, total)} das oportunidades`} />
            <Kpi icon={TrendingUp} label="Receita recuperada" value={money(r.recoveredCents)} note="Atribuída à campanha de origem" />
          </section>
          <section className="context-card-grid">
            <Action icon={Waves} title="Carrinhos abandonados" text="Enviar recuperação e marcar vendas." onClick={() => onNavigate('remarketing-carts')} />
            <Action icon={CircleDollarSign} title="Pagamentos pendentes" text="PIX e cartões não concluídos." onClick={() => onNavigate('remarketing-payments')} />
            <Action icon={GitBranch} title="Segmentações" text="Regras com compradores ou participantes do evento." onClick={() => onNavigate('remarketing-segments')} />
            <Action icon={Target} title="Públicos" text="Exportar para Meta Ads, Google Ads e WhatsApp." onClick={() => onNavigate('remarketing-audiences')} />
          </section>
        </>
      )}
    </div>
  )
}
