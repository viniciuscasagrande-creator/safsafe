import { useEffect, useState } from 'react'
import { Clock3, Link2, Mail, MessageCircle, RefreshCw, Send, ShoppingCart, Target, TrendingUp } from 'lucide-react'
import type { EventItem } from '../../data/events'
import {
  getAutomationFlows, getRecoveries, getRecoveryDashboard, markRecoveryRecovered, processRecoveryQueue, startRecovery, updateAutomationFlow,
  type AutomationFlow, type RecoveryDashboard, type RecoveryOpportunity,
} from '../../services/api'
import { EventFilter, Intro, Kpi, labelOf, money, num } from './shared'

type Mode = 'carts' | 'flows' | 'whatsapp' | 'email' | 'payments' | 'inactive' | 'postevent' | 'automation'
type Props = { producerId: number | null; producerName?: string; events: EventItem[]; mode: Mode; notify: (m: string) => void }

const kindByMode: Partial<Record<Mode, string>> = { carts: 'carrinho', payments: 'pagamento', inactive: 'inativo', postevent: 'pos_evento' }
const channelByMode: Partial<Record<Mode, string>> = { whatsapp: 'whatsapp', email: 'email' }
const remarketingTriggers = new Set(['cart_abandoned', 'payment_pending', 'post_event', 'inactive', 'last_lot'])

const titles: Record<Mode, string> = {
  carts: 'Carrinhos Abandonados', flows: 'Fluxos de Recuperação', whatsapp: 'WhatsApp Remarketing', email: 'E-mail Remarketing',
  payments: 'Recuperação de Pagamento', inactive: 'Clientes Inativos', postevent: 'Pós-Evento', automation: 'Remarketing Automático',
}
const texts: Record<Mode, string> = {
  carts: 'Compras iniciadas e não finalizadas. Envie a recuperação e marque a venda quando o cliente concluir.',
  flows: 'Jornadas automáticas que disparam a recuperação e as oportunidades que estão nelas.',
  whatsapp: 'Oportunidades cujo canal preferido é o WhatsApp.',
  email: 'Oportunidades cujo canal preferido é o e-mail.',
  payments: 'PIX e cartões que ficaram pendentes.',
  inactive: 'Clientes que compraram antes e não voltaram.',
  postevent: 'Relacionamento com quem foi ao evento.',
  automation: 'Gatilhos contínuos e fila de envio. "Processar fila" dispara as mensagens agendadas.',
}
const kindLabel: Record<string, string> = { carrinho: 'Carrinho', pagamento: 'Pagamento', inativo: 'Cliente inativo', pos_evento: 'Pós-evento' }

