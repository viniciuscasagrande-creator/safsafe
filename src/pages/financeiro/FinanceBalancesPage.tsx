import { useEffect, useMemo, useState } from 'react'
import { Banknote, CheckCircle2, Clock3, Download, Landmark, Search, WalletCards } from 'lucide-react'
import type { EventItem } from '../../data/events'
import { getBalance, getFinanceTransactions, type FinanceBalance, type FinanceTransactionRow } from '../../services/api'
import { downloadCsv, Empty, Kpi, money } from '../marketing/shared'

type Props = {
  onRequestPayout: () => void
  events: EventItem[]
  producerId?: number | null
  producerName?: string
  notify: (message: string) => void
  onNavigate?: (page: any) => void
}

export default function FinanceBalancesPage({ events, producerId = null, producerName = 'Todas as produtoras', notify, onNavigate, onRequestPayout }: Props) {
  const pid = producerId ?? undefined
  const [balance, setBalance] = useState<FinanceBalance | null>(null)
  const [txs, setTxs] = useState<FinanceTransactionRow[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    Promise.all([getBalance(pid), getFinanceTransactions(pid)])
      .then(([b, list]) => { if (active) { setBalance(b); setTxs(list) } })
      .catch(e => { if (active) notify(e instanceof Error ? e.message : 'Erro ao carregar saldos.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [producerId])

  const perEvent = useMemo(() => {
    const map = new Map<number, { eventId: number; title: string; producer: string; sales: number; entriesCents: number; pendingCents: number; expensesCents: number }>()
    for (const ev of events) {
      map.set(ev.id, { eventId: ev.id, title: ev.title, producer: ev.producer || producerName, sales: ev.sales, entriesCents: 0, pendingCents: 0, expensesCents: 0 })
    }
    for (const t of txs) {
      if (!t.eventId || t.status === 'cancelado') continue
      const row = map.get(t.eventId) ?? { eventId: t.eventId, title: t.event?.title ?? `Evento #${t.eventId}`, producer: producerName, sales: 0, entriesCents: 0, pendingCents: 0, expensesCents: 0 }
      if (t.type === 'entrada' && t.status === 'liquidado') row.entriesCents += t.amountCents
      if (t.type === 'entrada' && t.status === 'pendente') row.pendingCents += t.amountCents
      if (t.type === 'despesa' && t.status === 'liquidado') row.expensesCents += t.amountCents
      map.set(t.eventId, row)
    }
    const q = search.trim().toLowerCase()
    return [...map.values()].filter(r => !q || `${r.title} ${r.producer}`.toLowerCase().includes(q))
  }, [events, txs, search, producerName])

  const exportCsv = () => {
    downloadCsv(
      'saldos-por-evento.csv',
      ['Evento', 'Produtora', 'Ingressos vendidos', 'Entradas liquidadas (R$)', 'A receber (R$)', 'Despesas pagas (R$)', 'Saldo operacional (R$)'],
      perEvent.map(r => [
        r.title,
        r.producer,
        r.sales,
        (r.entriesCents / 100).toFixed(2).replace('.', ','),
        (r.pendingCents / 100).toFixed(2).replace('.', ','),
        (r.expensesCents / 100).toFixed(2).replace('.', ','),
        ((r.entriesCents - r.expensesCents) / 100).toFixed(2).replace('.', ','),
      ]),
    )
    notify('Relatório de saldos por evento exportado em CSV.')
  }

  return (
    <section className="growth-page">
      <div className="growth-intro growth-actions">
        <div>
          <p className="eyebrow">FINANCEIRO · {producerName.toUpperCase()}</p>
          <h2>Saldos & Carteira</h2>
          <p>Saldo disponível real para repasse, valores pendentes e desempenho financeiro por evento.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn secondary" disabled={!perEvent.length} onClick={exportCsv}><Download size={16} /> CSV</button>
          <button type="button" data-perm="create" className="btn primary" onClick={onRequestPayout}><Banknote size={16} /> Solicitar repasse</button>
        </div>
      </div>

      <div className="growth-kpis">
        <Kpi label="Saldo disponível" value={balance ? money(balance.balanceCents) : '...'} sub="Disponível para saque imediato" icon={WalletCards} />
        <Kpi label="Entradas liquidadas" value={balance ? money(balance.entriesCents) : '...'} sub="Vendas web + PDV confirmadas" icon={CheckCircle2} />
        <Kpi label="Repasses pendentes" value={balance ? money(balance.pendingCents) : '...'} sub="Solicitados / aprovados aguardando TED/Pix" icon={Clock3} />
        <Kpi label="Repasses pagos" value={balance ? money(balance.exitsCents) : '...'} sub="Total transferido para contas bancárias" icon={Landmark} />
      </div>

      <article className="growth-panel">
        <div className="list-toolbar">
          <div className="panel-head">
            <div><h3>Saldos por evento</h3><p>{loading ? 'Carregando...' : `${perEvent.length} evento(s)`}</p></div>
          </div>
          <div className="page-actions">
            <label className="search-inline"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar evento ou produtora" /></label>
            {onNavigate && <button type="button" className="btn secondary" onClick={() => onNavigate('finance-statement')}>Ver extrato completo</button>}
          </div>
        </div>

        {!loading && !perEvent.length ? (
          <Empty icon={WalletCards} title="Nenhum evento com movimentação" text="Assim que vendas ou despesas forem registradas, os saldos aparecem aqui." />
        ) : (
          <div className="table-scroll">
            <table className="growth-table">
              <thead>
                <tr><th>Evento</th><th>Vendidos</th><th>Entradas liquidadas</th><th>A receber</th><th>Despesas pagas</th><th>Saldo líquido</th><th>Ações</th></tr>
              </thead>
              <tbody>
                {perEvent.map(r => (
                  <tr key={r.eventId}>
                    <td><strong>{r.title}</strong><small className="phase13-cell-sub">{r.producer}</small></td>
                    <td>{r.sales.toLocaleString('pt-BR')}</td>
                    <td><strong>{money(r.entriesCents)}</strong></td>
                    <td>{money(r.pendingCents)}</td>
                    <td>{money(r.expensesCents)}</td>
                    <td><strong>{money(r.entriesCents - r.expensesCents)}</strong></td>
                    <td>
                      <button type="button" data-perm="create" className="icon-action" onClick={onRequestPayout}>Sacar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>
    </section>
  )
}
