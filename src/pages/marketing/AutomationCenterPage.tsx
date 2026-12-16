import { useEffect, useMemo, useRef, useState } from 'react'
import { Archive, Bot, Copy, CopyPlus, Mail, MessageCircle, Pencil, Play, Plus, RotateCcw, Search, Send, Workflow, Zap } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import type { EventItem } from '../../data/events'
import {
  createAutomationFlow, createMessageTemplate, getAutomationExecutions, getAutomationFlows, getMessageTemplates,
  testAutomationFlow, updateAutomationFlow, updateMessageTemplate,
  type AutomationExecution, type AutomationFlow, type MessageTemplate,
} from '../../services/api'
import { Empty, EventFilter, Intro, Kpi, labelOf, money, num, pct } from './shared'

type Mode = 'automations' | 'whatsapp' | 'email'
type Props = { producerId: number | null; producerName: string; events: EventItem[]; mode: Mode; notify: (m: string) => void }

const triggers: [string, string][] = [
  ['purchase_confirmed', 'Compra confirmada'], ['cart_abandoned', 'Carrinho abandonado'], ['last_lot', 'Último lote'],
  ['birthday', 'Aniversário'], ['post_event', 'Pós-evento'], ['payment_pending', 'Pagamento pendente'],
]
const triggerLabel = (v: string) => Object.fromEntries(triggers)[v] || v
const delayLabel = (m: number) => (m === 0 ? 'Imediato' : m < 60 ? `${m} min` : m < 1440 ? `${+(m / 60).toFixed(1)} h` : `${+(m / 1440).toFixed(1)} dia(s)`)
const statusTone: Record<string, string> = { ativo: 'green', pausado: 'orange', rascunho: 'gray', inativo: 'gray', enviado: 'green', falhou: 'red', pendente: 'blue', agendado: 'blue', teste: 'gray' }

const variables = ['nome', 'evento', 'data', 'local', 'link', 'cupom']
const sample: Record<string, string> = { nome: 'Marina', evento: 'Iron Maiden Symphonic', data: '13/03/2027', local: 'Teatro Positivo', link: 'disk.ing/x7k2', cupom: 'VOLTA10' }
const render = (text: string) => text.replace(/\{\{\s*(\w+)\s*\}\}/g, (all, key) => sample[key] ?? all)

const blankFlow = { name: '', trigger: 'cart_abandoned', channel: 'multicanal', delayMinutes: '30', eventId: '' }
const blankTpl = { name: '', subject: '', body: '', eventId: '' }

