import { useEffect, useState, type FormEvent } from 'react'
import { Banknote } from 'lucide-react'
import Modal from '../ui/Modal'
import { createPayout, getBalance, getBankAccounts, type BankAccountRow, type FinanceBalance } from '../../services/api'
import { parseBrlToCents } from '../../utils/format'

const money = (cents: number) => (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const toCents = (v: string) => parseBrlToCents(v)

type Props = {
  open: boolean
  onClose: () => void
  /** Produtora do repasse; null quando o admin está em "Todas as produtoras". */
  producerId: number | null
  producerName: string
  notify: (m: string) => void
  onDone?: () => void
}

/** Pedido de repasse real: confere o saldo disponível na API (que já desconta repasses pendentes). */
export default function PayoutRequestModal({ open, onClose, producerId, producerName, notify, onDone }: Props) {
  const [balance, setBalance] = useState<FinanceBalance | null>(null)
  const [loadError, setLoadError] = useState('')
  const [form, setForm] = useState({ amount: '', bankAccount: '', accountId: '', notes: '' })
  const [accounts, setAccounts] = useState<BankAccountRow[]>([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open || !producerId) return
    let active = true
    setBalance(null)
    setLoadError('')
    setForm({ amount: '', bankAccount: '', accountId: '', notes: '' })
    getBalance(producerId)
      .then(b => { if (active) setBalance(b) })
      .catch(e => { if (active) { setLoadError(e.message || 'Erro ao carregar saldo.'); notify(e.message) } })
    // Contas cadastradas: a principal já vem escolhida.
    getBankAccounts(producerId).then(list => {
      if (!active) return
      const activeList = list.filter(a => a.status === 'ativa')
      setAccounts(activeList)
      const primary = activeList.find(a => a.isPrimary) ?? activeList[0]
      if (primary) setForm(f => ({ ...f, accountId: String(primary.id) }))
    }).catch(() => { if (active) setAccounts([]) })
    return () => { active = false }
  }, [open, producerId])

  const cents = toCents(form.amount || '0')
  const validCents = Number.isFinite(cents) && cents > 0
  const over = !!balance && validCents && cents > balance.balanceCents
  const hasBank = Boolean(form.accountId || form.bankAccount.trim().length >= 3)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!producerId || !validCents || over || !hasBank) return
    setBusy(true)
    try {
      const p = await createPayout({ amountCents: cents, ...(form.accountId ? { bankAccountId: Number(form.accountId) } : { bankAccount: form.bankAccount.trim() }), notes: form.notes || undefined, producerId })
      notify(`Repasse ${p.code} de ${money(cents)} solicitado. Aguarda aprovação da plataforma.`)
      onClose(); onDone?.()
    } catch (err: any) { notify(err.message) } finally { setBusy(false) }
  }

  return (
    <Modal open={open} onClose={onClose} title="Solicitar repasse" description={`Transferência do saldo disponível de ${producerName} para a conta bancária.`} icon={Banknote}
      footer={producerId ? <><button className="btn secondary" onClick={onClose}>Cancelar</button><button className="btn primary" form="payout-req" type="submit" disabled={busy || !balance || !validCents || over || !hasBank}>{busy ? 'Enviando...' : 'Solicitar repasse'}</button></> : <button className="btn secondary" onClick={onClose}>Fechar</button>}>
      {!producerId ? (
        <p className="modal-hint">Escolha uma produtora no seletor do topo para solicitar o repasse dela.</p>
      ) : (
        <form id="payout-req" className="modal-form-grid two" onSubmit={submit}>
          <div className="payout-balance wide">
            <div><span>Disponível</span><strong>{balance ? money(balance.balanceCents) : '...'}</strong></div>
            <div><span>Repasses pendentes</span><strong>{balance ? money(balance.pendingCents) : '...'}</strong></div>
            <div><span>Entradas liquidadas</span><strong>{balance ? money(balance.entriesCents) : '...'}</strong></div>
          </div>
          {loadError && <p className="modal-hint wide" style={{ color: 'var(--ds-danger)' }}>{loadError}</p>}
          <label>Valor (R$)
            <input required inputMode="decimal" placeholder="0,00" value={form.amount} aria-invalid={over} onChange={e => setForm({ ...form, amount: e.target.value })} />
            {over && <small className="field-hint" style={{ color: 'var(--ds-danger)' }}>Acima do saldo disponível.</small>}
          </label>
          {accounts.length ? (
            <label>Conta de destino<select value={form.accountId} onChange={e => setForm({ ...form, accountId: e.target.value })}>{accounts.map(a => <option key={a.id} value={a.id}>{a.bankName} · ag {a.agency} · cc {a.accountNumber}{a.isPrimary ? ' (principal)' : ''}</option>)}</select></label>
          ) : (
            <label>Conta de destino<input required minLength={3} placeholder="Banco, agência e conta" value={form.bankAccount} onChange={e => setForm({ ...form, bankAccount: e.target.value })} />
              <small className="field-hint">Dica: cadastre a conta em Financeiro &gt; Contas bancárias.</small></label>
          )}
          {balance && balance.balanceCents > 0 && <button type="button" className="btn secondary wide" onClick={() => setForm({ ...form, amount: (balance.balanceCents / 100).toFixed(2).replace('.', ',') })}>Usar saldo total ({money(balance.balanceCents)})</button>}
          <label className="wide">Observação<textarea rows={2} maxLength={500} value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} /></label>
        </form>
      )}
    </Modal>
  )
}
