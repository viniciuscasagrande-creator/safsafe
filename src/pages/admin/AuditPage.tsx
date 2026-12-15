import { useEffect, useMemo, useState } from 'react'
import { Activity, CalendarClock, Download, Eye, RefreshCw, Search, ShieldAlert, Users } from 'lucide-react'
import Modal from '../../components/ui/Modal'
import { getAudit, type AuditEntry } from '../../services/api'
import { downloadCsv, Empty, Kpi, num } from '../marketing/shared'

const verbs: Record<string, string> = {
  create: 'Criou', update: 'Editou', delete: 'Excluiu', status: 'Alterou status', login: 'Entrou no sistema', checkin: 'Fez check-in',
  test: 'Testou', export: 'Exportou', redeem: 'Usou', save: 'Salvou', start: 'Iniciou', complete: 'Concluiu', process: 'Processou',
  action: 'Executou ação', sweep: 'Varredura', reset: 'Restaurou padrão', 'revoke-sessions': 'Encerrou sessões',
}
const resources: Record<string, string> = {
  event: 'Evento', lot: 'Lote', order: 'Pedido', participant: 'Participante', payout: 'Repasse', user: 'Usuário', producer: 'Produtora',
  'pos-terminal': 'Terminal POS', 'pos-transaction': 'Venda POS', ticket: 'Ingresso', auth: 'Acesso',
  AutomationFlow: 'Automação', MessageTemplate: 'Template de mensagem', MarketingCampaign: 'Campanha', TrackingIntegration: 'Integração',
  TrackingLink: 'Link rastreável', TrackingConfig: 'Configuração de rastreamento', TrackingAttribution: 'Atribuição UTM',
  TrackingJourneyAction: 'Jornada UTM', RecoveryAttempt: 'Fila de remarketing', RecoveryOpportunity: 'Recuperação de venda',
  Coupon: 'Cupom', Affiliate: 'Afiliado', Segment: 'Segmentação', Audience: 'Público', RolePermission: 'Permissões do perfil',
}
type Area = 'Acessos' | 'Eventos' | 'Vendas e financeiro' | 'Marketing' | 'Outros'
function areaOf(l: AuditEntry): Area {
  if (/^(marketing|automation|remarketing)\./.test(l.action)) return 'Marketing'
  if (['user', 'producer', 'auth', 'RolePermission'].includes(l.resource)) return 'Acessos'
  if (['event', 'lot', 'ticket', 'participant'].includes(l.resource) || l.action === 'checkin') return 'Eventos'
  if (['order', 'payout', 'pos-terminal', 'pos-transaction'].includes(l.resource)) return 'Vendas e financeiro'
  return 'Outros'
}
function describe(l: AuditEntry) {
  const parts = l.action.split('.')
  const verb = verbs[parts[parts.length - 1]] || parts[parts.length - 1]
  const res = resources[l.resource] || l.resource
  return l.action === 'login' ? verb : `${verb} · ${res}`
}
const failed = (l: AuditEntry) => !['success', 'sucesso', 'ok'].includes((l.status || 'success').toLowerCase())
const fmt = (d: string) => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
function prettyDetails(v: string | null) {
  if (!v) return null
  try { return JSON.stringify(JSON.parse(v), null, 2) } catch { return v }
}

const periods = [['1', 'Últimas 24 h'], ['7', 'Últimos 7 dias'], ['30', 'Últimos 30 dias'], ['', 'Todo o período']]

