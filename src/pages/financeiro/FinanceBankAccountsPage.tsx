import { useEffect, useState, type FormEvent } from 'react'
import { Banknote, Landmark, Pencil, Plus, Power, Star, Trash2 } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import { createBankAccount, deleteBankAccount, getBankAccounts, setPrimaryBankAccount, updateBankAccount, type BankAccountRow } from '../../services/api'
import { Empty, Kpi } from '../marketing/shared'

type Props = { producerId: number | null; producerName: string; isPlatform: boolean; notify: (m: string) => void; onRequestPayout: () => void }

const TYPE: Record<BankAccountRow['accountType'], string> = { corrente: 'Conta corrente', poupanca: 'Poupança', pagamento: 'Conta de pagamento' }
const PIX: Record<string, string> = { cpf: 'CPF', cnpj: 'CNPJ', email: 'E-mail', telefone: 'Telefone', aleatoria: 'Chave aleatória' }
// Bancos mais comuns: o código preenche o nome (e vice-versa); outros bancos são digitados.
const BANKS: [string, string][] = [['001', 'Banco do Brasil'], ['033', 'Santander'], ['104', 'Caixa Econômica Federal'], ['237', 'Bradesco'], ['341', 'Itaú Unibanco'], ['260', 'Nubank'], ['077', 'Banco Inter'], ['336', 'C6 Bank'], ['748', 'Sicredi'], ['756', 'Sicoob'], ['290', 'PagBank'], ['323', 'Mercado Pago']]
const digits = (s: string) => s.replace(/\D/g, '')
export function formatDoc(doc: string) {
  const d = digits(doc)
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return doc
}
const blank = { bankCode: '', bankName: '', accountType: 'corrente' as BankAccountRow['accountType'], agency: '', accountNumber: '', holderName: '', holderDocument: '', pixType: '', pixKey: '', isPrimary: false }