export default function RecoveryCenterPage({ producerId, producerName, events, mode, notify }: Props) {
  const [eventId, setEventId] = useState<number | undefined>()
  const [rows, setRows] = useState<RecoveryOpportunity[]>([])
  const [dashboard, setDashboard] = useState<RecoveryDashboard | null>(null)
  const [flows, setFlows] = useState<AutomationFlow[]>([])
  const [busy, setBusy] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const pid = producerId || undefined
  const showFlows = mode === 'flows' || mode === 'automation'

  const load = () => {
    setLoading(true)
    return Promise.all([getRecoveries(pid, eventId, kindByMode[mode]), getRecoveryDashboard(pid, eventId), showFlows ? getAutomationFlows(pid, eventId) : Promise.resolve([])])
      .then(([r, d, f]) => {
        const channel = channelByMode[mode]
        setRows(channel ? r.filter(x => x.preferredChannel === channel) : r)
        setDashboard(d)
        setFlows(f.filter(x => remarketingTriggers.has(x.trigger)))
      })
      .catch(e => notify(e.message))
      .finally(() => setLoading(false))
  }
  useEffect(() => { load() }, [producerId, eventId, mode])

  const run = async <T,>(id: number | null, action: () => Promise<T>, message: string | ((result: T) => string)) => {
    try { setBusy(id); const result = await action(); notify(typeof message === 'function' ? message(result) : message); await load() }
    catch (e: any) { notify(e.message) }
    finally { setBusy(null) }
  }

  const openRows = rows.filter(r => r.status === 'aberto').length
  const potential = rows.filter(r => r.status !== 'recuperado').reduce((n, r) => n + r.amountCents, 0)
  const recovered = rows.filter(r => r.status === 'recuperado')

  return (
    <section className="growth-page">
      <EventFilter producerName={producerName || 'Produtora'} events={events} eventId={eventId} onChange={setEventId} />
      <Intro tone="remarketing" eyebrow="REMARKETING" title={titles[mode]} text={texts[mode]}>
        <button data-perm="edit" className="btn primary" disabled={busy === -1} onClick={() => run(-1, () => processRecoveryQueue(pid), r => `${r.sent} mensagem(ns) enviada(s) da fila.`)}><Send size={17} /> Processar fila</button>
      </Intro>

      <div className="growth-kpis">
        <Kpi label="Abertas" value={num(openRows)} sub="Aguardando contato" icon={ShoppingCart} />
        <Kpi label="Em recuperação" value={num(rows.filter(r => r.status === 'em_recuperacao').length)} sub="Contato iniciado" icon={Clock3} />
        <Kpi label="Potencial" value={money(potential)} sub="Ainda não recuperado" icon={Target} />
        <Kpi label="Recuperado" value={money(recovered.reduce((n, r) => n + r.revenueCents, 0))} sub={`${recovered.length} venda(s)`} icon={TrendingUp} />
      </div>

      {showFlows && (
        <article className="growth-panel">
          <div className="panel-head"><div><h3>Fluxos de recuperação</h3><p>{flows.length} fluxo(s). Crie novos em Marketing → Automações.</p></div></div>
          <div className="flow-list">
            {flows.map(f => (
              <div className="flow-row phase13-flow" key={f.id}>
                <span><b>{f.name}</b><small>{labelOf(f.channel)} · atraso {f.delayMinutes} min · {f.event?.title || 'Todos os eventos'} · {num(f.sentCount)} envio(s) · {money(f.revenueCents)}</small></span>
                <div className="phase13-row-actions">
                  <i>{f.status}</i>
                  <button data-perm="edit" className="icon-action" disabled={busy === f.id} onClick={() => run(f.id, () => updateAutomationFlow(f.id, { status: f.status === 'ativo' ? 'pausado' : 'ativo' }), 'Status do fluxo atualizado.')}>
                    {f.status === 'ativo' ? 'Pausar' : 'Ativar'}
                  </button>
                </div>
              </div>
            ))}
            {!loading && !flows.length && <p className="muted">Nenhum fluxo de recuperação cadastrado.</p>}
          </div>
        </article>
      )}

      {dashboard?.campaigns?.length ? (
        <article className="growth-panel">
          <div className="panel-head"><div><h3>Receita recuperada por campanha UTM</h3><p>A recuperação mantém a origem do link que iniciou a jornada.</p></div></div>
          <div className="recovery-campaign-grid">
            {dashboard.campaigns.slice(0, 6).map(c => (
              <div className="recovery-campaign" key={c.campaign}>
                <span><Link2 size={16} /> {c.campaign}</span>
                <strong>{money(c.revenueCents)}</strong>
                <small>{c.recovered}/{c.opportunities} recuperadas · {labelOf(c.source)}</small>
              </div>
            ))}
          </div>
        </article>
      ) : null}

      <article className="growth-panel">
        <div className="panel-head"><div><h3>Oportunidades</h3><p>{loading ? 'Carregando...' : `${rows.length} registro(s)`}</p></div></div>
        <div className="table-scroll">
          <table className="growth-table">
            <thead><tr><th>Cliente</th><th>Evento / UTM</th><th>Tipo</th><th>Canal</th><th>Valor</th><th>Jornada</th><th>Status</th><th>Ação</th></tr></thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.id}>
                  <td><strong>{r.customerName}</strong><small className="phase13-cell-sub">{r.email || r.phone || r.code}</small></td>
                  <td><strong>{r.event?.title || '—'}</strong><small className="phase13-cell-sub">{r.trackingLink ? `${r.trackingLink.source || 'utm'} / ${r.trackingLink.campaign || r.trackingLink.name}` : 'Sem UTM vinculada'}</small></td>
                  <td>{kindLabel[r.kind] || r.kind}</td>
                  <td><span className="phase13-channel">{r.preferredChannel === 'email' ? <Mail size={15} /> : <MessageCircle size={15} />} {labelOf(r.preferredChannel)}</span></td>
                  <td>{money(r.amountCents)}</td>
                  <td><small>{r.attemptCount || 0} tentativa(s)</small>{r.attempts?.[0] ? <small className="phase13-cell-sub">Última: {r.attempts[0].status}</small> : null}</td>
                  <td><span className={`status-badge ${r.status === 'recuperado' ? 'green' : r.status === 'em_recuperacao' ? 'blue' : 'orange'}`}>{r.status.replace('_', ' ')}</span></td>
                  <td>
                    <div className="row-actions">
                      {r.status === 'aberto' && <button data-perm="edit" disabled={busy === r.id} className="icon-action" onClick={() => run(r.id, () => startRecovery(r.id), 'Recuperação adicionada à fila de comunicação.')}><Send size={14} /> Recuperar</button>}
                      {r.status === 'em_recuperacao' && <button data-perm="edit" disabled={busy === r.id} className="icon-action" onClick={() => run(r.id, () => markRecoveryRecovered(r.id), 'Venda recuperada e receita atribuída à campanha original.')}><RefreshCw size={14} /> Marcar venda</button>}
                      {r.status === 'recuperado' && <strong className="recovered-value">{money(r.revenueCents)}</strong>}
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && !rows.length && <tr><td colSpan={8}>Nenhuma oportunidade neste filtro.</td></tr>}
            </tbody>
          </table>
        </div>
      </article>
    </section>
  )
}
