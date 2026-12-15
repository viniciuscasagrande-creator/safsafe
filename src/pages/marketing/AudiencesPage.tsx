import { useEffect, useState } from 'react'
import { Download, GitBranch, Mail, Phone, Plus, RefreshCw, Trash2, Users } from 'lucide-react'
import type { PageKey } from '../../components/layout/ModuleSidebar'
import {
  createAudience, deleteAudience, exportAudience, getAudiences, getSegments, refreshAudience, updateAudience,
  type Audience, type Segment, type SegmentContact,
} from '../../services/api'
import Modal from '../../components/ui/Modal'
import { downloadCsv, Empty, Intro, Kpi, num } from './shared'

type Props = { producerId: number | null; producerName: string; notify: (m: string) => void; onNavigate: (p: PageKey) => void }

const destinations: Record<string, string> = {
  meta: 'Meta Ads (público personalizado)', google: 'Google Ads (Customer Match)', whatsapp: 'Lista de WhatsApp', email: 'Lista de e-mail', csv: 'CSV completo',
}

const splitName = (name: string) => { const [first, ...rest] = name.trim().split(/\s+/); return [first || '', rest.join(' ')] }
const e164 = (phone: string | null) => { const d = (phone || '').replace(/\D/g, ''); return d ? (d.startsWith('55') ? `+${d}` : `+55${d}`) : '' }

/** Formata a lista no layout que cada plataforma aceita na importação. */
function exportFile(destination: string, contacts: SegmentContact[]): [string[], string[][]] {
  switch (destination) {
    case 'meta': return [['email', 'phone', 'fn', 'ln'], contacts.map(c => { const [fn, ln] = splitName(c.name); return [c.email || '', e164(c.phone), fn, ln] })]
    case 'google': return [['Email', 'Phone', 'First Name', 'Last Name', 'Country'], contacts.map(c => { const [fn, ln] = splitName(c.name); return [c.email || '', e164(c.phone), fn, ln, 'BR'] })]
    case 'whatsapp': return [['nome', 'telefone'], contacts.filter(c => c.phone).map(c => [c.name, e164(c.phone)])]
    case 'email': return [['nome', 'email'], contacts.filter(c => c.email).map(c => [c.name, c.email || ''])]
    default: return [['nome', 'email', 'telefone', 'pedidos', 'valor (R$)', 'última compra', 'eventos'], contacts.map(c => [c.name, c.email || '', c.phone || '', String(c.orders), (c.spentCents / 100).toFixed(2).replace('.', ','), c.lastPurchaseAt ? new Date(c.lastPurchaseAt).toLocaleDateString('pt-BR') : '', c.events.join(' | ')])]
  }
}

