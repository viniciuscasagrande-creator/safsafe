import { useEffect, useMemo, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import { KeyRound, LockOpen, LogOut, Pencil, Plus, Search, ShieldCheck, UserCheck, UserCog, UserX, Users } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import { roleLabel, type AppUser, type Producer, type Role } from '../../auth/model'
import { createUser, getSecurity, getUsers, revokeUserSessions, setUserStatus, unlockUser, updateUser } from '../../services/api'
import { Empty, Kpi, num } from '../marketing/shared'

type Props = { users: AppUser[]; setUsers: Dispatch<SetStateAction<AppUser[]>>; currentUser: AppUser; producers: Producer[]; notify: (m: string) => void }

const allRoles = Object.keys(roleLabel) as Role[]
const globalRoles: Role[] = ['admin-master', 'admin']
const isGlobal = (r: Role) => globalRoles.includes(r)
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()
const lastSeen = (v?: string) => {
  if (!v) return 'Nunca acessou'
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) return v
  const days = Math.floor((Date.now() - d.getTime()) / 86400000)
  return days <= 0 ? `Hoje, ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : days === 1 ? 'Ontem' : `Há ${days} dias`
}

export default function UsersPage({ users, setUsers, currentUser, producers, notify }: Props) {
  const master = currentUser.role === 'admin-master'
  const globalViewer = isGlobal(currentUser.role)
  const grantable = allRoles.filter(r => master || !isGlobal(r))
  const defaultProducer = currentUser.producerId ?? producers[0]?.id ?? null
  const blank = { name: '', email: '', password: '', role: 'producer-operation' as Role, producerId: defaultProducer }

  const [q, setQ] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [modal, setModal] = useState<AppUser | 'new' | null>(null)
  const [form, setForm] = useState(blank)
  const [busy, setBusy] = useState(false)

  const [passwordRule, setPasswordRule] = useState('Mínimo de 8 caracteres.')
  const reload = () => getUsers().then(setUsers).catch(e => notify(e.message))
  useEffect(() => { reload(); getSecurity().then(r => setPasswordRule(r.passwordRule)).catch(() => {}) }, [])
  const isLocked = (u: AppUser) => !!u.lockedUntil && new Date(u.lockedUntil).getTime() > Date.now()
  const unlock = async (u: AppUser) => {
    try { await unlockUser(u.id); notify(`${u.name} desbloqueado.`); reload() } catch (err: any) { notify(err.message) }
  }

  const producerName = (id: number | null) => (id ? producers.find(p => p.id === id)?.name || `Produtora #${id}` : 'Todas as produtoras')
  const scoped = useMemo(() => users.filter(u => globalViewer || u.producerId === currentUser.producerId), [users, globalViewer, currentUser])
  const visible = useMemo(() => {
    const term = q.trim().toLowerCase()
    return scoped.filter(u =>
      (!roleFilter || u.role === roleFilter) && (!statusFilter || u.status === statusFilter) &&
      (!term || `${u.name} ${u.email} ${producerName(u.producerId)}`.toLowerCase().includes(term)))
  }, [scoped, q, roleFilter, statusFilter, producers])

  const canEdit = (u: AppUser) => master || !isGlobal(u.role)
  const openModal = (u: AppUser | 'new') => {
    setForm(u === 'new' ? blank : { name: u.name, email: u.email, password: '', role: u.role, producerId: u.producerId ?? defaultProducer })
    setModal(u)
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const producerId = isGlobal(form.role) ? null : form.producerId
    try {
      if (modal === 'new') {
        await createUser({ name: form.name, email: form.email, password: form.password, role: form.role, producerId })
        notify(`Usuário ${form.name} criado.`)
      } else if (modal) {
        await updateUser(modal.id, { name: form.name, role: form.role, producerId, ...(form.password ? { password: form.password } : {}) })
        notify(form.password ? 'Usuário atualizado e senha redefinida.' : 'Usuário atualizado.')
      }
      setModal(null)
      reload()
    } catch (err: any) { notify(err.message) } finally { setBusy(false) }
  }
  const toggle = async (u: AppUser) => {
    const next = u.status === 'ativo' ? 'inativo' : 'ativo'
    if (next === 'inativo' && !confirm(`Desativar ${u.name}? A pessoa não conseguirá mais entrar.`)) return
    try { await setUserStatus(u.id, next); notify(next === 'ativo' ? 'Usuário reativado.' : 'Usuário desativado.'); reload() }
    catch (err: any) { notify(err.message) }
  }

  const revoke = async (u: AppUser) => {
    if (!confirm(`Encerrar todas as sessões abertas de ${u.name}? A pessoa precisará entrar de novo.`)) return
    try { await revokeUserSessions(u.id); notify(`Sessões de ${u.name} encerradas.`) } catch (err: any) { notify(err.message) }
  }

  const active = scoped.filter(u => u.status === 'ativo').length
  const admins = scoped.filter(u => isGlobal(u.role) || u.role === 'producer-admin').length
  const never = scoped.filter(u => !u.lastLogin).length
  const editingSelf = modal !== 'new' && modal?.id === currentUser.id

  return (
    <section className="growth-page">
      <div className="growth-intro">
        <div><p className="eyebrow">ADMINISTRAÇÃO</p><h2>Usuários e acessos</h2><p>Contas, perfis de acesso e vínculo com produtoras. Toda alteração fica registrada na auditoria.</p></div>
      </div>

      <div className="growth-kpis">
        <Kpi label="Usuários" value={num(scoped.length)} sub={globalViewer ? 'Em todas as produtoras' : producerName(currentUser.producerId)} icon={Users} />
        <Kpi label="Ativos" value={num(active)} sub={`${num(scoped.length - active)} desativado(s)`} icon={UserCheck} />
        <Kpi label="Administradores" value={num(admins)} sub="Admin e Produtor Admin" icon={ShieldCheck} />
        <Kpi label="Nunca acessaram" value={num(never)} sub="Convites pendentes" icon={UserX} />
      </div>

      <article className="growth-panel">
        <div className="list-toolbar">
          <div className="panel-head"><div><h3>Usuários</h3><p>{visible.length} de {scoped.length} usuário(s)</p></div></div>
          <div className="page-actions">
            <label className="search-inline"><Search size={15} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar nome, e-mail ou produtora" /></label>
            <select className="toolbar-select" value={roleFilter} onChange={e => setRoleFilter(e.target.value)} aria-label="Filtrar por perfil">
              <option value="">Todos os perfis</option>{allRoles.map(r => <option key={r} value={r}>{roleLabel[r]}</option>)}
            </select>
            <select className="toolbar-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filtrar por status">
              <option value="">Todos</option><option value="ativo">Ativos</option><option value="inativo">Desativados</option>
            </select>
            <button className="btn primary" onClick={() => openModal('new')}><Plus size={16} /> Novo usuário</button>
          </div>
        </div>
        {!scoped.length ? (
          <Empty icon={UserCog} title="Nenhum usuário" text="Crie o primeiro acesso para a equipe."><button className="btn primary" onClick={() => openModal('new')}><Plus size={16} /> Novo usuário</button></Empty>
        ) : (
          <div className="table-scroll">
            <table className="growth-table">
              <thead><tr><th>Usuário</th><th>Perfil</th><th>Produtora</th><th>Último acesso</th><th>Status</th><th>Ações</th></tr></thead>
              <tbody>
                {visible.map(u => (
                  <tr key={u.id} className={u.status !== 'ativo' ? 'row-muted' : ''}>
                    <td>
                      <div className="person-cell">
                        <span className={`avatar-chip role-${u.role}`}>{initials(u.name)}</span>
                        <span><strong>{u.name}{u.id === currentUser.id && <em className="you-tag">você</em>}</strong><small className="phase13-cell-sub">{u.email}</small></span>
                      </div>
                    </td>
                    <td><span className={`role-chip role-${u.role}`}>{roleLabel[u.role] || u.role}</span></td>
                    <td>{producerName(u.producerId)}</td>
                    <td>{lastSeen(u.lastLogin)}</td>
                    <td>{isLocked(u)
                      ? <span className="status-badge red" title={`Bloqueado até ${new Date(u.lockedUntil!).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`}>bloqueado</span>
                      : <span className={`status-badge ${u.status === 'ativo' ? 'green' : 'gray'}`}>{u.status === 'ativo' ? 'ativo' : 'desativado'}</span>}</td>
                    <td>
                      <div className="row-actions">
                        {canEdit(u) && isLocked(u) && <button className="icon-action" title="Desbloquear login" onClick={() => unlock(u)}><LockOpen size={14} /></button>}
                        {canEdit(u) && <button className="icon-action" title="Editar" onClick={() => openModal(u)}><Pencil size={14} /></button>}
                        {canEdit(u) && u.id !== currentUser.id && u.status === 'ativo' && <button className="icon-action" title="Encerrar sessões abertas" onClick={() => revoke(u)}><LogOut size={14} /></button>}
                        {canEdit(u) && u.id !== currentUser.id && (
                          <button className={`icon-action ${u.status === 'ativo' ? 'danger' : ''}`} onClick={() => toggle(u)}>{u.status === 'ativo' ? 'Desativar' : 'Reativar'}</button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!visible.length && <p className="modal-hint" style={{ padding: 16 }}>Nenhum usuário com esses filtros.</p>}
          </div>
        )}
      </article>

      <Modal open={modal !== null} onClose={() => setModal(null)} icon={UserCog} size="lg"
        title={modal === 'new' ? 'Novo usuário' : 'Editar usuário'}
        description={modal === 'new' ? 'A pessoa entra com o e-mail e a senha inicial definidos aqui.' : 'Deixe a senha em branco para mantê-la. Trocar a senha encerra as sessões abertas.'}
        footer={<><button className="btn secondary" onClick={() => setModal(null)}>Cancelar</button><button className="btn primary" form="user-form" disabled={busy}><Plus size={16} /> {busy ? 'Salvando...' : modal === 'new' ? 'Criar usuário' : 'Salvar'}</button></>}>
        <form id="user-form" className="modal-form-grid two" onSubmit={submit}>
          <label>Nome<input required minLength={2} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
          <label>E-mail<input required type="email" disabled={modal !== 'new'} value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
          <label>Perfil
            <select value={form.role} disabled={editingSelf} onChange={e => setForm({ ...form, role: e.target.value as Role })}>
              {grantable.map(r => <option key={r} value={r}>{roleLabel[r]}</option>)}
            </select>
          </label>
          {isGlobal(form.role) ? (
            <label>Produtora<input disabled value="Todas as produtoras" /></label>
          ) : (
            <label>Produtora
              <select required value={form.producerId ?? ''} disabled={!globalViewer} onChange={e => setForm({ ...form, producerId: Number(e.target.value) })}>
                {producers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <label className="wide">{modal === 'new' ? 'Senha inicial' : <span className="label-icon"><KeyRound size={13} /> Nova senha (opcional)</span>}
            <input type="password" autoComplete="new-password" required={modal === 'new'} value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} placeholder={passwordRule} />
            <small className="field-hint">{passwordRule}</small>
          </label>
          <p className="modal-hint wide">{isGlobal(form.role) ? 'Perfil global: acessa todas as produtoras.' : `Acesso restrito a ${producerName(form.producerId)}.`}{editingSelf && ' Você não pode alterar o próprio perfil.'}</p>
        </form>
      </Modal>
    </section>
  )
}