export default function AutomationCenterPage({ producerId, producerName, events, mode, notify }: Props) {
  const pid = producerId || undefined
  const [eventId, setEventId] = useState<number | undefined>()
  const [flows, setFlows] = useState<AutomationFlow[]>([])
  const [templates, setTemplates] = useState<MessageTemplate[]>([])
  const [execs, setExecs] = useState<AutomationExecution[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)

  const [flowModal, setFlowModal] = useState<AutomationFlow | 'new' | null>(null)
  const [flow, setFlow] = useState(blankFlow)
  const [tplModal, setTplModal] = useState<MessageTemplate | 'new' | null>(null)
  const [tpl, setTpl] = useState(blankTpl)
  const bodyRef = useRef<HTMLTextAreaElement>(null)

  const channel = mode === 'automations' ? undefined : mode
  const isEmail = mode === 'email'

  const load = () => {
    setLoading(true)
    Promise.all([getAutomationFlows(pid, eventId), getMessageTemplates(pid, eventId, channel), getAutomationExecutions(pid)])
      .then(([f, t, e]) => { setFlows(f); setTemplates(t); setExecs(e) })
      .catch(e => notify(e.message))
      .finally(() => setLoading(false))
  }
  useEffect(load, [producerId, mode, eventId])
  useEffect(() => { setSearch(''); setStatus('') }, [mode])

  const run = async (action: () => Promise<unknown>, message: string) => {
    try { await action(); notify(message); load() } catch (err: any) { notify(err.message) }
  }

  // ---------- Automações ----------
  const openFlow = (f: AutomationFlow | 'new') => {
    setFlow(f === 'new' ? blankFlow : { name: f.name, trigger: f.trigger, channel: f.channel, delayMinutes: String(f.delayMinutes), eventId: f.eventId ? String(f.eventId) : '' })
    setFlowModal(f)
  }
  const saveFlow = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const delayMinutes = Number(flow.delayMinutes || 0)
      if (flowModal === 'new') {
        await createAutomationFlow({ name: flow.name, trigger: flow.trigger, channel: flow.channel, audience: 'compradores', delayMinutes, producerId: pid, eventId: flow.eventId ? Number(flow.eventId) : undefined })
        notify('Automação criada como rascunho. Ative quando estiver pronta.')
      } else if (flowModal) {
        await updateAutomationFlow(flowModal.id, { name: flow.name, trigger: flow.trigger, delayMinutes })
        notify('Automação atualizada.')
      }
      setFlowModal(null)
      load()
    } catch (err: any) { notify(err.message) } finally { setBusy(false) }
  }

  // ---------- Templates ----------
  const openTpl = (t: MessageTemplate | 'new', copy = false) => {
    setTpl(t === 'new' ? blankTpl : { name: copy ? `${t.name} (cópia)` : t.name, subject: t.subject || '', body: t.body, eventId: t.eventId ? String(t.eventId) : '' })
    setTplModal(copy ? 'new' : t)
  }
  const saveTpl = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      const payload = { name: tpl.name, subject: isEmail ? tpl.subject : null, body: tpl.body, eventId: tpl.eventId ? Number(tpl.eventId) : null }
      if (tplModal === 'new') {
        await createMessageTemplate({ ...payload, eventId: payload.eventId ?? undefined, channel: isEmail ? 'email' : 'whatsapp', category: 'marketing', producerId: pid })
        notify('Template salvo.')
      } else if (tplModal) {
        await updateMessageTemplate(tplModal.id, payload)
        notify('Template atualizado.')
      }
      setTplModal(null)
      load()
    } catch (err: any) { notify(err.message) } finally { setBusy(false) }
  }
  const insertVar = (v: string) => {
    const el = bodyRef.current
    const token = `{{${v}}}`
    if (!el) return setTpl(t => ({ ...t, body: t.body + token }))
    const start = el.selectionStart ?? tpl.body.length
    const end = el.selectionEnd ?? start
    const body = tpl.body.slice(0, start) + token + tpl.body.slice(end)
    setTpl(t => ({ ...t, body }))
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length) })
  }
  const copyText = async (t: MessageTemplate) => {
    try { await navigator.clipboard.writeText(t.body); notify('Texto copiado.') } catch { notify('Não foi possível copiar.') }
  }

  const q = search.trim().toLowerCase()
  const shownFlows = useMemo(() => flows.filter(f =>
    (!status || f.status === status) &&
    (!q || f.name.toLowerCase().includes(q) || triggerLabel(f.trigger).toLowerCase().includes(q))), [flows, status, q])
  const shownTpls = useMemo(() => templates.filter(t =>
    (!status || t.status === status) &&
    (!q || t.name.toLowerCase().includes(q) || t.body.toLowerCase().includes(q) || (t.subject || '').toLowerCase().includes(q))), [templates, status, q])

  if (mode === 'automations') {
    const sent = flows.reduce((a, f) => a + f.sentCount, 0)
    const converted = flows.reduce((a, f) => a + f.convertedCount, 0)
    const revenue = flows.reduce((a, f) => a + f.revenueCents, 0)
    const flowIds = new Set(flows.map(f => f.id))
    const recent = execs.filter(x => flowIds.has(x.flow.id)).slice(0, 10)
    return (
      <section className="growth-page">
        <EventFilter producerName={producerName} events={events} eventId={eventId} onChange={setEventId} />
        <Intro eyebrow="AUTOMAÇÕES" title="Jornadas automáticas" text="Gatilhos por evento que disparam WhatsApp, e-mail ou os dois, com atraso configurável." />

        <div className="growth-kpis">
          <Kpi label="Fluxos ativos" value={num(flows.filter(f => f.status === 'ativo').length)} sub={`${flows.length} cadastrado(s)`} icon={Workflow} />
          <Kpi label="Mensagens enviadas" value={num(sent)} sub="Soma de todos os fluxos" icon={Send} />
          <Kpi label="Conversões" value={num(converted)} sub={`Taxa: ${pct(converted, sent)}`} icon={Zap} />
          <Kpi label="Receita atribuída" value={money(revenue)} sub="Vendas vindas das automações" icon={Bot} />
        </div>

        <article className="growth-panel">
          <div className="list-toolbar">
            <div className="panel-head"><div><h3>Fluxos</h3><p>{loading ? 'Carregando...' : `${shownFlows.length} de ${flows.length} automação(ões)`}</p></div></div>
            <div className="page-actions">
              <label className="search-inline"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar fluxo ou gatilho" /></label>
              <select className="toolbar-select" value={status} onChange={e => setStatus(e.target.value)} aria-label="Filtrar por status">
                <option value="">Todos os status</option><option value="ativo">Ativos</option><option value="pausado">Pausados</option><option value="rascunho">Rascunhos</option>
              </select>
              <button data-perm="create" className="btn primary" onClick={() => openFlow('new')}><Plus size={16} /> Nova automação</button>
            </div>
          </div>
          {!loading && !flows.length ? (
            <Empty icon={Workflow} title="Nenhuma automação ainda" text="Comece por carrinho abandonado: é a jornada que mais recupera vendas.">
              <button data-perm="create" className="btn primary" onClick={() => openFlow('new')}><Plus size={16} /> Nova automação</button>
            </Empty>
          ) : (
            <div className="table-scroll">
              <table className="growth-table">
                <thead><tr><th>Fluxo</th><th>Canal</th><th>Atraso</th><th>Enviadas</th><th>Conversões</th><th>Receita</th><th>Status</th><th>Ações</th></tr></thead>
                <tbody>
                  {shownFlows.map(f => (
                    <tr key={f.id}>
                      <td><strong>{f.name}</strong><small className="phase13-cell-sub">{triggerLabel(f.trigger)} · {f.event?.title || 'Todos os eventos'}</small></td>
                      <td><span className={`channel-chip ${f.channel}`}>{f.channel === 'email' ? <Mail size={13} /> : <MessageCircle size={13} />}{f.channel === 'multicanal' ? 'WhatsApp + E-mail' : labelOf(f.channel)}</span></td>
                      <td>{delayLabel(f.delayMinutes)}</td>
                      <td>{num(f.sentCount)}</td>
                      <td>{num(f.convertedCount)}<small className="phase13-cell-sub">{pct(f.convertedCount, f.sentCount)}</small></td>
                      <td>{money(f.revenueCents)}</td>
                      <td><span className={`status-badge ${statusTone[f.status] || ''}`}>{f.status}</span></td>
                      <td>
                        <div className="row-actions">
                          <button data-perm="edit" className="icon-action" onClick={() => run(() => updateAutomationFlow(f.id, { status: f.status === 'ativo' ? 'pausado' : 'ativo' }), f.status === 'ativo' ? 'Automação pausada.' : 'Automação ativada.')}>{f.status === 'ativo' ? 'Pausar' : 'Ativar'}</button>
                          <button data-perm="edit" className="icon-action" title="Disparo de teste" onClick={() => run(() => testAutomationFlow(f.id), 'Teste executado e registrado nas execuções.')}><Play size={14} /></button>
                          <button data-perm="edit" className="icon-action" title="Editar" onClick={() => openFlow(f)}><Pencil size={14} /></button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!shownFlows.length && !loading && <p className="modal-hint" style={{ padding: 16 }}>Nenhum fluxo com esses filtros.</p>}
            </div>
          )}
        </article>

        <article className="growth-panel">
          <div className="panel-head"><div><h3>Últimas execuções</h3><p>Disparos reais e de teste, do mais recente para o mais antigo</p></div></div>
          {!recent.length ? <p className="modal-hint">Nenhuma execução registrada ainda. Use <Play size={12} /> em um fluxo para testar.</p> : (
            <div className="table-scroll">
              <table className="growth-table">
                <thead><tr><th>Fluxo</th><th>Canal</th><th>Destino</th><th>Mensagem</th><th>Quando</th><th>Status</th></tr></thead>
                <tbody>
                  {recent.map(x => (
                    <tr key={x.id}>
                      <td><strong>{x.flow.name}</strong><small className="phase13-cell-sub">{triggerLabel(x.flow.trigger)}</small></td>
                      <td>{labelOf(x.channel)}</td>
                      <td>{x.destination || '—'}</td>
                      <td className="cell-clip" title={x.messagePreview || ''}>{x.messagePreview || '—'}</td>
                      <td>{new Date(x.executedAt || x.scheduledAt).toLocaleString('pt-BR')}</td>
                      <td><span className={`status-badge ${statusTone[x.status] || ''}`}>{x.status}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

        <Modal open={flowModal !== null} onClose={() => setFlowModal(null)} icon={Workflow} size="lg"
          title={flowModal === 'new' ? 'Nova automação' : 'Editar automação'}
          description={flowModal === 'new' ? 'Nasce como rascunho: nada é enviado até você ativar.' : 'Canal e evento ficam fixos depois de criada.'}
          footer={<><button className="btn secondary" onClick={() => setFlowModal(null)}>Cancelar</button><button data-perm={flowModal === 'new' ? 'create' : 'edit'} className="btn primary" form="flow-form" disabled={busy}><Plus size={16} /> {busy ? 'Salvando...' : flowModal === 'new' ? 'Criar automação' : 'Salvar'}</button></>}>
          <form id="flow-form" className="modal-form-grid two" onSubmit={saveFlow}>
            <label className="wide">Nome<input required minLength={2} value={flow.name} onChange={e => setFlow({ ...flow, name: e.target.value })} placeholder="Ex.: Carrinho abandonado — 30 min" /></label>
            <label>Gatilho<select value={flow.trigger} onChange={e => setFlow({ ...flow, trigger: e.target.value })}>{triggers.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            <label>Enviar após (minutos)<input type="number" min={0} max={525600} value={flow.delayMinutes} onChange={e => setFlow({ ...flow, delayMinutes: e.target.value })} /></label>
            <label>Canal<select disabled={flowModal !== 'new'} value={flow.channel} onChange={e => setFlow({ ...flow, channel: e.target.value })}><option value="multicanal">WhatsApp + E-mail</option><option value="whatsapp">WhatsApp</option><option value="email">E-mail</option></select></label>
            <label>Evento<select disabled={flowModal !== 'new'} value={flow.eventId} onChange={e => setFlow({ ...flow, eventId: e.target.value })}><option value="">Todos os eventos</option>{events.map(ev => <option key={ev.id} value={ev.id}>{ev.title}</option>)}</select></label>
            <p className="modal-hint wide">Disparo: <b>{triggerLabel(flow.trigger)}</b> → espera <b>{delayLabel(Number(flow.delayMinutes || 0))}</b> → envia por <b>{flow.channel === 'multicanal' ? 'WhatsApp e e-mail' : labelOf(flow.channel)}</b>.</p>
          </form>
        </Modal>
      </section>
    )
  }

  // ---------- WhatsApp / E-mail ----------
  const ChannelIcon = isEmail ? Mail : MessageCircle
  const linked = templates.filter(t => t.eventId).length
  const usedBy = flows.filter(f => f.status === 'ativo' && (f.channel === mode || f.channel === 'multicanal')).length
  return (
    <section className="growth-page">
      <EventFilter producerName={producerName} events={events} eventId={eventId} onChange={setEventId} />
      <Intro eyebrow={isEmail ? 'E-MAIL MARKETING' : 'WHATSAPP'} title={isEmail ? 'Templates de E-mail' : 'Templates de WhatsApp'}
        text="Mensagens reutilizáveis da produtora ou de um evento, com variáveis preenchidas no envio." />

      <div className="growth-kpis">
        <Kpi label="Templates ativos" value={num(templates.filter(t => t.status === 'ativo').length)} sub={`${templates.length} cadastrado(s)`} icon={ChannelIcon} />
        <Kpi label="Vinculados a evento" value={num(linked)} sub={`${num(templates.length - linked)} para toda a produtora`} icon={CopyPlus} />
        <Kpi label="Automações usando o canal" value={num(usedBy)} sub="Fluxos ativos" icon={Workflow} />
        <Kpi label="Arquivados" value={num(templates.filter(t => t.status !== 'ativo').length)} sub="Fora de uso" icon={Archive} />
      </div>

      <article className="growth-panel">
        <div className="list-toolbar">
          <div className="panel-head"><div><h3>Templates</h3><p>{loading ? 'Carregando...' : `${shownTpls.length} de ${templates.length} template(s)`}</p></div></div>
          <div className="page-actions">
            <label className="search-inline"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar nome ou texto" /></label>
            <select className="toolbar-select" value={status} onChange={e => setStatus(e.target.value)} aria-label="Filtrar por status">
              <option value="">Todos</option><option value="ativo">Ativos</option><option value="inativo">Arquivados</option>
            </select>
            <button data-perm="create" className="btn primary" onClick={() => openTpl('new')}><Plus size={16} /> Novo template</button>
          </div>
        </div>
        {!loading && !templates.length ? (
          <Empty icon={ChannelIcon} title="Nenhum template ainda" text={isEmail ? 'Crie o e-mail de confirmação ou de recuperação de carrinho.' : 'Crie a mensagem de confirmação ou de carrinho abandonado.'}>
            <button data-perm="create" className="btn primary" onClick={() => openTpl('new')}><Plus size={16} /> Novo template</button>
          </Empty>
        ) : (
          <div className="template-grid">
            {shownTpls.map(t => (
              <article key={t.id} className={`template-card ${t.status !== 'ativo' ? 'muted' : ''}`}>
                <header>
                  <span className={`template-icon ${mode}`}><ChannelIcon size={18} /></span>
                  <div><strong>{t.name}</strong><small>{t.event?.title || 'Todos os eventos'}</small></div>
                  <span className={`status-badge ${statusTone[t.status] || ''}`}>{t.status === 'inativo' ? 'arquivado' : t.status}</span>
                </header>
                {isEmail && t.subject && <p className="template-subject">{t.subject}</p>}
                <p className="template-body">{t.body}</p>
                <footer>
                  <button data-perm="edit" className="icon-action" onClick={() => openTpl(t)}><Pencil size={14} /> Editar</button>
                  <button data-perm="create" className="icon-action" onClick={() => openTpl(t, true)}><CopyPlus size={14} /> Duplicar</button>
                  <span className="spacer" />
                  <button className="icon-action only" title="Copiar texto" aria-label="Copiar texto" onClick={() => copyText(t)}><Copy size={14} /></button>
                  <button data-perm="edit" className="icon-action only" title={t.status === 'ativo' ? 'Arquivar' : 'Reativar'} aria-label={t.status === 'ativo' ? 'Arquivar' : 'Reativar'}
                    onClick={() => run(() => updateMessageTemplate(t.id, { status: t.status === 'ativo' ? 'inativo' : 'ativo' }), t.status === 'ativo' ? 'Template arquivado.' : 'Template reativado.')}>
                    {t.status === 'ativo' ? <Archive size={14} /> : <RotateCcw size={14} />}
                  </button>
                </footer>
              </article>
            ))}
            {!shownTpls.length && !loading && <p className="modal-hint">Nenhum template com esses filtros.</p>}
          </div>
        )}
      </article>

      <Modal open={tplModal !== null} onClose={() => setTplModal(null)} icon={ChannelIcon} size="xl"
        title={tplModal === 'new' ? 'Novo template' : 'Editar template'}
        description="A prévia ao lado mostra a mensagem com dados de exemplo."
        footer={<><button className="btn secondary" onClick={() => setTplModal(null)}>Cancelar</button><button data-perm={tplModal === 'new' ? 'create' : 'edit'} className="btn primary" form="tpl-form" disabled={busy}><Plus size={16} /> {busy ? 'Salvando...' : 'Salvar template'}</button></>}>
        <div className="segment-builder">
          <form id="tpl-form" className="modal-form-grid" onSubmit={saveTpl}>
            <label>Nome<input required minLength={2} value={tpl.name} onChange={e => setTpl({ ...tpl, name: e.target.value })} placeholder={isEmail ? 'Ex.: Confirmação de compra' : 'Ex.: Carrinho abandonado'} /></label>
            {isEmail && <label>Assunto<input required value={tpl.subject} onChange={e => setTpl({ ...tpl, subject: e.target.value })} placeholder="Seu ingresso para {{evento}} está confirmado" /></label>}
            <label>Evento<select value={tpl.eventId} onChange={e => setTpl({ ...tpl, eventId: e.target.value })}><option value="">Todos os eventos</option>{events.map(ev => <option key={ev.id} value={ev.id}>{ev.title}</option>)}</select></label>
            <label>Mensagem
              <textarea ref={bodyRef} required minLength={3} rows={8} value={tpl.body} onChange={e => setTpl({ ...tpl, body: e.target.value })}
                placeholder={isEmail ? 'Olá {{nome}}, seu ingresso para {{evento}} está confirmado.' : 'Olá {{nome}}! Seu ingresso para {{evento}} está confirmado 🎟️'} />
            </label>
            <div className="var-chips"><span>Inserir variável:</span>{variables.map(v => <button type="button" key={v} onClick={() => insertVar(v)}>{`{{${v}}}`}</button>)}</div>
            {!isEmail && <p className="modal-hint">{tpl.body.length} caractere(s). Mensagens curtas convertem melhor no WhatsApp.</p>}
          </form>
          <aside className="segment-preview template-preview">
            <div className="panel-head"><div><h3>Prévia</h3><p>Com dados de exemplo</p></div></div>
            {isEmail ? (
              <div className="mail-preview">
                <div className="mail-head"><small>De: {producerName}</small><strong>{render(tpl.subject) || 'Assunto do e-mail'}</strong></div>
                <div className="mail-body">{render(tpl.body) || 'O texto do e-mail aparece aqui.'}</div>
              </div>
            ) : (
              <div className="wa-preview">
                <div className="wa-bubble">{render(tpl.body) || 'A mensagem aparece aqui.'}<time>{new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</time></div>
              </div>
            )}
          </aside>
        </div>
      </Modal>
    </section>
  )
}