export default function AudiencesPage({ producerId, producerName, notify, onNavigate }: Props) {
  const pid = producerId || undefined
  const [rows, setRows] = useState<Audience[]>([])
  const [segments, setSegments] = useState<Segment[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<number | null>(null)
  const [form, setForm] = useState({ name: '', segmentId: '', destination: 'meta' })
  const [open, setOpen] = useState(false)

  const load = () => {
    setLoading(true)
    Promise.all([getAudiences(pid), getSegments(pid)])
      .then(([a, s]) => { setRows(a); setSegments(s) })
      .catch(e => notify(e.message))
      .finally(() => setLoading(false))
  }
  useEffect(load, [producerId])

  const act = async (id: number, action: () => Promise<unknown>, message: string) => {
    setBusy(id)
    try { await action(); notify(message); load(); return true } catch (err: any) { notify(err.message); return false } finally { setBusy(null) }
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    act(0, () => createAudience({ name: form.name, segmentId: Number(form.segmentId), destination: form.destination }), 'Público criado e calculado.')
      .then(ok => { if (ok) { setForm({ ...form, name: '' }); setOpen(false) } })
  }

  const download = (a: Audience) => act(a.id, async () => {
    const out = await exportAudience(a.id)
    const [header, data] = exportFile(a.destination, out.contacts)
    const file = a.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()
    downloadCsv(`publico-${file}-${a.destination}.csv`, header, data)
  }, 'Arquivo exportado. A exportação fica registrada na auditoria.')

  const remove = (a: Audience) => { if (confirm(`Excluir o público "${a.name}"?`)) act(a.id, () => deleteAudience(a.id), 'Público excluído.') }

  const total = rows.filter(a => a.status === 'ativo').reduce((n, a) => n + a.size, 0)

  return (
    <section className="growth-page">
      <Intro tone="remarketing" eyebrow="REMARKETING" title="Públicos" text={`${producerName} · listas geradas a partir das segmentações, prontas para importar no Meta Ads, Google Ads, WhatsApp ou e-mail.`} />

      <div className="growth-kpis">
        <Kpi label="Públicos ativos" value={num(rows.filter(a => a.status === 'ativo').length)} sub={`${rows.length} cadastrado(s)`} icon={Users} />
        <Kpi label="Contatos nos públicos" value={num(total)} sub="Soma dos públicos ativos" icon={Users} />
        <Kpi label="Com e-mail" value={num(rows.reduce((n, a) => n + a.withEmail, 0))} icon={Mail} />
        <Kpi label="Com telefone" value={num(rows.reduce((n, a) => n + a.withPhone, 0))} icon={Phone} />
      </div>

      <article className="growth-panel">
        <div className="list-toolbar">
          <div className="panel-head"><div><h3>Públicos</h3><p>{loading ? 'Carregando...' : `${rows.length} público(s)`}</p></div></div>
          <div className="page-actions"><button className="btn secondary" onClick={() => onNavigate('remarketing-segments')}><GitBranch size={16} /> Segmentações</button><button data-perm="create" className="btn primary" onClick={() => setOpen(true)}><Plus size={16} /> Novo público</button></div>
        </div>
        {!loading && !rows.length ? (
          <Empty icon={Users} title="Nenhum público ainda" text="Crie um público a partir de uma segmentação."><button data-perm="create" className="btn primary" onClick={() => setOpen(true)}><Plus size={16} /> Novo público</button></Empty>
        ) : (
          <div className="table-scroll">
            <table className="growth-table">
              <thead><tr><th>Público</th><th>Destino</th><th>Contatos</th><th>Atualizado</th><th>Status</th><th>Ações</th></tr></thead>
              <tbody>
                {rows.map(a => (
                  <tr key={a.id}>
                    <td><strong>{a.name}</strong><small className="phase13-cell-sub">{a.segment?.name}</small></td>
                    <td>{destinations[a.destination] || a.destination}</td>
                    <td>{num(a.size)}<small className="phase13-cell-sub">{num(a.withEmail)} e-mail · {num(a.withPhone)} tel.</small></td>
                    <td>{a.refreshedAt ? new Date(a.refreshedAt).toLocaleString('pt-BR') : '—'}</td>
                    <td><span className={`status-badge ${a.status === 'ativo' ? 'green' : 'orange'}`}>{a.status}</span></td>
                    <td>
                      <div className="row-actions">
                        <button className="icon-action" disabled={busy === a.id} title="Recalcular" onClick={() => act(a.id, () => refreshAudience(a.id), 'Público recalculado.')}><RefreshCw size={14} /></button>
                        <button className="icon-action" disabled={busy === a.id || !a.size} onClick={() => download(a)}><Download size={14} /> CSV</button>
                        <button data-perm="edit" className="icon-action" onClick={() => act(a.id, () => updateAudience(a.id, { status: a.status === 'ativo' ? 'pausado' : 'ativo' }), 'Status atualizado.')}>{a.status === 'ativo' ? 'Pausar' : 'Ativar'}</button>
                        <button data-perm="delete" className="icon-action danger" title="Excluir" onClick={() => remove(a)}><Trash2 size={15} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </article>

      <Modal open={open} onClose={() => setOpen(false)} title="Novo público" description="Lista gerada a partir de uma segmentação, no formato da plataforma de destino." icon={Users}
        footer={segments.length ? <><button className="btn secondary" onClick={() => setOpen(false)}>Cancelar</button><button data-perm="create" className="btn primary" form="audience-form" disabled={busy === 0}><Plus size={16} /> Criar público</button></> : undefined}>
        <form id="audience-form" className="modal-form-grid" onSubmit={submit}>
          {!segments.length && !loading ? (
            <Empty icon={GitBranch} title="Crie uma segmentação primeiro" text="O público usa as regras de uma segmentação para saber quem entra.">
              <button data-perm="create" type="button" className="btn primary" onClick={() => onNavigate('remarketing-segments')}><GitBranch size={16} /> Criar segmentação</button>
            </Empty>
          ) : (
            <>
              <label>Nome<input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Meta — compradores 2026" /></label>
              <label>Segmentação
                <select required value={form.segmentId} onChange={e => setForm({ ...form, segmentId: e.target.value })}>
                  <option value="">Selecione</option>
                  {segments.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
              <label>Destino
                <select value={form.destination} onChange={e => setForm({ ...form, destination: e.target.value })}>
                  {Object.entries(destinations).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <p className="muted">A exportação gera o CSV no formato aceito pela plataforma. Contatos com opt-out ficam de fora.</p>
            </>
          )}
        </form>
      </Modal>
    </section>
  )
}
