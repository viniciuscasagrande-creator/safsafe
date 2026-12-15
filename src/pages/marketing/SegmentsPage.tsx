import { useEffect, useState } from 'react'
import { Eye, GitBranch, Mail, Phone, Plus, ShieldCheck, Trash2, Users } from 'lucide-react'
import type { EventItem } from '../../data/events'
import type { PageKey } from '../../components/layout/ModuleSidebar'
import { createSegment, deleteSegment, getSegments, previewSegment, type Segment, type SegmentPreview, type SegmentRules } from '../../services/api'
import Modal from '../../components/ui/Modal'
import { Empty, Intro, Kpi, money, num } from './shared'

type Props = { producerId: number | null; producerName: string; events: EventItem[]; notify: (m: string) => void; onNavigate: (p: PageKey) => void }

export const sourceLabel: Record<SegmentRules['source'], string> = {
  buyers: 'Compradores (pedidos pagos)',
  participants: 'Participantes cadastrados',
  checkins: 'Presentes (fizeram check-in)',
  carts: 'Carrinhos abandonados (não recuperados)',
}

export function describeRules(r: SegmentRules, events: EventItem[]) {
  const parts = [sourceLabel[r.source]]
  if (r.eventIds?.length) parts.push(r.eventIds.map(id => events.find(e => e.id === id)?.title || `evento ${id}`).join(', '))
  if (r.minSpentCents !== undefined) parts.push(`gasto ≥ ${money(r.minSpentCents)}`)
  if (r.maxSpentCents !== undefined) parts.push(`gasto ≤ ${money(r.maxSpentCents)}`)
  if (r.minOrders) parts.push(`${r.minOrders}+ pedidos`)
  if (r.purchasedWithinDays) parts.push(`comprou nos últimos ${r.purchasedWithinDays} dias`)
  if (r.noPurchaseForDays) parts.push(`sem comprar há ${r.noPurchaseForDays}+ dias`)
  if (r.paymentMethods?.length) parts.push(`pagou com ${r.paymentMethods.join('/')}`)
  if (r.requireEmail) parts.push('com e-mail')
  if (r.requirePhone) parts.push('com telefone')
  return parts.join(' · ')
}

const blank = { name: '', description: '', source: 'buyers' as SegmentRules['source'], eventIds: [] as number[], minSpent: '', maxSpent: '', minOrders: '', within: '', inactive: '', payment: '', requireEmail: false, requirePhone: false }
const reais = (v: string) => (v ? Math.round(Number(v.replace(',', '.')) * 100) : undefined)
const int = (v: string) => (v ? Number(v) : undefined)

