import { useEffect, useState } from 'react'
import { BadgePercent, CheckCircle2, Plus, Search, Tags, Ticket, Trash2, WalletCards } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import type { EventItem } from '../../data/events'
import { createCoupon, deleteCoupon, getCoupons, updateCoupon, validateCoupon, type Coupon } from '../../services/api'
import { Empty, EventFilter, Intro, Kpi, money, num } from './shared'

type Props = { producerId: number | null; producerName: string; events: EventItem[]; notify: (m: string) => void }

const blank = { code: '', description: '', discountType: 'percent' as 'percent' | 'fixed', discountValue: '', minOrder: '', maxUses: '', startsAt: '', endsAt: '', eventId: '' }

function discountText(c: Pick<Coupon, 'discountType' | 'discountValue'>) {
  return c.discountType === 'percent' ? `${c.discountValue}%` : money(c.discountValue)
}

function couponState(c: Coupon) {
  const now = Date.now()
  if (c.status !== 'ativo') return { label: 'pausado', tone: 'orange' }
  if (c.endsAt && new Date(c.endsAt).getTime() < now) return { label: 'expirado', tone: 'gray' }
  if (c.startsAt && new Date(c.startsAt).getTime() > now) return { label: 'agendado', tone: 'blue' }
  if (c.maxUses !== null && c.usedCount >= c.maxUses) return { label: 'esgotado', tone: 'gray' }
  return { label: 'ativo', tone: 'green' }
}

