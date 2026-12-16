import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, CircleSlash, FileUp, Link2, Receipt, RotateCcw, Scale, Search, Sparkles, Trash2, Unlink, Upload } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import { CATEGORY } from '../../components/financeiro/ExpensesBoard'
import type { EventItem } from '../../data/events'
import {
  autoReconcile, deleteStatementLine, expenseFromStatementLine, getBankAccounts, getMatchCandidates, getStatementLines, importStatement, matchStatementLine, setStatementLineStatus,
  type BankAccountRow, type ExpenseCategory, type ImportResult, type MatchCandidate, type StatementLine,
} from '../../services/api'
import { Empty, Kpi, money } from '../marketing/shared'

type Props = { producerId: number | null; producerName: string; events: EventItem[]; notify: (m: string) => void; onNavigate: (page: any) => void }

const br = (iso: string) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'UTC' })
const STATUS: Record<StatementLine['status'], { label: string; tone: string }> = { pendente: { label: 'pendente', tone: 'orange' }, conciliado: { label: 'conciliado', tone: 'green' }, ignorado: { label: 'ignorado', tone: 'gray' } }
const kindLabel = (t: { type: string; category: string; payoutId?: number | null }) => (t.type === 'saida' && t.category === 'repasse' ? 'Repasse' : t.type === 'despesa' ? `Despesa · ${CATEGORY[t.category as ExpenseCategory] ?? t.category}` : t.type)
const MAX_BYTES = 900_000

