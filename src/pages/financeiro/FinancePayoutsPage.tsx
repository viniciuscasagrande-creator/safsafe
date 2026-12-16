import { useEffect, useState } from 'react'
import { Banknote, CheckCircle2, Clock3, Download, Landmark, Search, WalletCards, XCircle } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import { getBalance, getPayouts, setPayoutStatus, type FinanceBalance, type Payout } from '../../services/api'
import { downloadCsv, Empty, Kpi, money } from '../marketing/shared'

type Props = {
  notify: (m: string) => void
  producerId: number | null
  producerName: string
  /** Admin da plataforma: aprova, paga e recusa. A produtora só cancela pedidos ainda não aprovados. */
  isPlatform: boolean
  onRequestPayout: () => void
  /** Muda quando um repasse é solicitado fora da tela, para recarregar. */
  refreshKey?: number
}

const STATUS: Record<Payout['status'], { label: string; tone: string }> = {
  solicitado: { label: 'solicitado', tone: 'orange' }, aprovado: { label: 'aprovado', tone: 'blue' }, pago: { label: 'pago', tone: 'green' },
  rejeitado: { label: 'recusado', tone: 'red' }, cancelado: { label: 'cancelado', tone: 'gray' },
}
const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—')

export default function FinancePayoutsPage({ notify, producerId, producerName, isPlatform, onRequestPayout, refreshKey }: Props) {
  const pid = producerId ?? undefined
  const [rows, setRows] = useState<Payout[]>([])
  const [balance, setBalance] = useState<FinanceBalance | null>(null)
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState<'' | Payout['status']>('')
  const [search, setSearch] = useState('')
  const [acting, setActing] = useState<{ payout: Payout; status: Payout['status'] } | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () => Promise.all([getPayouts(pid), getBalance(pid)]).then(([p, b]) => { setRows(p); setBalance(b) }).catch(e => notify(e.message)).finally(() => setLoading(false))
  useEffect(() => {
    let active = true
    setLoading(true)
    Promise.all([getPayouts(pid), getBalance(pid)])
      .then(([p, b]) => { if (active) { setRows(p); setBalance(b) } })
      .catch(e => { if (active) notify(e.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [producerId, refreshKey])

  const confirmAction = async () => {
    if (!acting) return
    setBusy(true)
    try { await setPayoutStatus(acting.payout.id, acting.status, note || undefined); notify(`Repasse ${acting.payout.code}: ${STATUS[acting.status].label}.`); setActing(null); load() }
    catch (e: any) { notify(e.message) } finally { setBusy(false) }
  }
  const ask = (payout: Payout, status: Payout['status']) => { setNote(''); setActing({ payout, status }) }

  const q = search.trim().toLowerCase()
  const shown = rows.filter(r => (!filter || r.status === filter) && (!q || `${r.code} ${r.producer?.name ?? ''} ${r.bankAccount ?? ''}`.toLowerCase().includes(q)))
  const sumOf = (s: Payout['status'][]) => rows.filter(r => s.includes(r.status)).reduce((a, r) => a + r.amountCents, 0)
  const exportCsv = () => downloadCsv('repasses.csv', ['Código', 'Produtora', 'Valor', 'Status', 'Solicitado', 'Pago', 'Conta'], shown.map(r => [r.code, r.producer?.name ?? '', (r.amountCents / 100).toFixed(2), STATUS[r.status].label, date(r.requestedAt), date(r.paidAt), r.bankAccount ?? '']))

  const actionText: Record<string, string> = { aprovado: 'Aprovar', pago: 'Marcar como pago', rejeitado: 'Recusar', cancelado: 'Cancelar pedido' }

  return (
    <section className="growth-page">
      <div className="growth-intro growth-actions">
        <div><p className="eyebrow">FINANCEIRO · {producerName.toUpperCase()}</p><h2>Repasses</h2><p>Transferências do saldo para a conta da produtora. Pedido → aprovação da plataforma → pagamento.</p></div>
        <div className="page-actions"><button data-perm="create" className="btn primary" onClick={onRequestPayout}><Banknote size={16} /> Solicitar repasse</button></div>
      </div>

      <div className="growth-kpis">
        <Kpi label="Saldo disponível" value={balance ? money(balance.balanceCents) : '...'} sub="Já descontados os repasses pendentes" icon={WalletCards} />
        <Kpi label="Aguardando" value={money(sumOf(['solicitado', 'aprovado']))} sub={`${rows.filter(r => r.status === 'solicitado' || r.status === 'aprovado').length} repasse(s)`} icon={Clock3} />
        <Kpi label="Pagos" value={money(sumOf(['pago']))} sub={`${rows.filter(r => r.status === 'pago').length} repasse(s)`} icon={CheckCircle2} />
        <Kpi label="Entradas liquidadas" value={balance ? money(balance.entriesCents) : '...'} sub="Vendas e recebimentos" icon={Landmark} />
      </div>

      <article className="growth-panel">
        <div className="list-toolbar">
          <div className="panel-head"><div><h3>Histórico de repasses</h3><p>{loading ? 'Carregando...' : `${shown.length} de ${rows.length} repasse(s)`}</p></div></div>
          <div className="page-actions">
            <label className="search-inline"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar código, produtora, conta" /></label>
            <select className="toolbar-select" value={filter} onChange={e => setFilter(e.target.value as typeof filter)}><option value="">Todos os status</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select>
            <button className="btn secondary" disabled={!shown.length} onClick={exportCsv}><Download size={16} /> CSV</button>
          </div>
        </div>
        {!loading && !rows.length ? (
          <Empty icon={Banknote} title="Nenhum repasse ainda" text="Quando houver saldo disponível, solicite o repasse para a conta da produtora."><button data-perm="create" className="btn primary" onClick={onRequestPayout}><Banknote size={16} /> Solicitar repasse</button></Empty>
        ) : !shown.length ? (
          <p className="modal-hint">Nenhum repasse encontrado com esses filtros.</p>
        ) : (
          <div className="table-scroll">
            <table className="growth-table">
              <thead><tr><th>Repasse</th>{isPlatform && <th>Produtora</th>}<th>Valor</th><th>Conta</th><th>Solicitado</th><th>Pago</th><th>Status</th><th>Ações</th></tr></thead>
              <tbody>{shown.map(r => (
                <tr key={r.id}>
                  <td><strong>{r.code}</strong>{r.notes && <small className="phase13-cell-sub">{r.notes}</small>}</td>
                  {isPlatform && <td>{r.producer?.name ?? '—'}</td>}
                  <td><strong>{money(r.amountCents)}</strong></td>
                  <td>{r.bankAccount || '—'}</td>
                  <td>{date(r.requestedAt)}</td>
                  <td>{date(r.paidAt)}</td>
                  <td><span className={`status-badge ${STATUS[r.status].tone}`}>{STATUS[r.status].label}</span></td>
                  <td><div className="row-actions">
                    {isPlatform && r.status === 'solicitado' && <button data-perm="edit" className="icon-action" onClick={() => ask(r, 'aprovado')}>Aprovar</button>}
                    {isPlatform && r.status === 'aprovado' && <button data-perm="edit" className="icon-action" onClick={() => ask(r, 'pago')}>Pagar</button>}
                    {isPlatform && (r.status === 'solicitado' || r.status === 'aprovado') && <button data-perm="edit" className="icon-action danger" title="Recusar" onClick={() => ask(r, 'rejeitado')}><XCircle size={15} /></button>}
                    {!isPlatform && r.status === 'solicitado' && <button data-perm="edit" className="icon-action danger" onClick={() => ask(r, 'cancelado')}>Cancelar</button>}
                  </div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </article>

      <Modal open={!!acting} onClose={() => setActing(null)} title={acting ? `${actionText[acting.status]} ${acting.payout.code}` : ''} icon={Banknote}
        description={acting ? `${money(acting.payout.amountCents)}${acting.payout.producer?.name ? ` · ${acting.payout.producer.name}` : ''}${acting.status === 'pago' ? '. O valor sai do saldo como liquidado.' : acting.status === 'rejeitado' || acting.status === 'cancelado' ? '. O valor volta para o saldo disponível.' : '.'}` : ''}
        footer={<><button className="btn secondary" onClick={() => setActing(null)}>Voltar</button><button className={`btn ${acting?.status === 'rejeitado' || acting?.status === 'cancelado' ? 'danger' : 'primary'}`} disabled={busy} onClick={confirmAction}>{busy ? 'Salvando...' : acting ? actionText[acting.status] : ''}</button></>}>
        <label className="modal-form-grid">Observação (opcional)<textarea rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder={acting?.status === 'rejeitado' ? 'Motivo da recusa' : ''} /></label>
      </Modal>
    </section>
  )
}
