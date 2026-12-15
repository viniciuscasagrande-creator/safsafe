import { Component, type ReactNode } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'

const RELOAD_KEY = 'disk_chunk_reload'
export const RESUME_KEY = 'disk_resume_page'

/** Arquivo da tela não encontrado: servidor fora do ar ou deploy novo com a aba ainda na versão antiga. */
export function isChunkError(err: unknown) {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err)
  return /dynamically imported module|Failed to fetch|Importing a module script failed|error loading dynamically|ChunkLoadError|Loading chunk/i.test(msg)
}

/** Recarrega uma vez para buscar a versão nova; se falhar de novo, deixa o aviso aparecer. */
export function reloadOnceForChunk(resumePage?: string) {
  const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0)
  if (Date.now() - last < 20_000) return false
  sessionStorage.setItem(RELOAD_KEY, String(Date.now()))
  if (resumePage && resumePage !== 'root') sessionStorage.setItem(RESUME_KEY, resumePage)
  window.location.reload()
  return true
}

type Props = { children: ReactNode; resetKey: string; onHome: () => void }
type State = { error: unknown }

/** Isola o erro de uma tela: o menu e o topo continuam funcionando, em vez de a página ficar toda branca. */
export default class PageErrorBoundary extends Component<Props, State> {
  state: State = { error: null }
  static getDerivedStateFromError(error: unknown): State { return { error } }
  componentDidCatch(error: unknown) {
    console.error('Erro ao exibir a tela:', error)
    if (isChunkError(error)) reloadOnceForChunk(this.props.resetKey)
  }
  componentDidUpdate(prev: Props) {
    if (prev.resetKey !== this.props.resetKey && this.state.error) this.setState({ error: null })
  }
  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const chunk = isChunkError(error)
    return (
      <div className="page-error" role="alert">
        <span className="page-error-icon"><AlertTriangle size={26} /></span>
        <h2>{chunk ? 'Não foi possível carregar esta tela' : 'Esta tela encontrou um erro'}</h2>
        <p>{chunk
          ? 'O sistema pode ter sido atualizado ou a conexão com o servidor caiu. Recarregue para buscar a versão mais recente.'
          : 'O restante do sistema continua funcionando. Se o problema persistir, envie a mensagem abaixo ao suporte.'}</p>
        <code>{error instanceof Error ? error.message : String(error)}</code>
        <div className="page-error-actions">
          <button className="btn primary" onClick={() => window.location.reload()}><RotateCcw size={16} /> Recarregar</button>
          <button className="btn secondary" onClick={() => { this.setState({ error: null }); this.props.onHome() }}>Ir para o início</button>
        </div>
      </div>
    )
  }
}
