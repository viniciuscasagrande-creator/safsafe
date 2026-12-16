import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { AlarmClock, CalendarClock, CheckCircle2, Download, Pencil, Plus, Receipt, RotateCcw, Search, Trash2, WalletCards, XCircle } from 'lucide-react'
import Modal from '../ui/Modal'
import type { EventItem } from '../../data/events'
import { createExpense, deleteExpense, getExpenses, setExpenseStatus, updateExpense, type Expense, type ExpenseCategory, type PayMethod } from '../../services/api'
import { downloadCsv, Empty, Kpi, money } from '../../pages/marketing/shared'
import { addLocalDays, localDateIso, parseBrlToCents } from '../../utils/format'

export const CATEGORY: Record<ExpenseCategory, string> = {
  infraestrutura: 'Infraestrutura', equipe: 'Equipe & portaria', marketing: 'Marketing', tecnologia: 'Tecnologia',
  taxas: 'Taxas & impostos', artistas: 'Artistas & cachês', operacional: 'Operacional', outros: 'Outros',
}
export const METHOD: Record<PayMethod, string> = { pix: 'Pix', boleto: 'Boleto', ted: 'TED', cartao: 'Cartão', dinheiro: 'Dinheiro', 'debito-automatico': 'Débito automático' }

const today = () => localDateIso()
const dayOf = (iso: string) => iso.slice(0, 10)
const br = (iso: string | null) => (iso ? new Date(`${dayOf(iso)}T12:00:00`).toLocaleDateString('pt-BR') : '—')
const toCents = (v: string) => parseBrlToCents(v)
const addDays = (n: number) => addLocalDays(n)

/** Status de exibição: pendente com vencimento passado vira "atrasada". */
export function expenseState(e: Expense) {
  if (e.status === 'pago') return { key: 'pago', label: 'paga', tone: 'green' }
  if (e.status === 'cancelado') return { key: 'cancelado', label: 'cancelada', tone: 'gray' }
  if (dayOf(e.dueDate) < today()) return { key: 'atrasado', label: 'atrasada', tone: 'red' }
  if (dayOf(e.dueDate) <= addDays(7)) return { key: 'proximo', label: 'vence em breve', tone: 'orange' }
  return { key: 'pendente', label: 'a pagar', tone: 'blue' }
}

type Props = { mode: 'payables' | 'expenses'; producerId: number | null; producerName: string; events: EventItem[]; notify: (m: string) => void }
const blank = { description: '', supplier: '', category: 'infraestrutura' as ExpenseCategory, amount: '', dueDate: today(), paymentMethod: '' as PayMethod | '', documentNumber: '', notes: '', eventId: '', paidNow: false }

