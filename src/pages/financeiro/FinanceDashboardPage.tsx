import { useEffect, useState } from 'react'
import { ArrowRight, Banknote, Building, CheckCircle2, Clock3, Landmark, Receipt, Scale, WalletCards } from 'lucide-react'
import type { EventItem } from '../../data/events'
import {
  getBalance, getBankAccounts, getExpenses, getFinanceTransactions, getPayouts,
  type BankAccountRow, type Expense, type FinanceBalance, type FinanceTransactionRow, type Payout,
} from '../../services/api'
import { Empty, Kpi, money } from '../marketing/shared'

type Props = {
  onRequestPayout: () => void
  events: EventItem[]
  producerId?: number | null
  producerName?: string
  notify: (message: string) => void
  onNavigate?: (page: any) => void
}

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('pt-BR')

export default function FinanceDashboardPage({ producerId = null, producerName = 'Todas as produtoras', notify, onNavigate, onRequestPayout }: Props) {
  const pid = producerId ?? undefined
  const [balance, setBalance] = useState<FinanceBalance | null>(null)
  const [payouts, setPayouts] = useState<Payout[]>([])
  const [txs, setTxs] = useState<FinanceTransactionRow[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [accounts, setAccounts] = useState<BankAccountRow[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    setLoading(true)
    Promise.all([
      getBalance(pid),
      getPayouts(pid),
      getFinanceTransactions(pid),
      getExpenses(pid),
      getBankAccounts(pid),
    ])
      .then(([b, p, t, e, a]) => {
        if (!active) return
        setBalance(b); setPayouts(p); setTxs(t); setExpenses(e); setAccounts(a)
      })
      .catch(err => { if (active) notify(err instanceof Error ? err.message : 'Erro ao carregar dashboard financeiro.') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [producerId])

  const openExpenses = expenses.filter(e => e.status === 'pendente')
  const openExpensesTotal = openExpenses.reduce((s, e) => s + e.amountCents, 0)
  const activeAccounts = accounts.filter(a => a.status === 'ativa')
  const primaryAccount = activeAccounts.find(a => a.isPrimary) ?? activeAccounts[0]

  return (
    <section className="growth-page">
      <div className="growth-intro growth-actions">
        <div>
          <p className="eyebrow">FINANCEIRO · {producerName.toUpperCase()}</p>
          <h2>Dashboard Financeiro</h2>
          <p>Visão consolidada em tempo real de saldo disponível, repasses, contas a pagar e últimos lançamentos.</p>
        </div>
        <div className="page-actions">
          {onNavigate && <button type="button" className="btn secondary" onClick={() => onNavigate('finance-reconciliation')}><Scale size={16} /> Conciliação</button>}
          <button type="button" data-perm="create" className="btn primary" onClick={onRequestPayout}><Banknote size={16} /> Solicitar repasse</button>
        </div>
      </div>

      <div className="growth-kpis">
        <Kpi label="Saldo disponível" value={balance ? money(balance.balanceCents) : '...'} sub="Disponível para saque" icon={WalletCards} />
        <Kpi label="Entradas liquidadas" value={balance ? money(balance.entriesCents) : '...'} sub="Vendas web + PDV" icon={CheckCircle2} />
        <Kpi label="Repasses pendentes" value={balance ? money(balance.pendingCents) : '...'} sub={`${payouts.filter(p => p.status === 'solicitado' || p.status === 'aprovado').length} pedido(s) em aberto`} icon={Clock3} />
        <Kpi label="Contas a pagar" value={money(openExpensesTotal)} sub={`${openExpenses.length} despesa(s) em aberto`} icon={Receipt} />
      </div>

      <div className="pos-overview-grid">
        <article className="growth-panel">
          <div className="panel-head">
            <div><h3>Últimos lançamentos</h3><p>{loading ? 'Carregando...' : `${txs.length} lançamento(s) no histórico`}</p></div>
            {onNavigate && <button type="button" className="btn secondary" onClick={() => onNavigate('finance-statement')}>Ver extrato <ArrowRight size={14} /></button>}
          </div>
          {!loading && !txs.length ? (
            <Empty icon={Receipt} title="Sem movimentações" text="Os lançamentos de vendas, repasses e despesas aparecem aqui." />
          ) : (
            <div className="table-scroll">
              <table className="growth-table">
                <thead><tr><th>Data</th><th>Descrição</th><th>Status</th><th>Valor</th></tr></thead>
                <tbody>
                  {txs.slice(0, 6).map(t => (
                    <tr key={t.id}>
                      <td>{fmtDate(t.occurredAt)}</td>
                      <td><strong>{t.description}</strong><small className="phase13-cell-sub">{t.event?.title ?? t.category}</small></td>
                      <td><span className={`status-badge ${t.status === 'liquidado' ? 'green' : t.status === 'pendente' ? 'orange' : 'gray'}`}>{t.status}</span></td>
                      <td><strong className={t.type === 'entrada' ? 'rec-in' : 'rec-out'}>{t.type === 'entrada' ? '+' : '−'} {money(t.amountCents)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </article>

        <article className="growth-panel">
          <div className="panel-head">
            <div><h3>Repasses & Conta principal</h3><p>{activeAccounts.length} conta(s) bancária(s) ativa(s)</p></div>
            {onNavigate && <button type="button" className="btn secondary" onClick={() => onNavigate('finance-payouts')}>Repasses <ArrowRight size={14} /></button>}
          </div>
          <div style={{ display: 'grid', gap: 12 }}>
            <div className="info-panel" style={{ margin: 0 }}>
              <strong style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Building size={16} /> Conta principal</strong>
              <p style={{ margin: '6px 0 0' }}>
                {primaryAccount
                  ? `${primaryAccount.bankName} · ag ${primaryAccount.agency} · cc ${primaryAccount.accountNumber}`
                  : 'Nenhuma conta ativa cadastrada.'}
              </p>
              {onNavigate && <button type="button" className="icon-action" style={{ marginTop: 8 }} onClick={() => onNavigate('finance-bank-accounts')}><Landmark size={14} /> Gerenciar contas</button>}
            </div>
            {payouts.slice(0, 4).map(p => (
              <div key={p.id} className="pos-term-line">
                <div><strong>{p.code}</strong><small>{fmtDate(p.requestedAt)} · {p.bankAccount || '—'}</small></div>
                <div style={{ textAlign: 'right' }}>
                  <strong>{money(p.amountCents)}</strong>
                  <div><span className={`status-badge ${p.status === 'pago' ? 'green' : p.status === 'rejeitado' || p.status === 'cancelado' ? 'gray' : 'orange'}`}>{p.status}</span></div>
                </div>
              </div>
            ))}
            {!loading && !payouts.length && <p className="modal-hint">Nenhum repasse solicitado ainda.</p>}
          </div>
        </article>
      </div>
    </section>
  )
}
