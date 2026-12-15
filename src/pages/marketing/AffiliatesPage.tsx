import { useEffect, useState } from 'react'
import { Copy, HandCoins, MousePointerClick, Plus, ShoppingBag, UsersRound, X } from 'lucide-react'
import type { EventItem } from '../../data/events'
import Modal from '../../components/ui/Modal'
import { createAffiliate, getAffiliateSales, getAffiliates, updateAffiliate, type Affiliate, type AffiliateSale } from '../../services/api'
import { downloadCsv, Empty, EventFilter, Intro, Kpi, money, num, pct } from './shared'

type Props = { producerId: number | null; producerName: string; events: EventItem[]; notify: (m: string) => void }

const blank = { name: '', email: '', phone: '', document: '', commission: '10', eventId: '', destination: '' }
const defaultDestination = (ev?: EventItem) => (ev ? `https://www.diskingressos.com.br/evento/${ev.code}` : '')

export default function AffiliatesPage({ producerId, producerName, events, notify }: Props) {
  const pid = producerId || undefined
  const [rows, setRows] = useState<Affiliate[]>([])
  const [loading, setLoading] = useState(true)
  const [eventId, setEventId] = useState<number | undefined>()
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [detail, setDetail] = useState<{ affiliate: Affiliate; sales: AffiliateSale[] } | null>(null)

  const load = () => {
    setLoading(true)
    getAffiliates(pid, eventId).then(setRows).catch(e => notify(e.message)).finally(() => setLoading(false))
  }
  useEffect(load, [producerId, eventId])

  const pickEvent = (value: string) => {
    const ev = events.find(e => String(e.id) === value)
    setForm(f => ({ ...f, eventId: value, destination: !f.destination || f.destination === defaultDestination(events.find(e => String(e.id) === f.eventId)) ? defaultDestination(ev) : f.destination }))
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      await createAffiliate({
        name: form.name, email: form.email || null, phone: form.phone || null, document: form.document || null,
        commissionPercent: Number(form.commission.replace(',', '.')), destination: form.destination,
        eventId: form.eventId ? Number(form.eventId) : null, producerId: pid,
      })
      notify(`Afiliado ${form.name} criado com link exclusivo.`)
      setForm(blank)
      setOpen(false)
      load()
    } catch (err: any) { notify(err.message) } finally { setBusy(false) }
  }

  const toggle = async (a: Affiliate) => {
    try { await updateAffiliate(a.id, { status: a.status === 'ativo' ? 'pausado' : 'ativo' }); notify('Status atualizado.'); load() }
    catch (err: any) { notify(err.message) }
  }
  const copy = (text: string) => navigator.clipboard.writeText(text).then(() => notify('Link copiado.'), () => notify(text))
  const openSales = async (a: Affiliate) => {
    try { setDetail({ affiliate: a, sales: await getAffiliateSales(a.id) }) } catch (err: any) { notify(err.message) }
  }
  const exportCommissions = () => downloadCsv(`afiliados-comissoes-${new Date().toISOString().slice(0, 10)}.csv`,
    ['Afiliado', 'E-mail', 'Documento', 'Evento', 'Cliques', 'Vendas', 'Receita', 'Comissão %', 'Comissão a pagar'],
    rows.map(a => [a.name, a.email || '', a.document || '', a.event?.title || 'Todos', a.clicks, a.sales, money(a.revenueCents), `${a.commissionPercent}%`, money(a.commissionCents)]))

  const totals = rows.reduce((t, a) => ({ clicks: t.clicks + a.clicks, sales: t.sales + a.sales, revenue: t.revenue + a.revenueCents, commission: t.commission + a.commissionCents }), { clicks: 0, sales: 0, revenue: 0, commission: 0 })

  return (
    <section className="growth-page">
      <EventFilter producerName={producerName} events={events} eventId={eventId} onChange={setEventId} />
      <Intro eyebrow="MARKETING & GROWTH" title="Afiliados e Parceiros" text="Cada afiliado recebe um link rastreável exclusivo. Vendas e comissão são calculadas pela atribuição UTM.">
        <button className="btn secondary" disabled={!rows.length} onClick={exportCommissions}><HandCoins size={16} /> Exportar comissões</button>
      </Intro>

      <div className="growth-kpis">
        <Kpi label="Afiliados" value={num(rows.filter(a => a.status === 'ativo').length)} sub={`${rows.length} cadastrado(s)`} icon={UsersRound} />
        <Kpi label="Cliques" value={num(totals.clicks)} sub={`Conversão: ${pct(totals.sales, totals.clicks)}`} icon={MousePointerClick} />
        <Kpi label="Receita atribuída" value={money(totals.revenue)} sub={`${num(totals.sales)} venda(s)`} icon={ShoppingBag} />
        <Kpi label="Comissão a pagar" value={money(totals.commission)} icon={HandCoins} />
      </div>

      <article className="growth-panel">
        <div className="list-toolbar">
          <div className="panel-head"><div><h3>Afiliados</h3><p>{loading ? 'Carregando...' : `${rows.length} afiliado(s)`}</p></div></div>
          <div className="page-actions"><button data-perm="create" className="btn primary" onClick={() => setOpen(true)}><Plus size={16} /> Novo afiliado</button></div>
        </div>
        {!loading && !rows.length ? (
          <Empty icon={UsersRound} title="Nenhum afiliado ainda" text="Cadastre o primeiro parceiro: o link exclusivo é criado automaticamente."><button data-perm="create" className="btn primary" onClick={() => setOpen(true)}><Plus size={16} /> Novo afiliado</button></Empty>
        ) : (
          <div className="table-scroll">
            <table className="growth-table">
              <thead><tr><th>Afiliado</th><th>Link</th><th>Cliques</th><th>Vendas</th><th>Receita</th><th>Comissão</th><th>Ações</th></tr></thead>
              <tbody>
                {rows.map(a => (
                  <tr key={a.id}>
                    <td><strong>{a.name}</strong><small className="phase13-cell-sub">{a.event?.title || 'Todos os eventos'} · {a.commissionPercent}%</small></td>
                    <td><button className="icon-action" title={a.trackedUrl} onClick={() => copy(a.trackedUrl)}><Copy size={14} /> Copiar</button></td>
                    <td>{num(a.clicks)}</td>
                    <td>{num(a.sales)}</td>
                    <td>{money(a.revenueCents)}</td>
                    <td><strong>{money(a.commissionCents)}</strong></td>
                    <td>
                      <div className="row-actions">
                        <button className="icon-action" onClick={() => openSales(a)}>Vendas</button>
                        <button data-perm="edit" className="icon-action" onClick={() => toggle(a)}>{a.status === 'ativo' ? 'Pausar' : 'Ativar'}</button>
                      </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

      <Modal open={open} onClose={() => setOpen(false)} title="Novo afiliado" description="Cada afiliado recebe um link rastreável exclusivo para divulgar." icon={UsersRound} size="lg"
        footer={<><button className="btn secondary" onClick={() => setOpen(false)}>Cancelar</button><button data-perm="create" className="btn primary" form="affiliate-form" disabled={busy}><Plus size={16} /> {busy ? 'Salvando...' : 'Criar afiliado'}</button></>}>
        <form id="affiliate-form" className="modal-form-grid" onSubmit={submit}>
          <label>Nome<input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Promoter João, Rádio X" /></label>
          <div className="two">
            <label>E-mail<input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
            <label>Telefone<input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></label>
          </div>
          <div className="two">
            <label>CPF/CNPJ<input value={form.document} onChange={e => setForm({ ...form, document: e.target.value })} placeholder="Para pagar a comissão" /></label>
            <label>Comissão (%)<input required inputMode="decimal" value={form.commission} onChange={e => setForm({ ...form, commission: e.target.value })} /></label>
          </div>
          <label>Evento
            <select value={form.eventId} onChange={e => pickEvent(e.target.value)}>
              <option value="">Todos os eventos da produtora</option>
              {events.map(ev => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
            </select>
          </label>
          <label>Página de destino<input required type="url" value={form.destination} onChange={e => setForm({ ...form, destination: e.target.value })} placeholder="https://www.diskingressos.com.br/evento/..." /></label>

        </form>
      </Modal>

      {detail && (
      <article className="growth-panel">
          <div className="panel-head">
            <div><h3>Vendas de {detail.affiliate.name}</h3><p>{detail.sales.length} pedido(s) atribuído(s) ao link</p></div>
            <button className="icon-action" onClick={() => setDetail(null)}><X size={16} /></button>
          </div>
          <div className="table-scroll">
            <table className="growth-table">
              <thead><tr><th>Pedido</th><th>Comprador</th><th>Evento</th><th>Data</th><th>Valor</th><th>Status</th><th>Comissão</th></tr></thead>
              <tbody>
                {detail.sales.map(s => (
                  <tr key={s.code}><td>{s.code}</td><td>{s.buyerName}</td><td>{s.event.title}</td><td>{new Date(s.createdAt).toLocaleDateString('pt-BR')}</td><td>{money(s.grossCents)}</td><td>{s.status}</td><td>{money(s.commissionCents)}</td></tr>
                ))}
                {!detail.sales.length && <tr><td colSpan={7}>Nenhuma venda atribuída ainda.</td></tr>}
              </tbody>
            </table>
          </div>
        </article>
      )}
    </section>
  )
}
