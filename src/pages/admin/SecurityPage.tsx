import { useEffect, useState } from 'react'
import { KeyRound, LockKeyhole, Save, ShieldAlert, ShieldCheck, TimerReset, Undo2 } from 'lucide-react'
import { getSecurity, saveSecurity, type SecurityPolicy } from '../../services/api'

type NumKey = 'passwordMinLength' | 'sessionHours' | 'lockoutAttempts' | 'lockoutMinutes'
const limits: Record<NumKey, [number, number]> = { passwordMinLength: [8, 64], sessionHours: [1, 24], lockoutAttempts: [3, 20], lockoutMinutes: [1, 1440] }

export default function SecurityPage({ notify }: { notify: (m: string) => void }) {
  const [saved, setSaved] = useState<SecurityPolicy | null>(null)
  const [cfg, setCfg] = useState<SecurityPolicy | null>(null)
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () => {
    setLoadError('')
    getSecurity()
      .then(r => { setSaved(r.policy); setCfg(r.policy) })
      .catch(e => {
        const msg = e instanceof Error ? e.message : 'Falha ao carregar políticas de segurança.'
        setLoadError(msg)
        notify(msg)
      })
  }
  useEffect(() => { load() }, [])

  const dirty = !!cfg && !!saved && JSON.stringify(cfg) !== JSON.stringify(saved)
  const invalid = cfg ? (Object.keys(limits) as NumKey[]).find(k => !Number.isInteger(cfg[k]) || cfg[k] < limits[k][0] || cfg[k] > limits[k][1]) : undefined

  const save = async () => {
    if (!cfg) return
    setBusy(true)
    try { const r = await saveSecurity(cfg); setSaved(r.policy); setCfg(r.policy); notify('Políticas salvas. Valem para os próximos logins e senhas definidas.') }
    catch (e: any) { notify(e.message) } finally { setBusy(false) }
  }

  if (loadError) {
    return (
      <section className="growth-page">
        <p className="modal-hint">{loadError}</p>
        <button type="button" className="btn secondary" onClick={load}>Tentar novamente</button>
      </section>
    )
  }
  if (!cfg) return <section className="growth-page"><p className="modal-hint">Carregando políticas...</p></section>

  // Funções (não componentes): componentes declarados aqui seriam recriados a cada tecla e o campo perderia o foco.
  const num = (k: NumKey, unit: string) => (
    <span className="sec-num">
      <input type="number" min={limits[k][0]} max={limits[k][1]} value={Number.isNaN(cfg[k]) ? '' : cfg[k]} aria-invalid={invalid === k}
        onChange={e => setCfg({ ...cfg, [k]: e.target.value === '' ? NaN : Number(e.target.value) })} />
      <small>{unit}</small>
    </span>
  )
  const toggle = (k: 'passwordRequireMixed' | 'lockoutEnabled') => (
    <button type="button" role="switch" aria-checked={cfg[k]} className={`ds-switch ${cfg[k] ? 'on' : ''}`} onClick={() => setCfg({ ...cfg, [k]: !cfg[k] })}><span /></button>
  )

  return (
    <section className="growth-page">
      <div className="growth-intro growth-actions">
        <div><p className="eyebrow">PROTEÇÃO DA PLATAFORMA</p><h2>Configurações de Segurança</h2><p>Políticas aplicadas pelo servidor a todos os usuários. Cada alteração fica registrada na auditoria.</p></div>
        <div className="page-actions">
          {dirty && <button className="btn secondary" onClick={() => setCfg(saved)}><Undo2 size={16} /> Descartar</button>}
          <button className="btn primary" disabled={!dirty || busy || !!invalid} onClick={save}><Save size={16} /> {busy ? 'Salvando...' : 'Salvar políticas'}</button>
        </div>
      </div>

      <div className="sec-grid">
        <article className="growth-panel sec-card">
          <header><span className="sec-icon"><KeyRound size={20} /></span><div><h3>Senhas</h3><p>Exigidas ao criar usuário ou redefinir senha</p></div></header>
          <div className="sec-row"><div><strong>Tamanho mínimo</strong><small>Entre 8 e 64 caracteres.</small></div>{num('passwordMinLength', 'caracteres')}</div>
          <div className="sec-row"><div><strong>Senha forte</strong><small>Maiúscula, minúscula, número e símbolo.</small></div>{toggle('passwordRequireMixed')}</div>
          <p className="sec-preview">Regra atual: mínimo de {Number.isNaN(cfg.passwordMinLength) ? '?' : cfg.passwordMinLength} caracteres{cfg.passwordRequireMixed ? ', com maiúscula, minúscula, número e símbolo' : ''}.</p>
        </article>

        <article className="growth-panel sec-card">
          <header><span className="sec-icon"><TimerReset size={20} /></span><div><h3>Sessão</h3><p>Quanto tempo o acesso dura sem novo login</p></div></header>
          <div className="sec-row"><div><strong>Duração da sessão</strong><small>Depois disso a pessoa entra de novo. Entre 1 e 24 h.</small></div>{num('sessionHours', 'horas')}</div>
          <p className="sec-preview">Sessões já abertas mantêm a duração com que foram criadas. Para derrubar agora, use "Encerrar sessões" em Usuários.</p>
        </article>

        <article className="growth-panel sec-card">
          <header><span className="sec-icon warn"><ShieldAlert size={20} /></span><div><h3>Bloqueio por tentativas</h3><p>Protege contra adivinhação de senha</p></div></header>
          <div className="sec-row"><div><strong>Bloqueio automático</strong><small>Suspende o login após erros seguidos.</small></div>{toggle('lockoutEnabled')}</div>
          <div className={`sec-row ${cfg.lockoutEnabled ? '' : 'off'}`}><div><strong>Bloquear após</strong><small>Erros de senha consecutivos.</small></div>{num('lockoutAttempts', 'tentativas')}</div>
          <div className={`sec-row ${cfg.lockoutEnabled ? '' : 'off'}`}><div><strong>Por quanto tempo</strong><small>O administrador pode desbloquear antes em Usuários.</small></div>{num('lockoutMinutes', 'minutos')}</div>
        </article>

        <article className="growth-panel sec-card">
          <header><span className="sec-icon ok"><ShieldCheck size={20} /></span><div><h3>Sempre ativo</h3><p>Proteções que não podem ser desligadas</p></div></header>
          <ul className="sec-list">
            <li><LockKeyhole size={15} /> Senhas guardadas com hash bcrypt (nunca em texto).</li>
            <li><LockKeyhole size={15} /> Cada requisição confere conta ativa, sessão válida e permissão do perfil.</li>
            <li><LockKeyhole size={15} /> A produtora vem da sessão no servidor, nunca do navegador.</li>
            <li><LockKeyhole size={15} /> Login, falhas, bloqueios e alterações vão para a auditoria.</li>
          </ul>
          <p className="sec-preview">Autenticação em dois fatores (MFA) ainda não está disponível.</p>
        </article>
      </div>
      {invalid && <p className="modal-hint" style={{ color: 'var(--ds-danger)' }}>Há um valor fora do intervalo permitido.</p>}
    </section>
  )
}
