import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeft, CalendarClock, Pencil, Plus, Search, Ticket, Trash2 } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import type { EventItem } from '../../data/events'
import { createLot, deleteLot, getEventLots, updateLot, type LotRow } from '../../services/api'
import { parseBrlToCents } from '../../utils/format'

type Props = { events: EventItem[]; selectedEvent: EventItem | null; onSelect: (event: EventItem) => void; onBack: () => void; notify: (m: string) => void }

const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const toCents = (v: string) => parseBrlToCents(v)
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR') : 'A definir')
const toInput = (iso: string | null) => (iso ? iso.slice(0, 10) : '')
const blank = { name: '', sector: 'Inteira', price: '', capacity: '', startsAt: '', endsAt: '', status: 'ativo' }

/** Status exibido: o salvo, ajustado pelas datas e pelo esgotamento. */
function lotState(l: LotRow) {
  const now = Date.now()
  if (l.status === 'encerrado') return { label: 'encerrado', tone: 'gray' }
  if (l.sold >= l.capacity) return { label: 'esgotado', tone: 'red' }
  if (l.endsAt && new Date(l.endsAt).getTime() < now) return { label: 'encerrado', tone: 'gray' }
  if (l.startsAt && new Date(l.startsAt).getTime() > now) return { label: 'agendado', tone: 'blue' }
  if (l.status === 'pausado') return { label: 'pausado', tone: 'orange' }
  return { label: 'ativo', tone: 'green' }
}