export default function CouponsPage({ producerId, producerName, events, notify }: Props) {
  const pid = producerId || undefined
  const [rows, setRows] = useState<Coupon[]>([])
  const [loading, setLoading] = useState(true)
  const [eventId, setEventId] = useState<number | undefined>()
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)
  const [test, setTest] = useState({ code: '', amount: '' })
  const [testResult, setTestResult] = useState('')
  const [modal, setModal] = useState<'new' | 'test' | null>(null)
  const [search, setSearch] = useState('')

  const load = () => {
    setLoading(true)
    getCoupons(pid, eventId).then(setRows).catch(e => notify(e.message)).finally(() => setLoading(false))
  }
  useEffect(load, [producerId, eventId])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const value = Number(form.discountValue.replace(',', '.'))
    setBusy(true)
    try {
      await createCoupon({
        code: form.code.trim(),
        description: form.description || null,
        discountType: form.discountType,
        discountValue: form.discountType === 'percent' ? Math.round(value) : Math.round(value * 100),
        minOrderCents: form.minOrder ? Math.round(Number(form.minOrder.replace(',', '.')) * 100) : 0,
        maxUses: form.maxUses ? Number(form.maxUses) : null,
        startsAt: form.startsAt || null,
        endsAt: form.endsAt ? `${form.endsAt}T23:59:59` : null,
        eventId: form.eventId ? Number(form.eventId) : null,
        producerId: pid,
      })
      notify(`Cupom ${form.code.toUpperCase()} criado.`)
      setForm(blank)
      setModal(null)
      load()
    } catch (err: any) { notify(err.message) } finally { setBusy(false) }
  }

  const toggle = async (c: Coupon) => {
    try { await updateCoupon(c.id, { status: c.status === 'ativo' ? 'pausado' : 'ativo' }); notify('Status do cupom atualizado.'); load() }
    catch (err: any) { notify(err.message) }
  }
  const remove = async (c: Coupon) => {
    if (!confirm(`Excluir o cupom ${c.code}?`)) return
    try { await deleteCoupon(c.id); notify('Cupom excluído.'); load() }
    catch (err: any) { notify(err.message) }
  }
  const runTest = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      const r = await validateCoupon({ code: test.code, amountCents: Math.round(Number(test.amount.replace(',', '.') || 0) * 100), eventId, producerId: pid })
      setTestResult(r.valid ? `Válido: desconto de ${money(r.discountCents || 0)}, total ${money(r.finalCents || 0)}.` : `Inválido: ${r.message}`)
    } catch (err: any) { setTestResult(err.message) }
  }

  const q = search.trim().toLowerCase()
  const shown = q ? rows.filter(c => c.code.toLowerCase().includes(q) || (c.description || '').toLowerCase().includes(q)) : rows
  const active = rows.filter(c => couponState(c).label === 'ativo').length
  const uses = rows.reduce((n, c) => n + c.usedCount, 0)
  const given = rows.reduce((n, c) => n + c.discountGivenCents, 0)
  const revenue = rows.reduce((n, c) => n + c.revenueCents, 0)

  return (
    <section className="growth-page">
      <EventFilter producerName={producerName} events={events} eventId={eventId} onChange={setEventId} />
      <Intro eyebrow="MARKETING & GROWTH" title="Cupons e Promoções" text="Códigos de desconto por produtora ou por evento, com validade, limite de usos e valor mínimo." />

      <div className="growth-kpis">
        <Kpi label="Cupons ativos" value={num(active)} sub={`${rows.length} cadastrado(s)`} icon={Tags} />
        <Kpi label="Usos" value={num(uses)} sub="Vendas com cupom" icon={Ticket} />
        <Kpi label="Desconto concedido" value={money(given)} icon={BadgePercent} />
        <Kpi label="Receita com cupom" value={money(revenue)} sub="Já com o desconto aplicado" icon={WalletCards} />
      </div>

      <article className="growth-panel">
          <div className="list-toolbar">
            <div className="panel-head"><div><h3>Cupons cadastrados</h3><p>{loading ? 'Carregando...' : `${shown.length} de ${rows.length} cupom(ns)`}</p></div></div>
            <div className="page-actions">
              <label className="search-inline"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar código ou descrição" /></label>
              <button className="btn secondary" onClick={() => { setTestResult(''); setModal('test') }}><CheckCircle2 size={16} /> Testar cupom</button>
              <button data-perm="create" className="btn primary" onClick={() => setModal('new')}><Plus size={16} /> Novo cupom</button>
            </div>
          </div>
          {!loading && !rows.length ? (
            <Empty icon={Tags} title="Nenhum cupom ainda" text="Crie o primeiro cupom para oferecer descontos por evento ou para toda a produtora."><button data-perm="create" className="btn primary" onClick={() => setModal('new')}><Plus size={16} /> Novo cupom</button></Empty>
          ) : (
            <div className="table-scroll">
              <table className="growth-table">
                <thead><tr><th>Código</th><th>Desconto</th><th>Evento</th><th>Usos</th><th>Validade</th><th>Status</th><th>Ações</th></tr></thead>
                <tbody>
                  {shown.map(c => {
                    const st = couponState(c)
                    return (
                      <tr key={c.id}>
                        <td><strong>{c.code}</strong>{c.description && <small className="phase13-cell-sub">{c.description}</small>}</td>
                        <td>{discountText(c)}{c.minOrderCents > 0 && <small className="phase13-cell-sub">mín. {money(c.minOrderCents)}</small>}</td>
                        <td>{c.event?.title || 'Todos'}</td>
                        <td>{num(c.usedCount)}{c.maxUses !== null ? ` / ${num(c.maxUses)}` : ''}<small className="phase13-cell-sub">{money(c.discountGivenCents)} concedido</small></td>
                        <td>{c.endsAt ? `até ${new Date(c.endsAt).toLocaleDateString('pt-BR')}` : 'Sem prazo'}</td>
                        <td><span className={`status-badge ${st.tone}`}>{st.label}</span></td>
                        <td>
                          <div className="row-actions">
                            <button data-perm="edit" className="icon-action" onClick={() => toggle(c)}>{c.status === 'ativo' ? 'Pausar' : 'Ativar'}</button>
                            {c.usedCount === 0 && <button data-perm="delete" className="icon-action danger" title="Excluir" onClick={() => remove(c)}><Trash2 size={15} /></button>}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </article>

      <Modal open={modal === 'new'} onClose={() => setModal(null)} title="Novo cupom" description="Desconto em % ou em R$, para um evento ou para toda a produtora." icon={Tags} size="lg"
        footer={<><button className="btn secondary" onClick={() => setModal(null)}>Cancelar</button><button data-perm="create" className="btn primary" form="coupon-form" disabled={busy}><Plus size={16} /> {busy ? 'Salvando...' : 'Criar cupom'}</button></>}>
        <form id="coupon-form" className="modal-form-grid" onSubmit={submit}>
            <div className="two">
              <label>Código<input required value={form.code} onChange={e => setForm({ ...form, code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '') })} placeholder="Ex.: ULTIMOLOTE10" maxLength={30} /></label>
              <label>Evento
                <select value={form.eventId} onChange={e => setForm({ ...form, eventId: e.target.value })}>
                  <option value="">Todos os eventos</option>
                  {events.map(ev => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
                </select>
              </label>
            </div>
            <label>Descrição<input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="Uso interno, ex.: parceria rádio" maxLength={200} /></label>
            <div className="two">
              <label>Tipo
                <select value={form.discountType} onChange={e => setForm({ ...form, discountType: e.target.value as 'percent' | 'fixed' })}>
                  <option value="percent">Percentual (%)</option><option value="fixed">Valor fixo (R$)</option>
                </select>
              </label>
              <label>{form.discountType === 'percent' ? 'Desconto (%)' : 'Desconto (R$)'}
                <input required inputMode="decimal" value={form.discountValue} onChange={e => setForm({ ...form, discountValue: e.target.value })} placeholder={form.discountType === 'percent' ? '10' : '20,00'} />
              </label>
            </div>
            <div className="two">
              <label>Pedido mínimo (R$)<input inputMode="decimal" value={form.minOrder} onChange={e => setForm({ ...form, minOrder: e.target.value })} placeholder="Opcional" /></label>
              <label>Limite de usos<input type="number" min="1" value={form.maxUses} onChange={e => setForm({ ...form, maxUses: e.target.value })} placeholder="Ilimitado" /></label>
            </div>
            <div className="two">
              <label>Início<input type="date" value={form.startsAt} onChange={e => setForm({ ...form, startsAt: e.target.value })} /></label>
              <label>Fim<input type="date" value={form.endsAt} onChange={e => setForm({ ...form, endsAt: e.target.value })} /></label>
            </div>
          </form>
      </Modal>

      <Modal open={modal === 'test'} onClose={() => setModal(null)} title="Testar cupom" description="Simula o desconto em um pedido sem registrar uso." icon={CheckCircle2}>
        <form className="modal-form-grid" onSubmit={runTest}>
            <div className="two">
              <label>Código<input required value={test.code} onChange={e => setTest({ ...test, code: e.target.value.toUpperCase() })} /></label>
              <label>Valor do pedido (R$)<input required inputMode="decimal" value={test.amount} onChange={e => setTest({ ...test, amount: e.target.value })} /></label>
            </div>
            <button className="btn secondary"><CheckCircle2 size={16} /> Simular</button>
            {testResult && <p className="muted">{testResult}</p>}
          </form>
      </Modal>
    </section>
  )
}
