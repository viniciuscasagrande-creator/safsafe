import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Ban, Banknote, CircleDollarSign, Clock3, CreditCard, LockKeyhole, MonitorSmartphone, Plus, Power, ReceiptText, RotateCcw, Search, ShoppingCart, Smartphone } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import type { EventItem } from '../../data/events'
import {
  cancelPosSale, closePosCash, createPosSale, createPosTerminal, getPosClosings, getPosSales, getPosTerminals, setPosTerminalStatus, syncPosTerminals,
  type PosClosing, type PosSale, type PosTerminal,
} from '../../services/api'
import { Empty, Intro, Kpi, money, num } from '../marketing/shared'
import { parseBrlToCents } from '../../utils/format'

type Tab = 'overview' | 'terminals' | 'sales' | 'closing'
type Props = { events: EventItem[]; initialTab?: Tab; notify: (message: string) => void; producerId: number | null; producerName: string }

const METHOD: Record<PosSale['paymentMethod'], { label: string; icon: typeof CreditCard }> = {
  credito: { label: 'Crédito', icon: CreditCard }, debito: { label: 'Débito', icon: CreditCard }, pix: { label: 'Pix', icon: Smartphone }, dinheiro: { label: 'Dinheiro', icon: Banknote },
}
const toCents = (v: string) => parseBrlToCents(v)
const ago = (iso: string | null) => {
  if (!iso) return 'nunca'
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  return min < 1 ? 'agora' : min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.round(min / 60)} h` : new Date(iso).toLocaleDateString('pt-BR')
}
const time = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function safeParseMethods(raw: string): Record<string, number> {
  try {
    const parsed = JSON.parse(raw || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function SalesTable({ rows, busy, onCancel }: { rows: PosSale[]; busy: boolean; onCancel: (s: PosSale) => void }) {
  return (
    <div className="table-scroll">
      <table className="growth-table">
        <thead><tr><th>Venda</th><th>Quando</th><th>Terminal</th><th>Evento</th><th>Pagamento</th><th>Status</th><th>Valor</th><th /></tr></thead>
        <tbody>{rows.map(s => (
          <tr key={s.id}>
            <td><strong>{s.code}</strong>{s.closingId && <small className="phase13-cell-sub">caixa fechado</small>}</td>
            <td>{time(s.createdAt)}</td>
            <td>{s.terminal?.name ?? '—'}</td>
            <td>{s.event?.title ?? '—'}</td>
            <td>{METHOD[s.paymentMethod]?.label ?? s.paymentMethod}</td>
            <td><span className={`status-badge ${s.status === 'aprovada' ? 'green' : 'gray'}`}>{s.status}</span></td>
            <td><strong>{money(s.amountCents)}</strong></td>
            <td><div className="row-actions">{s.status === 'aprovada' && !s.closingId && <button data-perm="edit" className="icon-action danger" title="Cancelar venda" disabled={busy} onClick={() => onCancel(s)}><Ban size={14} /></button>}</div></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  )
}

export default function POSPage({ events, initialTab = 'overview', notify, producerId, producerName }: Props) {
  const pid = producerId ?? undefined
  const [tab, setTab] = useState<Tab>(initialTab)
  const [terminals, setTerminals] = useState<PosTerminal[]>([])
  const [sales, setSales] = useState<PosSale[]>([])
  const [closings, setClosings] = useState<PosClosing[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [query, setQuery] = useState('')
  const [eventFilter, setEventFilter] = useState('')
  const [modal, setModal] = useState<null | 'sale' | 'terminal' | 'closing'>(null)
  const [sale, setSale] = useState({ eventId: '', terminalId: '', amount: '', paymentMethod: 'pix' as PosSale['paymentMethod'] })
  const [term, setTerm] = useState({ name: '', operatorName: '', eventId: '' })
  const [closeEvent, setCloseEvent] = useState('')

  useEffect(() => setTab(initialTab), [initialTab])
  const load = () => Promise.all([getPosTerminals(pid), getPosSales(pid), getPosClosings(pid)])
    .then(([t, s, c]) => { setTerminals(t); setSales(s); setClosings(c) })
    .catch(e => notify(e.message)).finally(() => setLoading(false))
  useEffect(() => {
    let active = true
    setLoading(true)
    Promise.all([getPosTerminals(pid), getPosSales(pid), getPosClosings(pid)])
      .then(([t, s, c]) => { if (active) { setTerminals(t); setSales(s); setClosings(c) } })
      .catch(e => { if (active) notify(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [producerId])

  const run = async (fn: () => Promise<any>, ok: string | ((r: any) => string)) => {
    setBusy(true)
    try { const r = await fn(); notify(typeof ok === 'function' ? ok(r) : ok); await load(); return true } catch (e: any) { notify(e.message); return false } finally { setBusy(false) }
  }

  const open = sales.filter(s => s.closingId === null)
  const approvedOpen = open.filter(s => s.status === 'aprovada')
  const openTotal = approvedOpen.reduce((a, s) => a + s.amountCents, 0)
  const online = terminals.filter(t => t.status === 'online')
  const byMethod = useMemo(() => approvedOpen.reduce<Record<string, number>>((acc, s) => { acc[s.paymentMethod] = (acc[s.paymentMethod] || 0) + s.amountCents; return acc }, {}), [sales])
  const lastSync = terminals.map(t => t.lastSyncAt).filter(Boolean).sort().pop() ?? null

  const q = query.trim().toLowerCase()
  const shownSales = sales.filter(s => (!eventFilter || String(s.eventId) === eventFilter) && (!q || `${s.code} ${s.terminal?.name} ${s.event?.title}`.toLowerCase().includes(q)))
  const saleTerminals = online.filter(t => !sale.eventId || !t.eventId || String(t.eventId) === sale.eventId)
  const closePreview = open.filter(s => !closeEvent || String(s.eventId) === closeEvent)

  const openSale = () => {
    const first = online[0]
    setSale({ eventId: first?.eventId ? String(first.eventId) : String(events[0]?.id ?? ''), terminalId: first ? String(first.id) : '', amount: '', paymentMethod: 'pix' })
    setModal('sale')
  }
  const submitSale = async (e: FormEvent) => {
    e.preventDefault()
    const cents = toCents(sale.amount)
    if (!cents || cents <= 0) return notify('Informe um valor válido.')
    if (await run(() => createPosSale({ amountCents: cents, paymentMethod: sale.paymentMethod, eventId: Number(sale.eventId), terminalId: Number(sale.terminalId) }), `Venda de ${money(cents)} registrada.`)) setModal(null)
  }
  const submitTerminal = async (e: FormEvent) => {
    e.preventDefault()
    if (await run(() => createPosTerminal({ name: term.name, operatorName: term.operatorName || undefined, eventId: term.eventId ? Number(term.eventId) : undefined, producerId: pid }), `Terminal ${term.name} cadastrado.`)) { setTerm({ name: '', operatorName: '', eventId: '' }); setModal(null) }
  }
  const submitClosing = async () => {
    if (await run(() => closePosCash({ eventId: closeEvent ? Number(closeEvent) : undefined, producerId: pid }), 'Caixa fechado e enviado ao Financeiro.')) setModal(null)
  }
  const cancel = (s: PosSale) => { if (confirm(`Cancelar a venda ${s.code} de ${money(s.amountCents)}? O valor sai do saldo.`)) run(() => cancelPosSale(s.id), `Venda ${s.code} cancelada.`) }
  const toggle = (t: PosTerminal) => run(() => setPosTerminalStatus(t.id, t.status === 'online' ? 'offline' : 'online'), `Terminal ${t.name} ${t.status === 'online' ? 'desligado' : 'online'}.`)

  const tabs: [Tab, string][] = [['overview', 'Visão geral'], ['terminals', 'Terminais'], ['sales', 'Vendas'], ['closing', 'Fechamento de caixa']]

  return (
    <section className="growth-page">
      <div className="growth-intro growth-actions">
        <div><p className="eyebrow">OPERAÇÃO PRESENCIAL · {producerName.toUpperCase()}</p><h2>Terminais POS</h2><p>Terminais, vendas presenciais e fechamento de caixa. Cada venda entra no saldo do Financeiro na hora.</p></div>
        <div className="page-actions">
          <button data-perm="edit" className="btn secondary" disabled={busy || !terminals.length} onClick={() => run(() => syncPosTerminals(pid), (r: { synced: number }) => `${r.synced} terminal(is) online sincronizado(s).`)}><RotateCcw size={16} /> Sincronizar</button>
          <button data-perm="create" className="btn primary" disabled={!online.length} title={online.length ? '' : 'Nenhum terminal online'} onClick={openSale}><ShoppingCart size={16} /> Nova venda</button>
        </div>
      </div>

      <div className="finance-tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>

      {tab === 'overview' && <>
        <div className="growth-kpis">
          <Kpi label="Vendas em aberto" value={money(openTotal)} sub={`${approvedOpen.length} venda(s) desde o último fechamento`} icon={CircleDollarSign} />
          <Kpi label="Terminais online" value={`${online.length}/${terminals.length}`} sub={terminals.length ? `${Math.round(online.length / terminals.length * 100)}% disponíveis` : 'Nenhum cadastrado'} icon={MonitorSmartphone} />
          <Kpi label="Ticket médio" value={money(approvedOpen.length ? openTotal / approvedOpen.length : 0)} sub="Vendas em aberto" icon={ReceiptText} />
          <Kpi label="Última sincronização" value={ago(lastSync)} sub={`${closings.length} fechamento(s) registrados`} icon={Clock3} />
        </div>
        <div className="pos-overview-grid">
          <article className="growth-panel">
            <div className="panel-head"><div><h3>Meios de pagamento</h3><p>Vendas aprovadas ainda não fechadas</p></div></div>
            {(Object.keys(METHOD) as PosSale['paymentMethod'][]).map(m => {
              const v = byMethod[m] || 0, pctv = openTotal ? Math.round(v / openTotal * 100) : 0, Icon = METHOD[m].icon
              return <div className="pos-method" key={m}><Icon size={16} /><span>{METHOD[m].label}</span><div className="pos-bar"><i style={{ width: `${pctv}%` }} /></div><strong>{money(v)}</strong><small>{pctv}%</small></div>
            })}
          </article>
          <article className="growth-panel">
            <div className="panel-head"><div><h3>Terminais</h3><p>Status e última comunicação</p></div><button className="btn secondary" onClick={() => setTab('terminals')}>Ver todos</button></div>
            {terminals.length ? terminals.slice(0, 5).map(t => (
              <div className="pos-term-line" key={t.id}><span className={`pos-dot ${t.status}`} /><div><strong>{t.name}</strong><small>{t.event?.title ?? 'Qualquer evento'} · {ago(t.lastSyncAt)}</small></div><span className={`status-badge ${t.status === 'online' ? 'green' : 'gray'}`}>{t.status}</span></div>
            )) : <p className="modal-hint">Nenhum terminal cadastrado.</p>}
          </article>
        </div>
        <article className="growth-panel">
          <div className="panel-head"><div><h3>Últimas vendas</h3><p>{loading ? 'Carregando...' : `${sales.length} venda(s) no total`}</p></div><button className="btn secondary" onClick={() => setTab('sales')}>Ver histórico</button></div>
          {sales.length ? <SalesTable rows={sales.slice(0, 6)} busy={busy} onCancel={cancel} /> : <Empty icon={ShoppingCart} title="Nenhuma venda ainda" text="Cadastre um terminal e registre a primeira venda presencial." />}
        </article>
      </>}

      {tab === 'terminals' && (
        <article className="growth-panel">
          <div className="list-toolbar">
            <div className="panel-head"><div><h3>Terminais</h3><p>{online.length} online de {terminals.length}</p></div></div>
            <div className="page-actions"><button data-perm="create" className="btn primary" onClick={() => setModal('terminal')}><Plus size={16} /> Novo terminal</button></div>
          </div>
          {!terminals.length ? <Empty icon={MonitorSmartphone} title="Nenhum terminal" text="Cadastre os terminais (maquininhas) usados na bilheteria do evento."><button data-perm="create" className="btn primary" onClick={() => setModal('terminal')}><Plus size={16} /> Novo terminal</button></Empty> : (
            <div className="pos-term-grid">{terminals.map(t => (
              <div className={`pos-term-card ${t.status}`} key={t.id}>
                <header><span className="pos-term-icon"><MonitorSmartphone size={20} /></span><div><strong>{t.name}</strong><small>{t.code}</small></div><span className={`status-badge ${t.status === 'online' ? 'green' : 'gray'}`}>{t.status}</span></header>
                <dl><div><dt>Evento</dt><dd>{t.event?.title ?? 'Qualquer evento'}</dd></div><div><dt>Operador</dt><dd>{t.operatorName || '—'}</dd></div><div><dt>Vendas</dt><dd>{num(t._count?.transactions ?? 0)}</dd></div><div><dt>Sincronizado</dt><dd>{ago(t.lastSyncAt)}</dd></div></dl>
                <button data-perm="edit" className="btn secondary" disabled={busy} onClick={() => toggle(t)}><Power size={15} /> {t.status === 'online' ? 'Desligar' : 'Colocar online'}</button>
              </div>
            ))}</div>
          )}
        </article>
      )}

      {tab === 'sales' && (
        <article className="growth-panel">
          <div className="list-toolbar">
            <div className="panel-head"><div><h3>Vendas presenciais</h3><p>{shownSales.length} de {sales.length} venda(s)</p></div></div>
            <div className="page-actions">
              <label className="search-inline"><Search size={15} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar venda, terminal, evento" /></label>
              <select className="toolbar-select" value={eventFilter} onChange={e => setEventFilter(e.target.value)}><option value="">Todos os eventos</option>{events.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}</select>
            </div>
          </div>
          {shownSales.length ? <SalesTable rows={shownSales} busy={busy} onCancel={cancel} /> : <Empty icon={ShoppingCart} title="Nenhuma venda encontrada" text="Ajuste a busca ou registre uma nova venda." />}
        </article>
      )}

      {tab === 'closing' && <>
        <article className="growth-panel">
          <div className="list-toolbar">
            <div className="panel-head"><div><h3>Caixa em aberto</h3><p>{open.length} venda(s) desde o último fechamento · {money(openTotal)} aprovados</p></div></div>
            <div className="page-actions"><button data-perm="create" className="btn primary" disabled={!open.length} onClick={() => { setCloseEvent(''); setModal('closing') }}><LockKeyhole size={16} /> Fechar caixa</button></div>
          </div>
          {open.length ? <SalesTable rows={open} busy={busy} onCancel={cancel} /> : <Empty icon={LockKeyhole} title="Caixa zerado" text="Não há vendas em aberto. Novas vendas aparecem aqui até o próximo fechamento." />}
        </article>
        <article className="growth-panel">
          <div className="panel-head"><div><h3>Fechamentos</h3><p>Histórico dos caixas fechados</p></div></div>
          {closings.length ? (
            <div className="table-scroll"><table className="growth-table">
              <thead><tr><th>Fechamento</th><th>Quando</th><th>Evento</th><th>Vendas</th><th>Por pagamento</th><th>Total</th></tr></thead>
              <tbody>{closings.map(c => {
                const by = safeParseMethods(c.byMethodJson)
                return <tr key={c.id}><td><strong>{c.code}</strong></td><td>{time(c.closedAt)}</td><td>{events.find(e => e.id === c.eventId)?.title ?? 'Todos'}</td><td>{c.salesCount}{c.cancelledCount ? <small className="phase13-cell-sub">{c.cancelledCount} cancelada(s)</small> : null}</td><td>{Object.entries(by).map(([m, v]) => `${METHOD[m as PosSale['paymentMethod']]?.label ?? m} ${money(v)}`).join(' · ') || '—'}</td><td><strong>{money(c.totalCents)}</strong></td></tr>
              })}</tbody>
            </table></div>
          ) : <p className="modal-hint">Nenhum caixa fechado ainda.</p>}
        </article>
      </>}

      <Modal open={modal === 'sale'} onClose={() => setModal(null)} title="Nova venda presencial" description="O valor entra no saldo do Financeiro assim que a venda é registrada." icon={ShoppingCart}
        footer={<><button className="btn secondary" onClick={() => setModal(null)}>Cancelar</button><button className="btn primary" form="pos-sale" type="submit" disabled={busy || !sale.terminalId || !sale.eventId}>{busy ? 'Registrando...' : 'Registrar venda'}</button></>}>
        <form id="pos-sale" className="modal-form-grid two" onSubmit={submitSale}>
          <label className="wide">Evento<select required value={sale.eventId} onChange={e => setSale({ ...sale, eventId: e.target.value, terminalId: '' })}>{events.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
          <label className="wide">Terminal<select required value={sale.terminalId} onChange={e => setSale({ ...sale, terminalId: e.target.value })}><option value="">Escolha</option>{saleTerminals.map(t => <option key={t.id} value={t.id}>{t.name} ({t.code})</option>)}</select></label>
          {!saleTerminals.length && <p className="modal-hint wide">Nenhum terminal online para este evento.</p>}
          <label>Valor (R$)<input required inputMode="decimal" placeholder="0,00" value={sale.amount} onChange={e => setSale({ ...sale, amount: e.target.value })} /></label>
          <label>Pagamento<select value={sale.paymentMethod} onChange={e => setSale({ ...sale, paymentMethod: e.target.value as PosSale['paymentMethod'] })}>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
        </form>
      </Modal>

      <Modal open={modal === 'terminal'} onClose={() => setModal(null)} title="Novo terminal" description="O código do terminal é gerado automaticamente." icon={MonitorSmartphone}
        footer={<><button className="btn secondary" onClick={() => setModal(null)}>Cancelar</button><button className="btn primary" form="pos-term" type="submit" disabled={busy}>{busy ? 'Salvando...' : 'Cadastrar terminal'}</button></>}>
        <form id="pos-term" className="modal-form-grid two" onSubmit={submitTerminal}>
          <label className="wide">Nome<input required minLength={2} placeholder="Ex.: Bilheteria principal" value={term.name} onChange={e => setTerm({ ...term, name: e.target.value })} /></label>
          <label>Operador<input placeholder="Opcional" value={term.operatorName} onChange={e => setTerm({ ...term, operatorName: e.target.value })} /></label>
          <label>Evento<select required={!pid} value={term.eventId} onChange={e => setTerm({ ...term, eventId: e.target.value })}><option value="">{pid ? 'Qualquer evento' : 'Escolha o evento'}</option>{events.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
        </form>
      </Modal>

      <Modal open={modal === 'closing'} onClose={() => setModal(null)} title="Fechar caixa" description="As vendas incluídas ficam trancadas: não podem mais ser canceladas." icon={LockKeyhole}
        footer={<><button className="btn secondary" onClick={() => setModal(null)}>Cancelar</button><button className="btn primary" disabled={busy || !closePreview.length || (!pid && !closeEvent)} onClick={submitClosing}>{busy ? 'Fechando...' : 'Confirmar fechamento'}</button></>}>
        <div className="modal-form-grid">
          <label>Fechar<select value={closeEvent} onChange={e => setCloseEvent(e.target.value)}><option value="">{pid ? 'Todos os eventos' : 'Escolha o evento'}</option>{events.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
          <div className="pos-close-summary">
            <div><span>Vendas aprovadas</span><strong>{closePreview.filter(s => s.status === 'aprovada').length}</strong></div>
            <div><span>Canceladas</span><strong>{closePreview.filter(s => s.status !== 'aprovada').length}</strong></div>
            <div><span>Total</span><strong>{money(closePreview.filter(s => s.status === 'aprovada').reduce((a, s) => a + s.amountCents, 0))}</strong></div>
          </div>
        </div>
      </Modal>
    </section>
  )
}