export default function ExpensesBoard({ mode, producerId, producerName, events, notify }: Props) {
  const pid = producerId ?? undefined
  const payables = mode === 'payables'
  const [rows, setRows] = useState<Expense[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState(payables ? 'abertas' : '')
  const [category, setCategory] = useState('')
  const [eventId, setEventId] = useState('')
  const [modal, setModal] = useState<null | 'new' | Expense>(null)
  const [paying, setPaying] = useState<Expense | null>(null)
  const [pay, setPay] = useState({ paidAt: today(), paymentMethod: 'pix' as PayMethod })
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)

  const load = () => getExpenses(pid).then(setRows).catch(e => notify(e.message)).finally(() => setLoading(false))
  useEffect(() => {
    let active = true
    setLoading(true)
    setEventId('')
    getExpenses(pid)
      .then(data => { if (active) setRows(data) })
      .catch(e => { if (active) notify(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [producerId])

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try { await fn(); notify(ok); await load(); return true } catch (e: any) { notify(e.message); return false } finally { setBusy(false) }
  }

  const openForm = (e: 'new' | Expense) => {
    setForm(e === 'new' ? { ...blank, paidNow: !payables } : {
      description: e.description, supplier: e.supplier, category: e.category, amount: (e.amountCents / 100).toFixed(2).replace('.', ','), dueDate: dayOf(e.dueDate),
      paymentMethod: e.paymentMethod ?? '', documentNumber: e.documentNumber ?? '', notes: e.notes ?? '', eventId: e.eventId ? String(e.eventId) : '', paidNow: false,
    })
    setModal(e)
  }
  const submit = async (ev: FormEvent) => {
    ev.preventDefault()
    const cents = toCents(form.amount)
    if (!cents || cents <= 0) return notify('Informe um valor válido.')
    const body = {
      description: form.description, supplier: form.supplier, category: form.category, amountCents: cents, dueDate: form.dueDate,
      paymentMethod: form.paymentMethod || null, documentNumber: form.documentNumber || null, notes: form.notes || null, eventId: form.eventId ? Number(form.eventId) : null,
    }
    const done = modal === 'new'
      ? await run(() => createExpense({ ...body, producerId: pid, paidAt: form.paidNow ? form.dueDate : null }), form.paidNow ? 'Despesa registrada como paga.' : 'Conta a pagar registrada.')
      : modal && await run(() => updateExpense(modal.id, body), 'Despesa atualizada.')
    if (done) setModal(null)
  }
  const confirmPay = async () => {
    if (paying && await run(() => setExpenseStatus(paying.id, 'pago', pay), `${paying.description} paga.`)) setPaying(null)
  }
  const reopen = (e: Expense) => run(() => setExpenseStatus(e.id, 'pendente'), 'Despesa reaberta.')
  const cancel = (e: Expense) => { if (confirm(`Cancelar "${e.description}"?`)) run(() => setExpenseStatus(e.id, 'cancelado'), 'Despesa cancelada.') }
  const remove = (e: Expense) => { if (confirm(`Excluir "${e.description}"?`)) run(() => deleteExpense(e.id), 'Despesa excluída.') }

  const q = search.trim().toLowerCase()
  const shown = useMemo(() => rows.filter(e => {
    const st = expenseState(e).key
    if (status === 'abertas' && !['pendente', 'atrasado', 'proximo'].includes(st)) return false
    if (status && status !== 'abertas' && st !== status && !(status === 'pendente' && st === 'proximo')) return false
    if (category && e.category !== category) return false
    if (eventId && String(e.eventId ?? '') !== eventId) return false
    return !q || `${e.description} ${e.supplier} ${e.documentNumber ?? ''} ${e.event?.title ?? ''}`.toLowerCase().includes(q)
  }).sort((a, b) => payables ? a.dueDate.localeCompare(b.dueDate) : b.dueDate.localeCompare(a.dueDate)), [rows, status, category, eventId, q, payables])

  const live = rows.filter(e => e.status !== 'cancelado')
  const sum = (f: (e: Expense) => boolean) => live.filter(f).reduce((a, e) => a + e.amountCents, 0)
  const open = (e: Expense) => e.status === 'pendente'
  const overdue = (e: Expense) => expenseState(e).key === 'atrasado'
  const next7 = (e: Expense) => open(e) && dayOf(e.dueDate) >= today() && dayOf(e.dueDate) <= addDays(7)
  const month = today().slice(0, 7)
  const byCategory = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of live) m.set(e.category, (m.get(e.category) ?? 0) + e.amountCents)
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [rows])
  const total = live.reduce((a, e) => a + e.amountCents, 0)

  const exportCsv = () => downloadCsv(payables ? 'contas-a-pagar.csv' : 'despesas.csv',
    ['Descrição', 'Fornecedor', 'Categoria', 'Evento', 'Vencimento', 'Valor', 'Status', 'Pago em', 'Forma', 'Documento'],
    shown.map(e => [e.description, e.supplier, CATEGORY[e.category], e.event?.title ?? '', br(e.dueDate), (e.amountCents / 100).toFixed(2), expenseState(e).label, br(e.paidAt), e.paymentMethod ? METHOD[e.paymentMethod] : '', e.documentNumber ?? '']))

  return (
    <section className="growth-page">
      <div className="growth-intro growth-actions">
        <div><p className="eyebrow">FINANCEIRO · {producerName.toUpperCase()}</p><h2>{payables ? 'Contas a pagar' : 'Despesas'}</h2>
          <p>{payables ? 'Compromissos por vencimento. Ao pagar, o valor vai para o extrato como despesa.' : 'Todos os custos da produtora e dos eventos, por categoria. Contas a pagar e despesas são o mesmo cadastro.'}</p></div>
        <div className="page-actions"><button data-perm="create" className="btn primary" onClick={() => openForm('new')}><Plus size={16} /> {payables ? 'Nova conta a pagar' : 'Nova despesa'}</button></div>
      </div>

      <div className="growth-kpis">
        {payables ? <>
          <Kpi label="Em aberto" value={money(sum(open))} sub={`${live.filter(open).length} conta(s)`} icon={WalletCards} />
          <Kpi label="Atrasadas" value={money(sum(overdue))} sub={`${live.filter(overdue).length} conta(s) vencida(s)`} icon={AlarmClock} />
          <Kpi label="Próximos 7 dias" value={money(sum(next7))} sub={`${live.filter(next7).length} vencimento(s)`} icon={CalendarClock} />
          <Kpi label="Pago no mês" value={money(sum(e => e.status === 'pago' && (e.paidAt ?? '').slice(0, 7) === month))} sub="Pela data do pagamento" icon={CheckCircle2} />
        </> : <>
          <Kpi label="Total de despesas" value={money(total)} sub={`${live.length} lançamento(s)`} icon={Receipt} />
          <Kpi label="Pagas" value={money(sum(e => e.status === 'pago'))} sub={`${live.filter(e => e.status === 'pago').length} lançamento(s)`} icon={CheckCircle2} />
          <Kpi label="A pagar" value={money(sum(open))} sub={`${live.filter(overdue).length} atrasada(s)`} icon={AlarmClock} />
          <Kpi label="Maior categoria" value={byCategory[0] ? CATEGORY[byCategory[0][0] as ExpenseCategory] : '—'} sub={byCategory[0] ? `${money(byCategory[0][1])} · ${Math.round(byCategory[0][1] / Math.max(total, 1) * 100)}% do total` : 'Sem lançamentos'} icon={WalletCards} />
        </>}
      </div>

      {!payables && byCategory.length > 0 && (
        <article className="growth-panel">
          <div className="panel-head"><div><h3>Por categoria</h3><p>Pagas e a pagar, sem as canceladas. Clique para filtrar.</p></div></div>
          <div className="exp-cats">{byCategory.map(([c, v]) => (
            <button key={c} className={`exp-cat ${category === c ? 'active' : ''}`} onClick={() => setCategory(category === c ? '' : c)}>
              <span>{CATEGORY[c as ExpenseCategory]}</span><div className="pos-bar"><i style={{ width: `${Math.round(v / Math.max(total, 1) * 100)}%` }} /></div><strong>{money(v)}</strong>
            </button>
          ))}</div>
        </article>
      )}

      <article className="growth-panel">
        <div className="list-toolbar">
          <div className="panel-head"><div><h3>{payables ? 'Contas' : 'Lançamentos'}</h3><p>{loading ? 'Carregando...' : `${shown.length} de ${rows.length} registro(s)`}</p></div></div>
          <div className="page-actions">
            <label className="search-inline"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar descrição, fornecedor, documento" /></label>
            <select className="toolbar-select" value={status} onChange={e => setStatus(e.target.value)}>
              <option value="">Todos os status</option><option value="abertas">Em aberto</option><option value="atrasado">Atrasadas</option><option value="pendente">A pagar (no prazo)</option><option value="pago">Pagas</option><option value="cancelado">Canceladas</option>
            </select>
            <select className="toolbar-select" value={category} onChange={e => setCategory(e.target.value)}><option value="">Todas as categorias</option>{Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <select className="toolbar-select" value={eventId} onChange={e => setEventId(e.target.value)}><option value="">Todos os eventos</option>{events.map(e => <option key={e.id} value={e.id}>{e.title}</option>)}</select>
            <button className="btn secondary" disabled={!shown.length} onClick={exportCsv}><Download size={16} /> CSV</button>
          </div>
        </div>
        {!loading && !rows.length ? (
          <Empty icon={Receipt} title={payables ? 'Nenhuma conta a pagar' : 'Nenhuma despesa registrada'} text="Registre fornecedores, cachês, taxas e custos dos eventos para acompanhar vencimentos e o fluxo de caixa.">
            <button data-perm="create" className="btn primary" onClick={() => openForm('new')}><Plus size={16} /> {payables ? 'Nova conta a pagar' : 'Nova despesa'}</button>
          </Empty>
        ) : !shown.length ? <p className="modal-hint">Nenhum registro com esses filtros.</p> : (
          <div className="table-scroll">
            <table className="growth-table">
              <thead><tr><th>Descrição</th><th>Categoria</th><th>Evento</th><th>Vencimento</th><th>Valor</th><th>Status</th><th>Ações</th></tr></thead>
              <tbody>{shown.map(e => {
                const st = expenseState(e)
                return (
                  <tr key={e.id}>
                    <td><strong>{e.description}</strong><small className="phase13-cell-sub">{e.supplier}{e.documentNumber ? ` · doc. ${e.documentNumber}` : ''}</small></td>
                    <td>{CATEGORY[e.category] ?? e.category}</td>
                    <td>{e.event?.title ?? '—'}</td>
                    <td>{br(e.dueDate)}{e.paidAt && <small className="phase13-cell-sub">pago {br(e.paidAt)}{e.paymentMethod ? ` · ${METHOD[e.paymentMethod]}` : ''}</small>}</td>
                    <td><strong>{money(e.amountCents)}</strong></td>
                    <td><span className={`status-badge ${st.tone}`}>{st.label}</span></td>
                    <td><div className="row-actions">
                      {e.status === 'pendente' && <button data-perm="edit" className="icon-action" disabled={busy} onClick={() => { setPay({ paidAt: today(), paymentMethod: e.paymentMethod ?? 'pix' }); setPaying(e) }}>Pagar</button>}
                      {e.status === 'pendente' && <button data-perm="edit" className="icon-action" title="Editar" onClick={() => openForm(e)}><Pencil size={14} /></button>}
                      {e.status !== 'pendente' && <button data-perm="edit" className="icon-action" title="Reabrir" disabled={busy} onClick={() => reopen(e)}><RotateCcw size={14} /></button>}
                      {e.status === 'pendente' && <button data-perm="edit" className="icon-action" title="Cancelar" disabled={busy} onClick={() => cancel(e)}><XCircle size={14} /></button>}
                      {e.status !== 'pago' && <button data-perm="delete" className="icon-action danger" title="Excluir" disabled={busy} onClick={() => remove(e)}><Trash2 size={14} /></button>}
                    </div></td>
                  </tr>
                )
              })}</tbody>
            </table>
          </div>
        )}
      </article>

      <Modal open={!!modal} onClose={() => setModal(null)} size="lg" icon={Receipt}
        title={modal === 'new' ? (payables ? 'Nova conta a pagar' : 'Nova despesa') : 'Editar despesa'}
        description={producerId ? producerName : 'Escolha um evento para vincular a produtora.'}
        footer={<><button className="btn secondary" onClick={() => setModal(null)}>Cancelar</button><button className="btn primary" type="submit" form="expense-form" disabled={busy}>{busy ? 'Salvando...' : 'Salvar'}</button></>}>
        <form id="expense-form" className="modal-form-grid two" onSubmit={submit}>
          <label className="wide">Descrição<input required minLength={2} maxLength={200} placeholder="Ex.: Locação de palco" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} /></label>
          <label>Fornecedor / favorecido<input required minLength={2} value={form.supplier} onChange={e => setForm({ ...form, supplier: e.target.value })} /></label>
          <label>Categoria<select value={form.category} onChange={e => setForm({ ...form, category: e.target.value as ExpenseCategory })}>{Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Valor (R$)<input required inputMode="decimal" placeholder="0,00" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></label>
          <label>{form.paidNow ? 'Data do pagamento' : 'Vencimento'}<input required type="date" value={form.dueDate} onChange={e => setForm({ ...form, dueDate: e.target.value })} /></label>
          <label>Evento<select required={!producerId && modal === 'new'} value={form.eventId} onChange={e => setForm({ ...form, eventId: e.target.value })}><option value="">{producerId || modal !== 'new' ? 'Custo geral da produtora' : 'Escolha o evento'}</option>{events.map(ev => <option key={ev.id} value={ev.id}>{ev.title}</option>)}</select></label>
          <label>Forma de pagamento<select value={form.paymentMethod} onChange={e => setForm({ ...form, paymentMethod: e.target.value as PayMethod | '' })}><option value="">Não definida</option>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Documento fiscal<input placeholder="NF, boleto, recibo" value={form.documentNumber} onChange={e => setForm({ ...form, documentNumber: e.target.value })} /></label>
          {modal === 'new' && <label className="toolbar-check"><input type="checkbox" checked={form.paidNow} onChange={e => setForm({ ...form, paidNow: e.target.checked })} /> Já está paga</label>}
          <label className="wide">Observação<textarea rows={2} maxLength={500} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></label>
        </form>
      </Modal>

      <Modal open={!!paying} onClose={() => setPaying(null)} title="Registrar pagamento" icon={CheckCircle2}
        description={paying ? `${paying.description} · ${money(paying.amountCents)}` : ''}
        footer={<><button className="btn secondary" onClick={() => setPaying(null)}>Voltar</button><button className="btn primary" disabled={busy} onClick={confirmPay}>{busy ? 'Salvando...' : 'Confirmar pagamento'}</button></>}>
        <div className="modal-form-grid two">
          <label>Pago em<input type="date" max={today()} value={pay.paidAt} onChange={e => setPay({ ...pay, paidAt: e.target.value })} /></label>
          <label>Forma<select value={pay.paymentMethod} onChange={e => setPay({ ...pay, paymentMethod: e.target.value as PayMethod })}>{Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        </div>
      </Modal>
    </section>
  )
}