export default function FinanceBankAccountsPage({ producerId, producerName, isPlatform, notify, onRequestPayout }: Props) {
  const pid = producerId ?? undefined
  const [rows, setRows] = useState<BankAccountRow[]>([])
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState<null | 'new' | BankAccountRow>(null)
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)

  const load = () => getBankAccounts(pid).then(setRows).catch(e => notify(e.message)).finally(() => setLoading(false))
  useEffect(() => {
    let active = true
    setLoading(true)
    getBankAccounts(pid).then(d => { if (active) setRows(d) }).catch(e => { if (active) notify(e.message) }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [producerId])
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try { await fn(); notify(ok); await load(); return true } catch (e: any) { notify(e.message); return false } finally { setBusy(false) }
  }

  const openForm = (a: 'new' | BankAccountRow) => {
    setForm(a === 'new' ? blank : { bankCode: a.bankCode, bankName: a.bankName, accountType: a.accountType, agency: a.agency, accountNumber: a.accountNumber, holderName: a.holderName, holderDocument: formatDoc(a.holderDocument), pixType: a.pixType ?? '', pixKey: a.pixKey ?? '', isPrimary: a.isPrimary })
    setModal(a)
  }
  const setCode = (code: string) => {
    const found = BANKS.find(([c]) => c === code)
    setForm(f => ({ ...f, bankCode: code, bankName: found ? found[1] : f.bankName }))
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (![11, 14].includes(digits(form.holderDocument).length)) return notify('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos).')
    const body = { bankCode: form.bankCode.padStart(3, '0'), bankName: form.bankName, accountType: form.accountType, agency: form.agency, accountNumber: form.accountNumber, holderName: form.holderName, holderDocument: form.holderDocument, pixType: form.pixType && form.pixKey ? form.pixType : null, pixKey: form.pixType && form.pixKey ? form.pixKey : null }
    const done = modal === 'new'
      ? await run(() => createBankAccount({ ...body, isPrimary: form.isPrimary, producerId: pid }), 'Conta bancária cadastrada.')
      : modal && await run(() => updateBankAccount(modal.id, body), 'Conta bancária atualizada.')
    if (done) setModal(null)
  }

  const active = rows.filter(r => r.status === 'ativa')
  const primary = rows.find(r => r.isPrimary)
  const noScope = isPlatform && !producerId

  return (
    <section className="growth-page">
      <div className="growth-intro growth-actions">
        <div><p className="eyebrow">FINANCEIRO · {producerName.toUpperCase()}</p><h2>Contas bancárias</h2><p>Contas que recebem os repasses. A conta principal vem selecionada no pedido de repasse.</p></div>
        <div className="page-actions">
          <button data-perm="create" className="btn secondary" disabled={!active.length} onClick={onRequestPayout}><Banknote size={16} /> Solicitar repasse</button>
          <button data-perm="create" className="btn primary" disabled={noScope} title={noScope ? 'Escolha uma produtora no topo' : ''} onClick={() => openForm('new')}><Plus size={16} /> Nova conta</button>
        </div>
      </div>

      <div className="growth-kpis">
        <Kpi label="Contas ativas" value={String(active.length)} sub={`${rows.length - active.length} inativa(s)`} icon={Landmark} />
        <Kpi label="Conta principal" value={primary ? primary.bankName : '—'} sub={primary ? `ag ${primary.agency} · cc ${primary.accountNumber}` : 'Cadastre uma conta'} icon={Star} />
        <Kpi label="Chaves Pix" value={String(rows.filter(r => r.pixKey).length)} sub="Contas com Pix informado" icon={Banknote} />
      </div>

      {noScope && <p className="modal-hint">Mostrando as contas de todas as produtoras. Para cadastrar, escolha uma produtora no seletor do topo.</p>}

      {!loading && !rows.length ? (
        <article className="growth-panel"><Empty icon={Landmark} title="Nenhuma conta cadastrada" text="Cadastre a conta da produtora para receber os repasses. A primeira conta vira a principal.">{!noScope && <button data-perm="create" className="btn primary" onClick={() => openForm('new')}><Plus size={16} /> Nova conta</button>}</Empty></article>
      ) : (
        <div className="bank-grid">{rows.map(a => (
          <article key={a.id} className={`bank-card ${a.status} ${a.isPrimary ? 'primary' : ''}`}>
            <header>
              <span className="bank-code">{a.bankCode}</span>
              <div><strong>{a.bankName}</strong><small>{TYPE[a.accountType]}{isPlatform && a.producer ? ` · ${a.producer.name}` : ''}</small></div>
              {a.isPrimary ? <span className="status-badge blue"><Star size={11} /> principal</span> : <span className={`status-badge ${a.status === 'ativa' ? 'green' : 'gray'}`}>{a.status}</span>}
            </header>
            <dl>
              <div><dt>Agência</dt><dd>{a.agency}</dd></div><div><dt>Conta</dt><dd>{a.accountNumber}</dd></div>
              <div className="wide"><dt>Titular</dt><dd>{a.holderName}<small>{formatDoc(a.holderDocument)}</small></dd></div>
              <div className="wide"><dt>Pix</dt><dd>{a.pixKey ? <>{a.pixKey}<small>{PIX[a.pixType ?? ''] ?? ''}</small></> : '—'}</dd></div>
            </dl>
            <footer>
              <small>{a._count?.payouts ? `${a._count.payouts} repasse(s)` : 'Sem repasses'}</small>
              <div className="row-actions">
                {!a.isPrimary && a.status === 'ativa' && <button data-perm="edit" className="icon-action" disabled={busy} onClick={() => run(() => setPrimaryBankAccount(a.id), `${a.bankName} agora é a conta principal.`)}><Star size={14} /> Principal</button>}
                <button data-perm="edit" className="icon-action" title="Editar" onClick={() => openForm(a)}><Pencil size={14} /></button>
                {!a.isPrimary && <button data-perm="edit" className="icon-action" title={a.status === 'ativa' ? 'Desativar' : 'Reativar'} disabled={busy} onClick={() => run(() => updateBankAccount(a.id, { status: a.status === 'ativa' ? 'inativa' : 'ativa' }), a.status === 'ativa' ? 'Conta desativada.' : 'Conta reativada.')}><Power size={14} /></button>}
                {!a.isPrimary && !a._count?.payouts && <button data-perm="delete" className="icon-action danger" title="Excluir" disabled={busy} onClick={() => { if (confirm(`Excluir a conta ${a.bankName} ${a.accountNumber}?`)) run(() => deleteBankAccount(a.id), 'Conta excluída.') }}><Trash2 size={14} /></button>}
              </div>
            </footer>
          </article>
        ))}</div>
      )}

      <Modal open={!!modal} onClose={() => setModal(null)} size="lg" icon={Landmark} title={modal === 'new' ? 'Nova conta bancária' : 'Editar conta bancária'} description={producerName}
        footer={<><button className="btn secondary" onClick={() => setModal(null)}>Cancelar</button><button className="btn primary" type="submit" form="bank-form" disabled={busy}>{busy ? 'Salvando...' : 'Salvar'}</button></>}>
        <form id="bank-form" className="modal-form-grid two" onSubmit={submit}>
          <label>Código do banco<input required list="bank-codes" inputMode="numeric" pattern="\d{1,3}" maxLength={3} placeholder="341" value={form.bankCode} onChange={e => setCode(digits(e.target.value))} />
            <datalist id="bank-codes">{BANKS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</datalist></label>
          <label>Banco<input required minLength={2} value={form.bankName} onChange={e => setForm({ ...form, bankName: e.target.value })} /></label>
          <label>Tipo<select value={form.accountType} onChange={e => setForm({ ...form, accountType: e.target.value as BankAccountRow['accountType'] })}>{Object.entries(TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Agência<input required pattern="\d{1,5}(-?[\dXx])?" placeholder="0001" value={form.agency} onChange={e => setForm({ ...form, agency: e.target.value.trim() })} /></label>
          <label>Conta com dígito<input required pattern="\d{1,13}-?[\dXx]" placeholder="12345-6" value={form.accountNumber} onChange={e => setForm({ ...form, accountNumber: e.target.value.trim() })} /></label>
          <label>CPF ou CNPJ do titular<input required value={form.holderDocument} onChange={e => setForm({ ...form, holderDocument: e.target.value })} onBlur={() => setForm(f => ({ ...f, holderDocument: formatDoc(f.holderDocument) }))} /></label>
          <label className="wide">Titular<input required minLength={3} value={form.holderName} onChange={e => setForm({ ...form, holderName: e.target.value })} /></label>
          <label>Tipo da chave Pix<select value={form.pixType} onChange={e => setForm({ ...form, pixType: e.target.value, ...(e.target.value ? {} : { pixKey: '' }) })}><option value="">Sem Pix</option>{Object.entries(PIX).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Chave Pix<input disabled={!form.pixType} value={form.pixKey} onChange={e => setForm({ ...form, pixKey: e.target.value })} /></label>
          {modal === 'new' && rows.some(r => r.status === 'ativa') && <label className="toolbar-check wide"><input type="checkbox" checked={form.isPrimary} onChange={e => setForm({ ...form, isPrimary: e.target.checked })} /> Tornar esta a conta principal</label>}
          <p className="modal-hint wide">O titular deve ser a própria produtora (mesmo CNPJ/CPF do cadastro). Contas de terceiros podem ser recusadas no pagamento do repasse.</p>
        </form>
      </Modal>
    </section>
  )
}
