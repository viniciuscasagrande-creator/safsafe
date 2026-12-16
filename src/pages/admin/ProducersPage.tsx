import { useMemo, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { Building2, CalendarDays, Pencil, Plus, Search, Users } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import type { AppUser, Producer } from '../../auth/model'
import { createProducer, getProducers, setProducerStatus, updateProducer } from '../../services/api'
import { Empty, Kpi, num } from '../marketing/shared'

type Props = {
  producers: Producer[]; setProducers: Dispatch<SetStateAction<Producer[]>>; notify: (m: string) => void
  users: AppUser[]; events: { producerId?: number | null; status?: string }[]
}

/** Formata CNPJ (14 dígitos) ou CPF (11) enquanto digita; outros documentos ficam como estão. */
function formatDocument(v: string) {
  const d = v.replace(/\D/g, '')
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return v
}

export default function ProducersPage({ producers, setProducers, notify, users, events }: Props) {
  const [q, setQ] = useState('')
  const [status, setStatus] = useState('')
  const [modal, setModal] = useState<Producer | 'new' | null>(null)
  const [form, setForm] = useState({ name: '', document: '' })
  const [busy, setBusy] = useState(false)

  const reload = () => getProducers().then(setProducers).catch(e => notify(e.message))
  const stats = useMemo(() => {
    const m = new Map<number, { events: number; active: number; users: number }>()
    for (const p of producers) {
      m.set(p.id, { events: p._count?.events ?? 0, active: 0, users: p._count?.users ?? 0 })
    }
    for (const e of events) {
      const s = e.producerId ? m.get(e.producerId) : undefined
      if (s) {
        if (!producers.find(p => p.id === e.producerId)?._count) s.events++
        if (e.status === 'ativo') s.active++
      }
    }
    for (const u of users) {
      const s = u.producerId ? m.get(u.producerId) : undefined
      if (s && !producers.find(p => p.id === u.producerId)?._count) s.users++
    }
    return m
  }, [producers, events, users])

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase()
    return producers.filter(p => (!status || p.status === status) && (!term || `${p.name} ${p.document}`.toLowerCase().includes(term)))
  }, [producers, q, status])

  const openModal = (p: Producer | 'new') => { setForm(p === 'new' ? { name: '', document: '' } : { name: p.name, document: p.document }); setModal(p) }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    try {
      if (modal === 'new') { await createProducer(form); notify(`Produtora ${form.name} cadastrada.`) }
      else if (modal) { await updateProducer(modal.id, form); notify('Produtora atualizada.') }
      setModal(null)
      reload()
    } catch (err: any) { notify(err.message) } finally { setBusy(false) }
  }
  const toggle = async (p: Producer) => {
    const next = p.status === 'ativo' ? 'inativo' : 'ativo'
    if (next === 'inativo' && !confirm(`Desativar ${p.name}? Os eventos e usuários dela continuam cadastrados.`)) return
    try { await setProducerStatus(p.id, next); notify(next === 'ativo' ? 'Produtora reativada.' : 'Produtora desativada.'); reload() }
    catch (err: any) { notify(err.message) }
  }

  const active = producers.filter(p => p.status === 'ativo').length
  const totalEvents = [...stats.values()].reduce((n, s) => n + s.events, 0)
  const totalUsers = [...stats.values()].reduce((n, s) => n + s.users, 0)

  return (
    <section className="growth-page">
      <div className="growth-intro">
        <div><p className="eyebrow">ADMINISTRAÇÃO</p><h2>Produtoras</h2><p>Organizações que operam eventos na plataforma. Cada uma tem seus eventos, usuários e financeiro isolados.</p></div>
      </div>

      <div className="growth-kpis">
        <Kpi label="Produtoras" value={num(producers.length)} sub={`${num(active)} ativa(s)`} icon={Building2} />
        <Kpi label="Eventos" value={num(totalEvents)} sub="Somando todas as produtoras" icon={CalendarDays} />
        <Kpi label="Usuários vinculados" value={num(totalUsers)} sub="Sem contar admins globais" icon={Users} />
        <Kpi label="Desativadas" value={num(producers.length - active)} sub="Sem operação" icon={Building2} />
      </div>

      <article className="growth-panel">
        <div className="list-toolbar">
          <div className="panel-head"><div><h3>Produtoras</h3><p>{visible.length} de {producers.length}</p></div></div>
          <div className="page-actions">
            <label className="search-inline"><Search size={15} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar nome ou documento" /></label>
            <select className="toolbar-select" value={status} onChange={e => setStatus(e.target.value)} aria-label="Filtrar por status">
              <option value="">Todas</option><option value="ativo">Ativas</option><option value="inativo">Desativadas</option>
            </select>
            <button className="btn primary" onClick={() => openModal('new')}><Plus size={16} /> Nova produtora</button>
          </div>
        </div>
        {!producers.length ? (
          <Empty icon={Building2} title="Nenhuma produtora" text="Cadastre a primeira organização para começar."><button className="btn primary" onClick={() => openModal('new')}><Plus size={16} /> Nova produtora</button></Empty>
        ) : (
          <div className="producer-grid">
            {visible.map(p => {
              const s = stats.get(p.id) || { events: 0, active: 0, users: 0 }
              return (
                <article key={p.id} className={`producer-card ${p.status !== 'ativo' ? 'muted' : ''}`}>
                  <header>
                    <span className="producer-icon"><Building2 size={20} /></span>
                    <div><strong>{p.name}</strong><small>{p.document} · #{p.id}</small></div>
                    <span className={`status-badge ${p.status === 'ativo' ? 'green' : 'gray'}`}>{p.status === 'ativo' ? 'ativa' : 'desativada'}</span>
                  </header>
                  <dl>
                    <div><dt>Eventos</dt><dd>{num(s.events)}</dd></div>
                    <div><dt>Ativos</dt><dd>{num(s.active)}</dd></div>
                    <div><dt>Usuários</dt><dd>{num(s.users)}</dd></div>
                  </dl>
                  <footer>
                    <button className="icon-action" onClick={() => openModal(p)}><Pencil size={14} /> Editar</button>
                    <span className="spacer" />
                    <button className={`icon-action ${p.status === 'ativo' ? 'danger' : ''}`} onClick={() => toggle(p)}>{p.status === 'ativo' ? 'Desativar' : 'Reativar'}</button>
                  </footer>
                </article>
              )
            })}
            {!visible.length && <p className="modal-hint">Nenhuma produtora com esses filtros.</p>}
          </div>
        )}
      </article>

      <Modal open={modal !== null} onClose={() => setModal(null)} icon={Building2}
        title={modal === 'new' ? 'Nova produtora' : 'Editar produtora'}
        description="Eventos, usuários e financeiro ficam isolados por produtora."
        footer={<><button className="btn secondary" onClick={() => setModal(null)}>Cancelar</button><button className="btn primary" form="producer-form" disabled={busy}><Plus size={16} /> {busy ? 'Salvando...' : modal === 'new' ? 'Cadastrar' : 'Salvar'}</button></>}>
        <form id="producer-form" className="modal-form-grid" onSubmit={submit}>
          <label>Nome da produtora<input required minLength={2} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Ex.: Rua da Música Produções" /></label>
          <label>CNPJ ou CPF<input required minLength={5} value={form.document} onChange={e => setForm({ ...form, document: formatDocument(e.target.value) })} placeholder="00.000.000/0000-00" /></label>
        </form>
      </Modal>
    </section>
  )
}
