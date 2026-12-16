import { useEffect, useMemo, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, Download, Landmark, TrendingUp } from 'lucide-react'
import type { EventItem } from '../../data/events'
import { getExpenses, getFinanceTransactions, type Expense, type FinanceTransactionRow } from '../../services/api'
import { downloadCsv, Empty, Kpi, money } from '../marketing/shared'

type Props = {
  events: EventItem[]
  producerId?: number | null
  producerName?: string
  notify: (message: string) => void
  onNavigate?: (page: any) => void
}

type MonthBucket = { month: string; label: string; receita: number; despesa: number; repasse: number }

const MONTHS_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
const monthLabel = (ym: string) => {
  const [y, m] = ym.split('-')
  return `${MONTHS_PT[Number(m) - 1] || m}/${y.slice(2)}`
}

export default function FinanceCashFlowPage({ events, producerId = null, producerName = 'Todas as produtoras', notify }: Props) {
  const pid = producerId ?? undefined
  const [txs, setTxs] = useState<FinanceTransactionRow[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [loading, setLoading] = useState(true)
  const [eventFilter, setEventFilter] = useState('')
  const [monthsLimit, setMonthsLimit] = useState<number>(6)

  useEffect(() => {
    let active = true
    setLoading(true)
    setEventFilter('')
    Promise.all([getFinanceTransactions(pid), getExpenses(pid)])
      .then(([t, e]) => { if (active) { setTxs(t); setExpenses(e) } })
      .catch(err => { if (active) notify(err instanceof Error ? err.message : 'Erro ao carregar fluxo de caixa.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [producerId])

  const buckets = useMemo(() => {
    const map = new Map<string, MonthBucket>()
    const ensure = (ym: string) => {
      let b = map.get(ym)
      if (!b) { b = { month: ym, label: monthLabel(ym), receita: 0, despesa: 0, repasse: 0 }; map.set(ym, b) }
      return b
    }

    for (const t of txs) {
      if (t.status === 'cancelado') continue
      if (eventFilter && String(t.eventId ?? '') !== eventFilter) continue
      const ym = t.occurredAt.slice(0, 7)
      const b = ensure(ym)
      if (t.type === 'entrada') b.receita += t.amountCents
      else if (t.type === 'saida') b.repasse += t.amountCents
      else if (t.type === 'despesa') b.despesa += t.amountCents
    }
    // Inclui despesas pendentes futuras pela data de vencimento (projeção real)
    for (const e of expenses) {
      if (e.status !== 'pendente') continue
      if (eventFilter && String(e.eventId ?? '') !== eventFilter) continue
      const ym = e.dueDate.slice(0, 7)
      ensure(ym).despesa += e.amountCents
    }
    return [...map.values()].sort((a, b) => a.month.localeCompare(b.month)).slice(-monthsLimit)
  }, [txs, expenses, eventFilter, monthsLimit])

  const totalIn = buckets.reduce((s, b) => s + b.receita, 0)
  const totalExp = buckets.reduce((s, b) => s + b.despesa, 0)
  const totalOut = buckets.reduce((s, b) => s + b.repasse, 0)
  const totalNet = totalIn - totalExp - totalOut

  const exportCsv = () => {
    downloadCsv(
      'fluxo-de-caixa.csv',
      ['Mês', 'Receitas (R$)', 'Despesas (R$)', 'Repasses (R$)', 'Saldo Líquido (R$)'],
      buckets.map(b => [
        b.label,
        (b.receita / 100).toFixed(2).replace('.', ','),
        (b.despesa / 100).toFixed(2).replace('.', ','),
        (b.repasse / 100).toFixed(2).replace('.', ','),
        ((b.receita - b.despesa - b.repasse) / 100).toFixed(2).replace('.', ','),
      ]),
    )
    notify('Fluxo de caixa exportado em CSV.')
  }

  return (
    <section className="growth-page">
      <div className="growth-intro growth-actions">
        <div>
          <p className="eyebrow">FINANCEIRO · {producerName.toUpperCase()}</p>
          <h2>Fluxo de Caixa Consolidado (DFC)</h2>
          <p>Receitas realizadas, despesas (pagas e a vencer) e repasses consolidados por mês.</p>
        </div>
        <div className="page-actions">
          <select className="toolbar-select" value={monthsLimit} onChange={e => setMonthsLimit(Number(e.target.value))}>
            <option value={3}>Últimos 3 meses</option>
            <option value={6}>Últimos 6 meses</option>
            <option value={12}>Últimos 12 meses</option>
          </select>
          <select className="toolbar-select" value={eventFilter} onChange={e => setEventFilter(e.target.value)}>
            <option value="">Todos os eventos</option>
            {events.map(ev => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
          </select>
          <button type="button" className="btn secondary" disabled={!buckets.length} onClick={exportCsv}><Download size={16} /> Exportar CSV</button>
        </div>
      </div>

      <div className="growth-kpis">
        <Kpi label="Entradas no período" value={money(totalIn)} sub="Vendas web + PDV" icon={ArrowDownLeft} />
        <Kpi label="Despesas (pagas + a pagar)" value={money(totalExp)} sub="Custos operacionais e fornecedores" icon={ArrowUpRight} />
        <Kpi label="Repasses" value={money(totalOut)} sub="Transferências solicitadas e pagas" icon={Landmark} />
        <Kpi label="Geração líquida" value={money(totalNet)} sub="Entradas − despesas − repasses" icon={TrendingUp} />
      </div>

      <article className="growth-panel">
        <div className="panel-head">
          <div><h3>Evolução mensal</h3><p>{loading ? 'Carregando...' : `${buckets.length} competência(s)`}</p></div>
        </div>
        {!loading && !buckets.length ? (
          <Empty icon={TrendingUp} title="Sem movimentações no período" text="Registre vendas, despesas ou repasses para acompanhar o fluxo de caixa mensal." />
        ) : (
          <div className="table-scroll">
            <table className="growth-table">
              <thead>
                <tr><th>Competência</th><th>Entradas</th><th>Despesas</th><th>Repasses</th><th>Resultado do mês</th></tr>
              </thead>
              <tbody>
                {buckets.map(b => {
                  const net = b.receita - b.despesa - b.repasse
                  return (
                    <tr key={b.month}>
                      <td><strong>{b.label}</strong></td>
                      <td className="rec-in">{money(b.receita)}</td>
                      <td className="rec-out">{money(b.despesa)}</td>
                      <td>{money(b.repasse)}</td>
                      <td><strong className={net >= 0 ? 'rec-in' : 'rec-out'}>{money(net)}</strong></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </article>
    </section>
  )
}
