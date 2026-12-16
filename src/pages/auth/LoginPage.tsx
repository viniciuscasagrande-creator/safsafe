import { FormEvent, useState } from 'react'
import { Eye, EyeOff, LockKeyhole, Mail, ShieldCheck } from 'lucide-react'
import type { AppUser } from '../../auth/model'

type Props = { onLogin: (email: string, password: string, remember: boolean) => Promise<AppUser> }

export default function LoginPage({ onLogin }: Props) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  const [show, setShow] = useState(false)
  const [error, setError] = useState(() => {
    if (typeof window === 'undefined') return ''
    const m = sessionStorage.getItem('disk_session_msg') || ''
    sessionStorage.removeItem('disk_session_msg')
    return m
  })
  const [loading, setLoading] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError('')
    try {
      await onLogin(email.trim(), password, remember)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha no acesso.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-aside">
        <div className="login-brand">
          <span>Di</span>
          <strong>DiskIngressos</strong>
        </div>
        <div className="login-copy">
          <div className="login-shield"><ShieldCheck size={30} /></div>
          <h1>Gestão segura para produtores e administradores.</h1>
          <p>Autenticação validada no backend. Cada conta acessa somente os dados autorizados da sua produtora.</p>
          <div className="security-points">
            <span>✓ Senhas com hash bcrypt</span>
            <span>✓ JWT com expiração e revogação</span>
            <span>✓ Isolamento multi-produtor na API</span>
            <span>✓ Auditoria de acesso</span>
          </div>
        </div>
      </div>

      <main className="login-main">
        <form className="login-card" onSubmit={submit}>
          <div className="login-card-head">
            <div className="mini-mark">Di</div>
            <h2>Acesse sua conta</h2>
            <p>Entre com seu e-mail e senha cadastrados.</p>
          </div>

          <label>
            E-mail
            <div className="login-input">
              <Mail size={19} />
              <input
                value={email}
                onChange={e => setEmail(e.target.value)}
                type="email"
                placeholder="nome@empresa.com.br"
                autoComplete="username"
                required
              />
            </div>
          </label>

          <label>
            Senha
            <div className="login-input">
              <LockKeyhole size={19} />
              <input
                value={password}
                onChange={e => setPassword(e.target.value)}
                type={show ? 'text' : 'password'}
                placeholder="Sua senha"
                autoComplete="current-password"
                required
              />
              <button type="button" aria-label={show ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setShow(v => !v)}>
                {show ? <EyeOff size={19} /> : <Eye size={19} />}
              </button>
            </div>
          </label>

          <div className="login-options">
            <label className="remember-check">
              <input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} />
              <span>Manter conectado neste dispositivo</span>
            </label>
            <button
              type="button"
              className="forgot-link"
              onClick={() => setError('Solicite a redefinição de senha ao administrador do sistema.')}
            >
              Esqueci minha senha
            </button>
          </div>

          {error && <div className="login-error" role="alert">{error}</div>}

          <button className="login-submit" disabled={loading} type="submit">
            {loading ? 'Validando...' : 'Entrar no sistema'}
          </button>
        </form>
      </main>
    </div>
  )
}