export default function FinanceReconciliationPage({ producerId, producerName, events, notify, onNavigate }: Props) {
  const pid = producerId ?? undefined
  const [accounts, setAccounts] = useState<BankAccountRow[]>([])
  const [accountId, setAccountId] = useState<number | null>(null)
  const [lines, setLines] = useState<StatementLine[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState<'' | StatementLine['status']>('pendente')
  const [search, setSearch] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [file, setFile] = useState<File | null>(null)
  const [lastImport, setLastImport] = useState<ImportResult | null>(null)
  const [matching, setMatching] = useState<StatementLine | null>(null)
  const [candidates, setCandidates] = useState<MatchCandidate[] | null>(null)
  const [expenseFor, setExpenseFor] = useState<StatementLine | null>(null)
  const [exp, setExp] = useState({ category: 'outros' as ExpenseCategory, supplier: '', description: '', eventId: '' })

  useEffect(() => {
    let active = true
    setLoading(true)
    setLastImport(null)
    getBankAccounts(pid).then(list => {
      if (!active) return
      const activeAccs = list.filter(a => a.status === 'ativa')
      setAccounts(activeAccs)
      setAccountId(cur => (cur && activeAccs.some(a => a.id === cur) ? cur : (activeAccs.find(a => a.isPrimary) ?? activeAccs[0])?.id ?? null))
      if (!activeAccs.length) setLoading(false)
    }).catch(e => { if (active) { notify(e.message); setLoading(false) } })
    return () => { active = false }
  }, [producerId])

  const load = () => { if (!accountId) return Promise.resolve(); return getStatementLines(accountId).then(setLines).catch(e => notify(e.message)).finally(() => setLoading(false)) }
  useEffect(() => {
    let active = true
    setLastImport(null)
    if (!accountId) { setLines([]); return }
    setLoading(true)
    getStatementLines(accountId).then(d => { if (active) setLines(d) }).catch(e => { if (active) notify(e.message) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [accountId])

  const run = async (fn: () => Promise<unknown>, ok: string | ((r: any) => string)) => {
    setBusy(true)
    try { const r = await fn(); notify(typeof ok === 'function' ? ok(r) : ok); await load(); return r ?? true } catch (e: any) { notify(e.message); return false } finally { setBusy(false) }
  }

  const submitImport = async (e: FormEvent) => {
    e.preventDefault()
    if (!file || !accountId) return
    if (file.size > MAX_BYTES) return notify('Arquivo grande demais (máx. ~900 KB). Exporte um período menor.')
    let content: string
    try { content = await readText(file) } catch { return notify('Não foi possível ler o arquivo selecionado.') }
    const r = await run(() => importStatement(accountId, file.name, content), (x: ImportResult) => `${x.imported} linha(s) importada(s), ${x.matched} conciliada(s) automaticamente.`)
    if (r && typeof r === 'object') { setLastImport(r as ImportResult); setFile(null); setImportOpen(false); setFilter('pendente') }
  }
  const openMatch = async (l: StatementLine) => {
    setMatching(l); setCandidates(null)
    try { setCandidates(await getMatchCandidates(l.id)) } catch (e: any) { notify(e.message); setMatching(null) }
  }
  const doMatch = async (c: MatchCandidate) => {
    if (matching && await run(() => matchStatementLine(matching.id, c.id), `Linha conciliada com ${c.code}.`)) setMatching(null)
  }
  const openExpense = (l: StatementLine) => {
    setExp({ category: 'outros', supplier: '', description: l.description.slice(0, 200), eventId: '' })
    setExpenseFor(l)
  }
  const submitExpense = async (e: FormEvent) => {
    e.preventDefault()
    if (expenseFor && await run(() => expenseFromStatementLine(expenseFor.id, { category: exp.category, supplier: exp.supplier, description: exp.description || undefined, eventId: exp.eventId ? Number(exp.eventId) : undefined }), 'Despesa criada e conciliada.')) setExpenseFor(null)
  }

  const q = search.trim().toLowerCase()
  const shown = useMemo(() => lines.filter(l => (!filter || l.status === filter) && (!q || `${l.description} ${l.transaction?.code ?? ''} ${(Math.abs(l.amountCents) / 100).toFixed(2).replace('.', ',')}`.toLowerCase().includes(q))), [lines, filter, q])
  const count = (s: StatementLine['status']) => lines.filter(l => l.status === s).length
  const pendingNet = lines.filter(l => l.status === 'pendente').reduce((a, l) => a + l.amountCents, 0)
  const pct = lines.length ? Math.round(count('conciliado') / Math.max(lines.length - count('ignorado'), 1) * 100) : 0
  const account = accounts.find(a => a.id === accountId)

  return (
    <section className="growth-page">
      <div className="growth-intro growth-actions">
        <div><p className="eyebrow">FINANCEIRO · {producerName.toUpperCase()}</p><h2>Conciliação bancária</h2><p>Importe o extrato da conta (OFX ou CSV). Créditos casam com repasses pagos, débitos com despesas pagas.</p></div>
        <div className="page-actions">
          {accounts.length > 0 && <select className="toolbar-select" value={accountId ?? ''} onChange={e => setAccountId(Number(e.target.value))}>{accounts.map(a => <option key={a.id} value={a.id}>{a.bankName} · cc {a.accountNumber}{a.isPrimary ? ' (principal)' : ''}</option>)}</select>}
          <button data-perm="edit" className="btn secondary" disabled={busy || !accountId || !count('pendente')} onClick={() => run(() => autoReconcile(accountId!), (r: { matched: number }) => r.matched ? `${r.matched} linha(s) conciliada(s).` : 'Nenhuma correspondência exata encontrada.')}><Sparkles size={16} /> Conciliar automático</button>
          <button data-perm="create" className="btn primary" disabled={!accountId} onClick={() => { setFile(null); setImportOpen(true) }}><Upload size={16} /> Importar extrato</button>
        </div>
      </div>

      {!loading && !accounts.length ? (
        <article className="growth-panel"><Empty icon={Scale} title="Cadastre uma conta bancária" text="A conciliação é feita por conta. Cadastre a conta da produtora e depois importe o extrato dela."><button className="btn primary" onClick={() => onNavigate('finance-bank-accounts')}>Ir para Contas bancárias</button></Empty></article>
      ) : <>
        <div className="growth-kpis">
          <Kpi label="Conciliado" value={`${pct}%`} sub={`${count('conciliado')} de ${lines.length - count('ignorado')} linha(s)`} icon={CheckCircle2} />
          <Kpi label="Pendentes" value={String(count('pendente'))} sub={`Saldo das pendentes ${money(pendingNet)}`} icon={Scale} />
          <Kpi label="Ignoradas" value={String(count('ignorado'))} sub="Fora do escopo (tarifas, aportes...)" icon={CircleSlash} />
          <Kpi label="Linhas no extrato" value={String(lines.length)} sub={account ? `${account.bankName} · ag ${account.agency}` : ''} icon={FileUp} />
        </div>

        {lastImport && (
          <div className="rec-import-note">
            <CheckCircle2 size={16} /> Última importação ({lastImport.format.toUpperCase()}): <strong>{lastImport.imported}</strong> nova(s), {lastImport.duplicates} já existente(s), <strong>{lastImport.matched}</strong> conciliada(s) automaticamente.
            {lastImport.errors.length > 0 && <span> {lastImport.errors.length} linha(s) não lida(s): {lastImport.errors.slice(0, 3).join(' ')}</span>}
            <button className="icon-action" onClick={() => setLastImport(null)}>Fechar</button>
          </div>
        )}

        <article className="growth-panel">
          <div className="list-toolbar">
            <div className="panel-head"><div><h3>Extrato</h3><p>{loading ? 'Carregando...' : `${shown.length} de ${lines.length} linha(s)`}</p></div></div>
            <div className="page-actions">
              <label className="search-inline"><Search size={15} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar descrição, valor, lançamento" /></label>
              <div className="seg-filter">{([['pendente', 'Pendentes'], ['conciliado', 'Conciliadas'], ['ignorado', 'Ignoradas'], ['', 'Todas']] as const).map(([k, l]) => <button key={k} className={filter === k ? 'active' : ''} onClick={() => setFilter(k)}>{l}{k ? ` (${count(k)})` : ''}</button>)}</div>
            </div>
          </div>
          {!loading && !lines.length ? (
            <Empty icon={FileUp} title="Nenhum extrato importado" text="Exporte o extrato no internet banking em OFX (recomendado) ou CSV e importe aqui."><button data-perm="create" className="btn primary" onClick={() => setImportOpen(true)}><Upload size={16} /> Importar extrato</button></Empty>
          ) : !shown.length ? <p className="modal-hint">{filter === 'pendente' ? 'Tudo conciliado nesta conta. 🎉' : 'Nenhuma linha com esses filtros.'}</p> : (
            <div className="table-scroll">
              <table className="growth-table">
                <thead><tr><th>Data</th><th>Extrato bancário</th><th>Valor</th><th>Lançamento do sistema</th><th>Status</th><th>Ações</th></tr></thead>
                <tbody>{shown.map(l => {
                  const credit = l.amountCents > 0
                  const diff = l.transaction ? l.transaction.amountCents - Math.abs(l.amountCents) : 0
                  return (
                    <tr key={l.id}>
                      <td>{br(l.postedAt)}</td>
                      <td><span className={`rec-dir ${credit ? 'in' : 'out'}`}>{credit ? <ArrowDownLeft size={13} /> : <ArrowUpRight size={13} />}</span><strong>{l.description}</strong></td>
                      <td><strong className={credit ? 'rec-in' : 'rec-out'}>{credit ? '+' : '−'} {money(Math.abs(l.amountCents))}</strong></td>
                      <td>{l.transaction ? <><strong>{l.transaction.code}</strong><small className="phase13-cell-sub">{kindLabel(l.transaction)} · {br(l.transaction.occurredAt)}{diff ? ` · diferença ${money(diff)}` : ''}</small></> : <span className="modal-hint">{credit ? 'Esperado: repasse pago' : 'Esperado: despesa paga'}</span>}</td>
                      <td><span className={`status-badge ${STATUS[l.status].tone}`}>{STATUS[l.status].label}</span></td>
                      <td><div className="row-actions">
                        {l.status === 'pendente' && <button data-perm="edit" className="icon-action" disabled={busy} onClick={() => openMatch(l)}><Link2 size={14} /> Conciliar</button>}
                        {l.status === 'pendente' && !credit && <button data-perm="create" className="icon-action" title="Criar despesa a partir desta linha" disabled={busy} onClick={() => openExpense(l)}><Receipt size={14} /></button>}
                        {l.status === 'pendente' && <button data-perm="edit" className="icon-action" title="Ignorar" disabled={busy} onClick={() => run(() => setStatementLineStatus(l.id, 'ignorado'), 'Linha ignorada.')}><CircleSlash size={14} /></button>}
                        {l.status === 'conciliado' && <button data-perm="edit" className="icon-action" title="Desfazer conciliação" disabled={busy} onClick={() => run(() => setStatementLineStatus(l.id, 'pendente'), 'Conciliação desfeita.')}><Unlink size={14} /></button>}
                        {l.status === 'ignorado' && <button data-perm="edit" className="icon-action" title="Voltar para pendente" disabled={busy} onClick={() => run(() => setStatementLineStatus(l.id, 'pendente'), 'Linha de volta às pendentes.')}><RotateCcw size={14} /></button>}
                        {l.status !== 'conciliado' && <button data-perm="delete" className="icon-action danger" title="Excluir linha" disabled={busy} onClick={() => { if (confirm('Excluir esta linha do extrato? Ela volta se o arquivo for importado de novo.')) run(() => deleteStatementLine(l.id), 'Linha excluída.') }}><Trash2 size={14} /></button>}
                      </div></td>
                    </tr>
                  )
                })}</tbody>
              </table>
            </div>
          )}
        </article>
      </>}

      <Modal open={importOpen} onClose={() => setImportOpen(false)} title="Importar extrato" icon={Upload} description={account ? `${account.bankName} · ag ${account.agency} · cc ${account.accountNumber}` : ''}
        footer={<><button className="btn secondary" onClick={() => setImportOpen(false)}>Cancelar</button><button className="btn primary" type="submit" form="import-form" disabled={busy || !file}>{busy ? 'Importando...' : 'Importar'}</button></>}>
        <form id="import-form" className="modal-form-grid" onSubmit={submitImport}>
          <label className="rec-drop">
            <FileUp size={26} />
            <strong>{file ? file.name : 'Escolha o arquivo do extrato'}</strong>
            <small>{file ? `${(file.size / 1024).toFixed(1)} KB` : 'OFX (Money/Quicken) ou CSV com colunas Data, Descrição e Valor'}</small>
            <input type="file" accept=".ofx,.csv,.txt,text/csv" onChange={e => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <p className="modal-hint">Linhas já importadas são reconhecidas e não duplicam. Depois da importação, as linhas com um único lançamento de mesmo valor em até 5 dias são conciliadas sozinhas.</p>
        </form>
      </Modal>

      <Modal open={!!matching} onClose={() => setMatching(null)} size="lg" title="Conciliar linha" icon={Link2}
        description={matching ? `${br(matching.postedAt)} · ${matching.description} · ${matching.amountCents > 0 ? '+' : '−'} ${money(Math.abs(matching.amountCents))}` : ''}
        footer={<button className="btn secondary" onClick={() => setMatching(null)}>Fechar</button>}>
        {candidates === null ? <p className="modal-hint">Buscando lançamentos...</p> : !candidates.length ? (
          <div className="rec-empty-cands">
            <p className="modal-hint">{matching && matching.amountCents > 0 ? 'Nenhum repasse pago' : 'Nenhuma despesa paga'} sem conciliação em 45 dias ao redor desta data.</p>
            {matching && matching.amountCents < 0 && <button data-perm="create" className="btn primary" onClick={() => { const l = matching; setMatching(null); openExpense(l) }}><Receipt size={16} /> Criar despesa com esta linha</button>}
          </div>
        ) : (
          <div className="rec-cands">{candidates.map(c => (
            <button key={c.id} className={`rec-cand ${c.diffCents === 0 ? 'exact' : ''}`} disabled={busy} onClick={() => doMatch(c)}>
              <div><strong>{c.description}</strong><small>{c.code} · {kindLabel(c)}{c.event ? ` · ${c.event.title}` : ''}</small></div>
              <div className="rec-cand-meta"><strong>{money(c.amountCents)}</strong><small>{br(c.occurredAt)} · {c.diffDays === 0 ? 'mesmo dia' : `${c.diffDays} dia(s)`}{c.diffCents ? ` · dif. ${money(c.diffCents)}` : ' · valor exato'}</small></div>
            </button>
          ))}</div>
        )}
      </Modal>

      <Modal open={!!expenseFor} onClose={() => setExpenseFor(null)} title="Criar despesa do extrato" icon={Receipt}
        description={expenseFor ? `${br(expenseFor.postedAt)} · ${money(Math.abs(expenseFor.amountCents))} — fica registrada como paga nessa data e já conciliada.` : ''}
        footer={<><button className="btn secondary" onClick={() => setExpenseFor(null)}>Cancelar</button><button className="btn primary" type="submit" form="rec-exp" disabled={busy}>{busy ? 'Salvando...' : 'Criar e conciliar'}</button></>}>
        <form id="rec-exp" className="modal-form-grid two" onSubmit={submitExpense}>
          <label className="wide">Descrição<input required minLength={2} maxLength={200} value={exp.description} onChange={e => setExp({ ...exp, description: e.target.value })} /></label>
          <label>Fornecedor<input required minLength={2} value={exp.supplier} onChange={e => setExp({ ...exp, supplier: e.target.value })} /></label>
          <label>Categoria<select value={exp.category} onChange={e => setExp({ ...exp, category: e.target.value as ExpenseCategory })}>{Object.entries(CATEGORY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label className="wide">Evento<select value={exp.eventId} onChange={e => setExp({ ...exp, eventId: e.target.value })}><option value="">Custo geral da produtora</option>{events.map(ev => <option key={ev.id} value={ev.id}>{ev.title}</option>)}</select></label>
        </form>
      </Modal>
    </section>
  )
}

/** Lê o arquivo como texto; extratos de bancos brasileiros costumam vir em Latin-1, então cai para ele se o UTF-8 falhar. */
async function readText(file: File) {
  const buf = await file.arrayBuffer()
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { return new TextDecoder('windows-1252').decode(buf) }
}