export default function SegmentsPage({ producerId, producerName, events, notify, onNavigate }: Props) {
  const pid = producerId || undefined
  const [rows, setRows] = useState<Segment[]>([])
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState(blank)
  const [preview, setPreview] = useState<SegmentPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const buyers = form.source === 'buyers'

  const load = () => {
    setLoading(true)
    getSegments(pid).then(setRows).catch(e => notify(e.message)).finally(() => setLoading(false))
  }
  useEffect(load, [producerId])

  const rules = (): SegmentRules => ({
    source: form.source,
    ...(form.eventIds.length ? { eventIds: form.eventIds } : {}),
    ...(buyers ? {
      minSpentCents: reais(form.minSpent), maxSpentCents: reais(form.maxSpent), minOrders: int(form.minOrders),
      purchasedWithinDays: int(form.within), noPurchaseForDays: int(form.inactive),
      ...(form.payment ? { paymentMethods: [form.payment] } : {}),
    } : {}),
    ...(form.requireEmail ? { requireEmail: true } : {}),
    ...(form.requirePhone ? { requirePhone: true } : {}),
  })
  const set = (patch: Partial<typeof blank>) => { setForm(f => ({ ...f, ...patch })); setPreview(null) }

  const runPreview = async () => {
    setBusy(true)
    try { setPreview(await previewSegment(rules(), pid)) } catch (err: any) { notify(err.message) } finally { setBusy(false) }
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await createSegment({ name: form.name, description: form.description || null, rules: rules(), producerId: pid })
      notify('Segmentação salva.')
      setForm(blank); setPreview(null); setOpen(false); load()
    } catch (err: any) { notify(err.message) } finally { setBusy(false) }
  }
  const remove = async (s: Segment) => {
    if (!confirm(`Excluir a segmentação "${s.name}"${s._count?.audiences ? ` e os ${s._count.audiences} público(s) ligados a ela` : ''}?`)) return
    try { await deleteSegment(s.id); notify('Segmentação excluída.'); load() } catch (err: any) { notify(err.message) }
  }
  const toggleEvent = (id: number) => set({ eventIds: form.eventIds.includes(id) ? form.eventIds.filter(x => x !== id) : [...form.eventIds, id] })

  return (
    <section className="growth-page">
      <Intro tone="remarketing" eyebrow="REMARKETING" title="Segmentações" text={`${producerName} · regras que definem quem entra em cada público. Contatos com opt-out (LGPD) são excluídos automaticamente.`} />

      <article className="growth-panel">
        <div className="panel-head">
          <div><h3>Segmentações salvas</h3><p>{loading ? 'Carregando...' : `${rows.length} segmentação(ões)`}</p></div>
          <div className="page-actions">
            <button className="btn secondary" onClick={() => onNavigate('remarketing-audiences')}><Users size={16} /> Públicos</button>
            <button data-perm="create" className="btn primary" onClick={() => setOpen(true)}><Plus size={16} /> Nova segmentação</button>
          </div>
        </div>
        {!loading && !rows.length ? (
          <Empty icon={GitBranch} title="Nenhuma segmentação salva" text="Crie uma segmentação para usá-la em públicos."><button data-perm="create" className="btn primary" onClick={() => setOpen(true)}><Plus size={16} /> Nova segmentação</button></Empty>
        ) : (
          <div className="table-scroll">
            <table className="growth-table">
              <thead><tr><th>Nome</th><th>Regras</th><th>Públicos</th><th>Criada em</th><th></th></tr></thead>
              <tbody>
                {rows.map(s => (
                  <tr key={s.id}>
                    <td><strong>{s.name}</strong>{s.description && <small className="phase13-cell-sub">{s.description}</small>}</td>
                    <td><small>{describeRules(s.rules, events)}</small></td>
                    <td>{s._count?.audiences || 0}</td>
                    <td>{new Date(s.createdAt).toLocaleDateString('pt-BR')}</td>
                    <td><button data-perm="delete" className="icon-action danger" title="Excluir" onClick={() => remove(s)}><Trash2 size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>

      <Modal open={open} onClose={() => setOpen(false)} title="Nova segmentação" description="Defina quem entra. A prévia mostra quantos contatos atendem às regras antes de salvar." icon={GitBranch} size="xl"
        footer={<><button type="button" className="btn secondary" disabled={busy} onClick={runPreview}><Eye size={16} /> Pré-visualizar</button><button data-perm="edit" className="btn primary" form="segment-form" disabled={busy}><Plus size={16} /> Salvar segmentação</button></>}>
        <div className="segment-builder">
          <form id="segment-form" className="modal-form-grid" onSubmit={submit}>
            <label>Nome<input required value={form.name} onChange={e => set({ name: e.target.value })} placeholder="Ex.: Compraram em 2026, sem compra há 90 dias" /></label>
            <label>Base de contatos
              <select value={form.source} onChange={e => set({ source: e.target.value as SegmentRules['source'] })}>
                {Object.entries(sourceLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <div className="segment-events">
              <span>Eventos {form.eventIds.length ? `(${form.eventIds.length})` : '(todos)'}</span>
              <div>{events.map(ev => (
                <label key={ev.id}><input type="checkbox" checked={form.eventIds.includes(ev.id)} onChange={() => toggleEvent(ev.id)} /> {ev.title}</label>
              ))}</div>
            </div>
            {buyers && (
              <>
                <div className="two">
                  <label>Gasto mínimo (R$)<input inputMode="decimal" value={form.minSpent} onChange={e => set({ minSpent: e.target.value })} /></label>
                  <label>Gasto máximo (R$)<input inputMode="decimal" value={form.maxSpent} onChange={e => set({ maxSpent: e.target.value })} /></label>
                </div>
                <div className="two">
                  <label>Mínimo de pedidos<input type="number" min="1" value={form.minOrders} onChange={e => set({ minOrders: e.target.value })} /></label>
                  <label>Forma de pagamento
                    <select value={form.payment} onChange={e => set({ payment: e.target.value })}>
                      <option value="">Qualquer</option><option value="pix">PIX</option><option value="credito">Crédito</option><option value="debito">Débito</option><option value="dinheiro">Dinheiro</option>
                    </select>
                  </label>
                </div>
                <div className="two">
                  <label>Comprou nos últimos (dias)<input type="number" min="1" value={form.within} onChange={e => set({ within: e.target.value, inactive: '' })} /></label>
                  <label>Sem comprar há (dias)<input type="number" min="1" value={form.inactive} onChange={e => set({ inactive: e.target.value, within: '' })} placeholder="Clientes inativos" /></label>
                </div>
              </>
            )}
            <div className="segment-checks">
              <label><input type="checkbox" checked={form.requireEmail} onChange={e => set({ requireEmail: e.target.checked })} /> Só com e-mail</label>
              <label><input type="checkbox" checked={form.requirePhone} onChange={e => set({ requirePhone: e.target.checked })} /> Só com telefone</label>
            </div>
          </form>

          <article className="segment-preview">
            <div className="panel-head"><div><h3>Pré-visualização</h3><p>{preview ? describeRules(rules(), events) : 'Ajuste as regras e clique em Pré-visualizar.'}</p></div></div>
            {preview ? (
              <>
                <div className="growth-kpis segment-kpis">
                  <Kpi label="Contatos" value={num(preview.total)} icon={Users} />
                  <Kpi label="Com e-mail" value={num(preview.withEmail)} icon={Mail} />
                  <Kpi label="Com telefone" value={num(preview.withPhone)} icon={Phone} />
                  <Kpi label="Excluídos (opt-out)" value={num(preview.excludedOptOut)} icon={ShieldCheck} />
                </div>
                <div className="table-scroll">
                  <table className="growth-table">
                    <thead><tr><th>Nome</th><th>Contato</th><th>Pedidos</th><th>Valor</th></tr></thead>
                    <tbody>
                      {preview.contacts.map((c, i) => (
                        <tr key={i}><td>{c.name}</td><td>{c.email || c.phone}</td><td>{c.orders || '—'}</td><td>{money(c.spentCents)}</td></tr>
                      ))}
                      {!preview.contacts.length && <tr><td colSpan={4}>Nenhum contato com essas regras.</td></tr>}
                    </tbody>
                  </table>
                </div>
                {preview.total > preview.contacts.length && <p className="muted">Mostrando {preview.contacts.length} de {num(preview.total)}. A lista completa sai na exportação do público.</p>}
              </>
            ) : <Empty icon={Eye} title="Sem prévia" text="A prévia mostra quantos contatos entram na segmentação antes de salvar." />}
          </article>
        </div>
      </Modal>
    </section>
  )
}
