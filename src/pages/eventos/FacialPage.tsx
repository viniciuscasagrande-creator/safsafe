import { AlertTriangle, CheckCircle2, ScanFace, Search, UserX } from 'lucide-react'
import { useMemo, useState } from 'react'
import Modal from '../../components/ui/Modal'
import type { Participant } from '../../data/participants'

export default function FacialPage({ participants }: { participants: Participant[] }) {
  const [q, setQ] = useState('')
  const [selected, setSelected] = useState<Participant | null>(null)
  const filtered = useMemo(
    () => participants.filter(p => `${p.name} ${p.email}`.toLowerCase().includes(q.toLowerCase())),
    [participants, q],
  )
  const approved = participants.filter(p => p.facial === 'aprovado').length
  const pending = participants.filter(p => p.facial === 'pendente').length
  const missing = participants.filter(p => p.facial === 'nao-cadastrado').length
  const approvedPct = participants.length ? Math.round((approved / participants.length) * 100) : 0

  return (
    <>
      <section className="page-head">
        <div>
          <p className="eyebrow">CONTROLE DE ACESSO</p>
          <h1>Status Faciais</h1>
          <p className="head-subtitle">Acompanhe a situação de cadastro e validação facial dos participantes.</p>
        </div>
      </section>

      <section className="facial-kpis">
        <div>
          <span className="kpi-icon success"><CheckCircle2 /></span>
          <div><small>Aprovados</small><strong>{approved}</strong><em>{approvedPct}% da base</em></div>
        </div>
        <div>
          <span className="kpi-icon warning"><AlertTriangle /></span>
          <div><small>Em análise</small><strong>{pending}</strong><em>requer acompanhamento</em></div>
        </div>
        <div>
          <span className="kpi-icon neutral"><UserX /></span>
          <div><small>Não cadastrados</small><strong>{missing}</strong><em>contato recomendado</em></div>
        </div>
      </section>

      <section className="table-card">
        <div className="table-toolbar">
          <div><h2>Base facial</h2><p>Visualização operacional para validação e acesso ({filtered.length} participante(s)).</p></div>
          <div className="small-search"><Search size={16} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar participante..." /></div>
        </div>
        {!filtered.length ? (
          <p className="modal-hint" style={{ padding: 20 }}>Nenhum participante encontrado para o escopo selecionado.</p>
        ) : (
          <div className="facial-grid">
            {filtered.map(p => (
              <article className="facial-card" key={p.id}>
                <div className="facial-photo"><ScanFace size={30} /></div>
                <div className="facial-copy">
                  <strong>{p.name}</strong>
                  <small>{p.email || 'Sem e-mail'}</small>
                  <span className={`facial-chip ${p.facial}`}>{p.facial === 'nao-cadastrado' ? 'Não cadastrado' : p.facial}</span>
                </div>
                <button type="button" className="secondary-btn compact-btn" onClick={() => setSelected(p)}>Detalhes</button>
              </article>
            ))}
          </div>
        )}
      </section>

      <Modal
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.name || 'Detalhes faciais'}
        description="Situação cadastral e de controle de acesso do participante."
        icon={ScanFace}
        footer={<button type="button" className="btn secondary" onClick={() => setSelected(null)}>Fechar</button>}
      >
        {selected && (
          <dl className="modal-form-grid two">
            <div><dt>E-mail</dt><dd>{selected.email || '—'}</dd></div>
            <div><dt>Documento</dt><dd>{selected.document || '—'}</dd></div>
            <div><dt>Ingresso / Pedido</dt><dd>{selected.order || '—'}</dd></div>
            <div><dt>Status facial</dt><dd>{selected.facial === 'nao-cadastrado' ? 'Não cadastrado' : selected.facial}</dd></div>
            <div><dt>Check-in</dt><dd>{selected.checkin === 'presente' ? `Presente (${selected.checkinTime || 'confirmado'})` : 'Pendente'}</dd></div>
            <div><dt>Portão</dt><dd>{selected.gate || '—'}</dd></div>
          </dl>
        )}
      </Modal>
    </>
  )
}