export default function AuditPage({ notify }: { notify: (m: string) => void }) {
  const [rows, setRows] = useState<AuditEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [area, setArea] = useState('')
  const [period, setPeriod] = useState('7')
  const [onlyFailed, setOnlyFailed] = useState(false)
  const [detail, setDetail] = useState<AuditEntry | null>(null)

  const load = () => {
    setLoading(true)
    getAudit(1000).then(setRows).catch(e => notify(e.message)).finally(() => setLoading(false))
  }
  useEffect(load, [])

  const visible = useMemo(() => {
    const term = q.trim().toLowerCase()
    const since = period ? Date.now() - Number(period) * 86400000 : 0
    return rows.filter(l =>
      new Date(l.createdAt).getTime() >= since && (!area || areaOf(l) === area) && (!onlyFailed || failed(l)) &&
      (!term || `${l.user?.name || ''} ${l.user?.email || ''} ${l.producer?.name || ''} ${describe(l)} ${l.action} ${l.resourceId || ''} ${l.ip || ''}`.toLowerCase().includes(term)))
  }, [rows, q, area, period, onlyFailed])

  const dayAgo = Date.now() - 86400000
  const today = rows.filter(l => new Date(l.createdAt).getTime() >= dayAgo).length
  const people = new Set(visible.map(l => l.userId).filter(Boolean)).size
  const failures = visible.filter(failed).length

  const exportCsv = () => {
    downloadCsv(`auditoria-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Data', 'Usuário', 'E-mail', 'Produtora', 'Área', 'Ação', 'Código da ação', 'Recurso', 'ID', 'Status', 'IP', 'Detalhes'],
      visible.map(l => [fmt(l.createdAt), l.user?.name || 'Sistema', l.user?.email || '', l.producer?.name || 'Visão global', areaOf(l), describe(l), l.action, l.resource, l.resourceId || '', l.status, l.ip || '', l.details || '']))
    notify(`${visible.length} registro(s) exportado(s).`)
  }

  return (
    <section className="growth-page">
      <div className="growth-intro growth-actions">
        <div><p className="eyebrow">SEGURANÇA</p><h2>Logs de Auditoria</h2><p>Quem fez o quê, quando e em qual produtora. Os registros são gravados pelo servidor e não podem ser editados.</p></div>
        <div className="page-actions">
          <button className="btn secondary" onClick={load}><RefreshCw size={16} /> {loading ? 'Atualizando...' : 'Atualizar'}</button>
          <button className="btn primary" disabled={!visible.length} onClick={exportCsv}><Download size={16} /> Exportar CSV</button>
        </div>
      </div>

      <div className="growth-kpis">
        <Kpi label="Registros no filtro" value={num(visible.length)} sub={`${num(rows.length)} carregado(s)`} icon={Activity} />
        <Kpi label="Últimas 24 h" value={num(today)} sub="Operações registradas" icon={CalendarClock} />
        <Kpi label="Pessoas envolvidas" value={num(people)} sub="Usuários distintos no filtro" icon={Users} />
        <Kpi label="Falhas e bloqueios" value={num(failures)} sub="Status diferente de sucesso" icon={ShieldAlert} />
      </div>

      <article className="growth-panel">
        <div className="list-toolbar">
          <div className="panel-head"><div><h3>Atividade</h3><p>{loading ? 'Carregando...' : `${visible.length} registro(s)`}</p></div></div>
          <div className="page-actions">
            <label className="search-inline"><Search size={15} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Usuário, ação, ID ou IP" /></label>
            <select className="toolbar-select" value={area} onChange={e => setArea(e.target.value)} aria-label="Filtrar por área">
              <option value="">Todas as áreas</option>{(['Acessos', 'Eventos', 'Vendas e financeiro', 'Marketing', 'Outros'] as Area[]).map(a => <option key={a}>{a}</option>)}
            </select>
            <select className="toolbar-select" value={period} onChange={e => setPeriod(e.target.value)} aria-label="Período">
              {periods.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <label className="toolbar-check"><input type="checkbox" checked={onlyFailed} onChange={e => setOnlyFailed(e.target.checked)} /> Só falhas</label>
          </div>
        </div>
        {!loading && !rows.length ? (
          <Empty icon={Activity} title="Nenhum registro ainda" text="As operações aparecem aqui assim que alguém cria, edita ou entra no sistema." />
        ) : (
          <div className="table-scroll">
            <table className="growth-table">
              <thead><tr><th>Data</th><th>Usuário</th><th>Produtora</th><th>Ação</th><th>Área</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {visible.slice(0, 300).map(l => (
                  <tr key={l.id}>
                    <td className="nowrap">{fmt(l.createdAt)}</td>
                    <td><strong>{l.user?.name || 'Sistema'}</strong>{l.user?.email && <small className="phase13-cell-sub">{l.user.email}</small>}</td>
                    <td>{l.producer?.name || 'Visão global'}</td>
                    <td>{describe(l)}{l.resourceId && <small className="phase13-cell-sub">#{l.resourceId}</small>}</td>
                    <td><span className="role-chip">{areaOf(l)}</span></td>
                    <td><span className={`status-badge ${failed(l) ? 'red' : 'green'}`}>{failed(l) ? l.status : 'sucesso'}</span></td>
                    <td><button className="icon-action" title="Ver detalhes" onClick={() => setDetail(l)}><Eye size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!visible.length && !loading && <p className="modal-hint" style={{ padding: 16 }}>Nenhum registro nesse filtro. Tente ampliar o período.</p>}
            {visible.length > 300 && <p className="modal-hint" style={{ padding: 16 }}>Mostrando os 300 mais recentes. Exporte o CSV para ver todos os {num(visible.length)}.</p>}
          </div>
        )}
      </article>

      <Modal open={!!detail} onClose={() => setDetail(null)} icon={Eye} title="Detalhes do registro" description={detail ? `${describe(detail)} em ${fmt(detail.createdAt)}` : ''}
        footer={<button className="btn secondary" onClick={() => setDetail(null)}>Fechar</button>}>
        {detail && (
          <div className="audit-detail">
            <dl>
              <div><dt>Usuário</dt><dd>{detail.user ? `${detail.user.name} (${detail.user.email})` : 'Sistema'}</dd></div>
              <div><dt>Produtora</dt><dd>{detail.producer?.name || 'Visão global'}</dd></div>
              <div><dt>Ação</dt><dd><code>{detail.action}</code></dd></div>
              <div><dt>Recurso</dt><dd>{resources[detail.resource] || detail.resource}{detail.resourceId ? ` #${detail.resourceId}` : ''}</dd></div>
              <div><dt>Status</dt><dd>{detail.status}</dd></div>
              <div><dt>IP</dt><dd>{detail.ip || '—'}</dd></div>
            </dl>
            {prettyDetails(detail.details) ? <pre>{prettyDetails(detail.details)}</pre> : <p className="modal-hint">Sem detalhes adicionais.</p>}
          </div>
        )}
      </Modal>
    </section>
  )
}
