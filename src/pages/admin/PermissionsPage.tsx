import { useEffect, useMemo, useState } from 'react'
import { Lock, RotateCcw, Save, ShieldCheck, Undo2 } from 'lucide-react'
import { roleLabel, type AppUser, type Role } from '../../auth/model'
import { getPermissions, getUsers, resetPermissions, savePermissions, type PermAction, type PermissionsDoc } from '../../services/api'

const actionLabel: Record<PermAction, string> = { view: 'Visualizar', create: 'Criar', edit: 'Editar', delete: 'Excluir' }
type Draft = Record<string, boolean> // `${module}|${action}` -> allowed

export default function PermissionsPage({ notify }: { notify: (m: string) => void }) {
  const [doc, setDoc] = useState<PermissionsDoc | null>(null)
  const [loadError, setLoadError] = useState('')
  const [users, setUsers] = useState<AppUser[]>([])
  const [role, setRole] = useState<Role>('producer-admin')
  const [draft, setDraft] = useState<Draft>({})
  const [busy, setBusy] = useState(false)

  const load = () => {
    setLoadError('')
    return getPermissions()
      .then(setDoc)
      .catch(e => {
        const msg = e instanceof Error ? e.message : 'Falha ao carregar permissões.'
        setLoadError(msg)
        notify(msg)
      })
  }
  useEffect(() => { load(); getUsers().then(setUsers).catch(() => {}) }, [])
  useEffect(() => setDraft({}), [role])

  const roles = useMemo(() => (doc ? Object.keys(doc.roles) as Role[] : []), [doc])
  const cells = doc?.roles[role]
  const editableRole = !!doc?.editableRoles.includes(role)
  const value = (m: string, a: PermAction) => (`${m}|${a}` in draft ? draft[`${m}|${a}`] : !!cells?.[m]?.[a]?.allowed)
  const changes = Object.entries(draft)
    .filter(([k, v]) => { const [m, a] = k.split('|'); return cells?.[m]?.[a as PermAction]?.allowed !== v })
    .map(([k, v]) => { const [module, action] = k.split('|'); return { module, action: action as PermAction, allowed: v } })

  const restricted = (r: string) => doc ? Object.values(doc.roles[r]).reduce((n, acts) => n + Object.values(acts).filter(c => c.editable && !c.allowed).length, 0) : 0
  const count = (r: string) => users.filter(u => u.role === r).length

  const toggle = (m: string, a: PermAction) => {
    const next = !value(m, a)
    setDraft(d => {
      const out = { ...d, [`${m}|${a}`]: next }
      // Sem "visualizar" as demais ações não fazem sentido; com qualquer ação, "visualizar" volta.
      if (a === 'view' && !next) for (const x of doc!.actions) if (x !== 'view' && cells?.[m]?.[x]?.editable) out[`${m}|${x}`] = false
      if (a !== 'view' && next && cells?.[m]?.view?.editable) out[`${m}|view`] = true
      return out
    })
  }
  const save = async () => {
    setBusy(true)
    try {
      const r = await savePermissions(role, changes)
      notify(`Permissões de ${roleLabel[role]} salvas (${r.applied} alteração(ões)). Valem a partir da próxima ação de cada usuário.`)
      setDraft({}); await load()
    } catch (e: any) { notify(e.message) } finally { setBusy(false) }
  }
  const reset = async () => {
    if (!confirm(`Restaurar o padrão de ${roleLabel[role]}? Todas as restrições deste perfil serão removidas.`)) return
    setBusy(true)
    try { await resetPermissions(role); notify('Padrão restaurado.'); setDraft({}); await load() }
    catch (e: any) { notify(e.message) } finally { setBusy(false) }
  }

  return (
    <section className="growth-page">
      <div className="growth-intro growth-actions">
        <div>
          <p className="eyebrow">CONTROLE DE ACESSO</p><h2>Perfis e Permissões</h2>
          <p>As regras valem no servidor para toda requisição. Aqui você só restringe: nenhum perfil ganha acesso além do que ele prevê.</p>
        </div>
        <div className="page-actions">
          {changes.length > 0 && <button className="btn secondary" onClick={() => setDraft({})}><Undo2 size={16} /> Descartar</button>}
          <button className="btn primary" disabled={!changes.length || busy || !editableRole} onClick={save}><Save size={16} /> {busy ? 'Salvando...' : changes.length ? `Salvar ${changes.length} alteração(ões)` : 'Salvar'}</button>
        </div>
      </div>

      <div className="perm-layout">
        <aside className="growth-panel perm-roles">
          {roles.map(r => {
            const n = restricted(r)
            return (
              <button key={r} className={role === r ? 'active' : ''} onClick={() => setRole(r)}>
                <span className={`avatar-chip role-${r}`}><ShieldCheck size={15} /></span>
                <span><strong>{roleLabel[r]}</strong><small>{count(r)} usuário(s){n ? ` · ${n} restrição(ões)` : ''}</small></span>
                {!doc?.editableRoles.includes(r) && <Lock size={13} className="perm-lock" />}
              </button>
            )
          })}
        </aside>

        <article className="growth-panel">
          <div className="list-toolbar">
            <div className="panel-head"><div><h3>{roleLabel[role]}</h3><p>{role === 'admin-master' ? 'Acesso total, não editável.' : editableRole ? 'Clique para ligar ou desligar.' : 'Só o Admin Master altera este perfil.'}</p></div></div>
            {editableRole && restricted(role) > 0 && <div className="page-actions"><button className="btn secondary" disabled={busy} onClick={reset}><RotateCcw size={16} /> Restaurar padrão</button></div>}
          </div>
          {loadError ? (
            <div className="modal-hint">
              <p>{loadError}</p>
              <button type="button" className="btn secondary" onClick={() => void load()}>Tentar novamente</button>
            </div>
          ) : !doc ? <p className="modal-hint">Carregando...</p> : (
            <div className="table-scroll">
              <table className="growth-table perm-matrix">
                <thead><tr><th>Módulo</th>{doc.actions.map(a => <th key={a}>{actionLabel[a]}</th>)}</tr></thead>
                <tbody>
                  {doc.modules.map(m => (
                    <tr key={m.key}>
                      <td><strong>{m.label}</strong></td>
                      {doc.actions.map(a => {
                        const c = cells?.[m.key]?.[a]
                        const locked = doc.locked.some(l => l.module === m.key && l.action === a)
                        if (!c || (!c.editable && !c.allowed)) return <td key={a}><span className="perm-na" title="Fora do que este perfil prevê">—</span></td>
                        const on = value(m.key, a)
                        const dirty = `${m.key}|${a}` in draft && c.allowed !== on
                        return (
                          <td key={a}>
                            <button type="button" role="switch" aria-checked={on} aria-label={`${actionLabel[a]} ${m.label}`}
                              className={`ds-switch ${on ? 'on' : ''} ${dirty ? 'dirty' : ''}`} disabled={!c.editable || !editableRole}
                              title={locked ? 'Obrigatório: a lista de eventos alimenta os filtros dos outros módulos' : undefined}
                              onClick={() => toggle(m.key, a)}><span /></button>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="modal-hint" style={{ marginTop: 12 }}>
                — = o perfil não tem essa ação no sistema. Interruptor cinza travado = obrigatório. Alterações pendentes aparecem com contorno.
                Usuários já conectados passam a seguir a regra na próxima ação; os menus se ajustam ao recarregar a página.
              </p>
            </div>
          )}
        </article>
      </div>
    </section>
  )
}