export default function LotsPage({ events, selectedEvent, onSelect, onBack, notify }: Props) {
  const event = selectedEvent || events[0]
  const [lots, setLots] = useState<LotRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [modal, setModal] = useState<null | 'new' | LotRow>(null)
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)

  const load = () => { if (!event) return setLoading(false); getEventLots(event.id).then(setLots).catch(e => notify(e.message)).finally(() => setLoading(false)) }
  useEffect(() => {
    let active = true
    if (!event) { setLots([]); setLoading(false); return }
    setLoading(true)
    getEventLots(event.id).then(d => { if (active) setLots(d) }).catch(e => { if (active) notify(e.message) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [event?.id])

  const filtered = useMemo(() => lots.filter(l => `${l.name} ${l.sector ?? ''}`.toLowerCase().includes(search.toLowerCase())), [lots, search])
  const capacity = lots.reduce((s, l) => s + l.capacity, 0), sold = lots.reduce((s, l) => s + l.sold, 0)
  const revenue = lots.reduce((s, l) => s + l.sold * l.priceCents, 0)

  const openModal = (l: 'new' | LotRow) => {
    setForm(l === 'new' ? blank : { name: l.name, sector: l.sector ?? 'Inteira', price: (l.priceCents / 100).toFixed(2).replace('.', ','), capacity: String(l.capacity), startsAt: toInput(l.startsAt), endsAt: toInput(l.endsAt), status: l.status })
    setModal(l)
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!event) return
    const priceCents = toCents(form.price), cap = Number(form.capacity)
    if (Number.isNaN(priceCents) || priceCents < 0) return notify('Preço inválido.')
    if (!Number.isInteger(cap) || cap <= 0) return notify('Quantidade inválida.')
    if (form.startsAt && form.endsAt && form.endsAt < form.startsAt) return notify('O fim das vendas precisa ser depois do início.')
    if (modal !== 'new' && modal && cap < modal.sold) return notify(`Já foram vendidos ${modal.sold}; a quantidade não pode ser menor.`)
    const body = {
      name: form.name.trim(), sector: form.sector, priceCents, capacity: cap, status: form.status,
      startsAt: form.startsAt ? new Date(`${form.startsAt}T00:00:00`).toISOString() : null,
      endsAt: form.endsAt ? new Date(`${form.endsAt}T23:59:59`).toISOString() : null,
    }
    setBusy(true)
    try {
      if (modal === 'new') { await createLot({ ...body, eventId: event.id }); notify(`Lote ${body.name} criado.`) }
      else if (modal) { await updateLot(modal.id, body); notify(`Lote ${body.name} atualizado.`) }
      setModal(null); load()
    } catch (err: any) { notify(err.message) } finally { setBusy(false) }
  }
  const remove = async (l: LotRow) => {
    if (!confirm(`Excluir o lote ${l.name}?`)) return
    try { await deleteLot(l.id); notify('Lote excluído.'); load() } catch (err: any) { notify(err.message) }
  }

  return <>
    <section className="page-head form-page-head">
      <div><button className="back-link" onClick={onBack}><ArrowLeft size={17} /> Voltar para eventos</button><p className="eyebrow">EVENTOS / CONFIGURAÇÃO</p><h1>Lotes e ingressos</h1><p className="head-subtitle">Defina preços, quantidades e períodos de venda.</p></div>
      <button data-perm="create" className="primary-btn" disabled={!event} onClick={() => openModal('new')}><Plus size={18} />Novo lote</button>
    </section>

    <div className="event-selector-card">
      <div><span>Evento selecionado</span><strong>{event?.title || 'Nenhum evento'}</strong><small>{event?.venue} • {event?.date}</small></div>
      <select value={event?.id || ''} onChange={e => { const found = events.find(x => x.id === Number(e.target.value)); if (found) onSelect(found) }}>{events.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}</select>
    </div>

    <section className="summary-strip lots-summary">
      <div><span>Lotes</span><strong>{lots.length}</strong></div>
      <div><span>Ingressos configurados</span><strong>{capacity.toLocaleString('pt-BR')}</strong></div>
      <div><span>Vendidos</span><strong>{sold.toLocaleString('pt-BR')}</strong></div>
      <div><span>Receita dos lotes</span><strong>{money(revenue)}</strong></div>
    </section>

    <section className="table-card">
      <div className="table-toolbar"><div><h2>Lotes cadastrados</h2><p>{loading ? 'Carregando...' : `${filtered.length} lote(s) · ${Math.max(0, capacity - sold).toLocaleString('pt-BR')} ingresso(s) disponíveis`}</p></div><div className="small-search"><Search size={16} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar lote..." /></div></div>
      {!loading && !lots.length ? (
        <div className="lots-empty"><Ticket size={28} /><strong>Nenhum lote neste evento</strong><p>Crie o primeiro lote para abrir as vendas.</p><button data-perm="create" className="primary-btn" onClick={() => openModal('new')}><Plus size={16} />Novo lote</button></div>
      ) : (
        <div className="lots-table-wrap"><table className="lots-table">
          <thead><tr><th>Lote</th><th>Preço</th><th>Quantidade</th><th>Vendidos</th><th>Período</th><th>Status</th><th /></tr></thead>
          <tbody>{filtered.map(l => {
            const st = lotState(l)
            return <tr key={l.id}>
              <td><div className="lot-name"><span className="lot-icon"><Ticket size={16} /></span><div><strong>{l.name}</strong><small>{l.sector || '—'}</small></div></div></td>
              <td><strong>{money(l.priceCents)}</strong></td>
              <td>{l.capacity.toLocaleString('pt-BR')}</td>
              <td><div className="sold-cell"><strong>{l.sold}</strong><div className="progress"><i style={{ width: `${Math.min(100, (l.sold / Math.max(l.capacity, 1)) * 100)}%` }} /></div></div></td>
              <td><span className="period"><CalendarClock size={14} />{day(l.startsAt)} – {day(l.endsAt)}</span></td>
              <td><span className={`status-badge ${st.tone}`}>{st.label}</span></td>
              <td><div className="row-actions">
                <button data-perm="edit" className="icon-action" title="Editar" onClick={() => openModal(l)}><Pencil size={14} /></button>
                {l.sold === 0 && <button data-perm="delete" className="icon-action danger" title="Excluir" onClick={() => remove(l)}><Trash2 size={14} /></button>}
              </div></td>
            </tr>
          })}</tbody>
        </table></div>
      )}
    </section>

    <Modal open={!!modal} onClose={() => setModal(null)} title={modal === 'new' ? 'Novo lote' : 'Editar lote'} description={event?.title} icon={Ticket}
      footer={<><button className="btn secondary" onClick={() => setModal(null)}>Cancelar</button><button className="btn primary" form="lot-form" type="submit" disabled={busy}>{busy ? 'Salvando...' : modal === 'new' ? 'Criar lote' : 'Salvar'}</button></>}>
      <form id="lot-form" className="modal-form-grid two" onSubmit={submit}>
        <label className="wide">Nome do lote<input required placeholder="Ex.: 1º Lote - Pista" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
        <label>Tipo<select value={form.sector} onChange={e => setForm({ ...form, sector: e.target.value })}><option>Inteira</option><option>Meia</option><option>VIP</option><option>Cortesia</option></select></label>
        <label>Status<select value={form.status} onChange={e => setForm({ ...form, status: e.target.value })}><option value="ativo">Ativo</option><option value="pausado">Pausado</option><option value="encerrado">Encerrado</option></select></label>
        <label>Preço (R$)<input required inputMode="decimal" placeholder="0,00" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} /></label>
        <label>Quantidade<input required type="number" min={modal !== 'new' && modal ? Math.max(1, modal.sold) : 1} value={form.capacity} onChange={e => setForm({ ...form, capacity: e.target.value })} /></label>
        <label>Início das vendas<input type="date" value={form.startsAt} onChange={e => setForm({ ...form, startsAt: e.target.value })} /></label>
        <label>Fim das vendas<input type="date" value={form.endsAt} onChange={e => setForm({ ...form, endsAt: e.target.value })} /></label>
      </form>
    </Modal>
  </>
}
