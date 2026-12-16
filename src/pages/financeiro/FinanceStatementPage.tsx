import { useEffect, useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Download, Eye, ReceiptText, Search, WalletCards } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import type { EventItem } from '../../data/events'
import { getFinanceTransactions, type FinanceTransactionRow } from '../../services/api'
import { downloadCsv, Empty, Kpi, money } from '../marketing/shared'

type Props = {
  events: EventItem[]
  producerId?: number | null
  producerName?: string
  notify: (message: string) => void
  onNavigate?: (page: any) => void
}

const fmtDate = (iso: string) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const typeLabel: Record<string, string> = { entrada: 'Entrada', saida: 'Saída / Repasse', despesa: 'Despesa' }
const statusTone: Record<string, string> = { liquidado: 'green', pendente: 'orange', cancelado: 'gray' }

export default function FinanceStatementPage({ events, producerId = null, producerName = 'Todas as produtoras', notify }: Props) {
  const pid = producerId ?? undefined
  const [rows, setRows] = useState<FinanceTransactionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [eventFilter, setEventFilter] = useState('')
  const [selectedTx, setSelectedTx] = useState<FinanceTransactionRow | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setEventFilter('')
    getFinanceTransactions(pid)
      .then(data => { if (active) setRows(data) })
      .catch(e => { if (active) notify(e instanceof Error ? e.message : 'Erro ao carregar extrato.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [producerId])

  const q = search.trim().toLowerCase()
  const filtered = useMemo(() => rows.filter(t => {
    if (typeFilter && t.type !== typeFilter) return false
    if (statusFilter && t.status !== statusFilter) return false
    if (eventFilter && String(t.eventId ?? '') !== eventFilter) return false
    return !q || `${t.code} ${t.description} ${t.category} ${t.event?.title ?? ''}`.toLowerCase().includes(q)
  }), [rows, typeFilter, statusFilter, eventFilter, q])

  const live = filtered.filter(t => t.status !== 'cancelado')
  const totalEntries = live.filter(t => t.type === 'entrada').reduce((a, t) => a + t.amountCents, 0)
  const totalExits = live.filter(t => t.type !== 'entrada').reduce((a, t) => a + t.amountCents, 0)
  const net = totalEntries - totalExits

  const exportCsv = () => {
    downloadCsv(
      'extrato-financeiro.csv',
      ['Código', 'Data', 'Tipo', 'Categoria', 'Descrição', 'Evento', 'Status', 'Valor (R$)'],
      filtered.map(t => [
        t.code,
        fmtDate(t.occurredAt),
        typeLabel[t.type] ?? t.type,
        t.category,
        t.description,
        t.event?.title ?? '—',
        t.status,
        ((t.type === 'entrada' ? t.amountCents : -t.amountCents) / 100).toFixed(2).replace('.', ','),
      ]),
    )
    notify('Extrato exportado em CSV.')
  }

  return (
    <section className="growth-page">
      <div className="growth-intro growth-actions">
        <div>
          <p className="eyebrow">FINANCEIRO · {producerName.toUpperCase()}</p>
          <h2>Extrato Financeiro</h2>
          <p>Movimentações reais de vendas, repasses e despesas liquidadas ou pendentes no escopo selecionado.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn secondary" disabled={!filtered.length} onClick={exportCsv}>
            <Download size={16} /> Exportar CSV
          </button>
        </div>
      </div>

      <div className="growth-kpis">
        <Kpi label="Entradas" value={money(totalEntries)} sub={`${live.filter(t => t.type === 'entrada').length} lançamento(s)`} icon={ArrowDownLeft} />
        <Kpi label="Saídas & Despesas" value={money(totalExits)} sub={`${live.filter(t => t.type !== 'entrada').length} lançamento(s)`} icon={ArrowUpRight} />
        <Kpi label="Resultado filtrado" value={money(net)} sub="Entradas menos saídas não canceladas" icon={WalletCards} />
        <Kpi label="Registros" value={String(filtered.length)} sub={`de ${rows.length} no período`} icon={ReceiptText} />
      </div>

      <article className="growth-panel">
        <div className="list-toolbar">
          <div className="panel-head">
            <div><h3>Lançamentos</h3><p>{loading ? 'Carregando...' : `${filtered.length} lançamento(s)`}</p></div>
          </div>
          <div className="page-actions">
            <label className="search-inline"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar código, descrição, evento" /></label>
            <select className="toolbar-select" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}>
              <option value="">Todos os tipos</option>
              <option value="entrada">Entradas</option>
              <option value="saida">Repasses</option>
              <option value="despesa">Despesas</option>
            </select>
            <select className="toolbar-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">Todos os status</option>
              <option value="liquidado">Liquidados</option>
              <option value="pendente">Pendentes</option>
              <option value="cancelado">Cancelados</option>
            </select>
            <select className="toolbar-select" value={eventFilter} onChange={e => setEventFilter(e.target.value)}>
              <option value="">Todos os eventos</option>
              {events.map(ev => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
            </select>
          </div>
        </div>

        {!loading && !rows.length ? (
          <Empty icon={ReceiptText} title="Nenhum lançamento registrado" text="Vendas, repasses e despesas pagas aparecem automaticamente neste extrato." />
        ) : !filtered.length ? (
          <p className="modal-hint">Nenhum lançamento encontrado com os filtros aplicados.</p>
        ) : (
          <div className="table-scroll">
            <table className="growth-table">
              <thead>
                <tr><th>Código</th><th>Data</th><th>Descrição</th><th>Evento</th><th>Tipo</th><th>Status</th><th>Valor</th><th /></tr>
              </thead>
              <tbody>
                {filtered.map(t => {
                  const isIn = t.type === 'entrada'
                  return (
                    <tr key={t.id}>
                      <td><strong>{t.code}</strong></td>
                      <td>{fmtDate(t.occurredAt)}</td>
                      <td><strong>{t.description}</strong><small className="phase13-cell-sub">{t.category}</small></td>
                      <td>{t.event?.title ?? 'Geral da produtora'}</td>
                      <td>{typeLabel[t.type] ?? t.type}</td>
                      <td><span className={`status-badge ${statusTone[t.status] ?? 'gray'}`}>{t.status}</span></td>
                      <td><strong className={isIn ? 'rec-in' : 'rec-out'}>{isIn ? '+' : '−'} {money(t.amountCents)}</strong></td>
                      <td>
                        <button type="button" className="icon-action" title="Ver detalhes" onClick={() => setSelectedTx(t)}><Eye size={14} /></button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </article>

      <Modal
        open={!!selectedTx}
        onClose={() => setSelectedTx(null)}
        title={selectedTx?.code || 'Detalhes do lançamento'}
        description={selectedTx?.description}
        icon={ReceiptText}
        footer={<button type="button" className="btn secondary" onClick={() => setSelectedTx(null)}>Fechar</button>}
      >
        {selectedTx && (
          <dl className="modal-form-grid two">
            <div><dt>Tipo</dt><dd>{typeLabel[selectedTx.type] ?? selectedTx.type}</dd></div>
            <div><dt>Categoria</dt><dd>{selectedTx.category}</dd></div>
            <div><dt>Status</dt><dd>{selectedTx.status}</dd></div>
            <div><dt>Valor</dt><dd>{money(selectedTx.amountCents)}</dd></div>
            <div><dt>Data</dt><dd>{fmtDate(selectedTx.occurredAt)}</dd></div>
            <div><dt>Evento</dt><dd>{selectedTx.event?.title ?? 'Geral da produtora'}</dd></div>
          </dl>
        )}
      </Modal>
    </section>
  )
}
