import type { ComponentType, ReactNode } from 'react'
import type { PageKey } from '../../components/layout/ModuleSidebar'
import type { EventItem } from '../../data/events'

export function money(cents: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((cents || 0) / 100)
}

export function num(n: number) {
  return new Intl.NumberFormat('pt-BR').format(n || 0)
}

export function pct(part: number, total: number, digits = 1) {
  if (!total) return '—'
  return `${((part / total) * 100).toLocaleString('pt-BR', { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`
}

/** Gera e baixa um CSV (separador ";" para abrir direto no Excel em pt-BR). */
export function downloadCsv(filename: string, header: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v ?? '')
    return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const csv = '﻿' + [header, ...rows].map(r => r.map(esc).join(';')).join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export function Kpi({ label, value, sub, icon: Icon }: { label: string; value: string; sub?: string; icon: ComponentType<{ size?: number }> }) {
  return (
    <article className="growth-kpi">
      <div className="kpi-top"><span>{label}</span><Icon size={19} /></div>
      <strong>{value}</strong>
      {sub && <small>{sub}</small>}
    </article>
  )
}

export function Intro({ eyebrow, title, text, tone, children }: { eyebrow: string; title: string; text: string; tone?: 'remarketing'; children?: ReactNode }) {
  return (
    <div className={`growth-intro ${children ? 'growth-actions' : ''}`}>
      <div>
        <p className={`eyebrow ${tone || ''}`}>{eyebrow}</p>
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  )
}

export function EventFilter({ producerName, events, eventId, onChange }: { producerName: string; events: EventItem[]; eventId?: number; onChange: (id?: number) => void }) {
  return (
    <div className="growth-context">
      <div><span>Produtora</span><strong>{producerName}</strong></div>
      <label>
        <span>Evento</span>
        <select value={eventId ?? ''} onChange={e => onChange(e.target.value ? Number(e.target.value) : undefined)}>
          <option value="">Todos os eventos</option>
          {events.map(ev => <option key={ev.id} value={ev.id}>{ev.title}</option>)}
        </select>
      </label>
    </div>
  )
}

export type HubItem = { page: PageKey; title: string; desc: string; icon: ComponentType<{ size?: number }> }

export function HubGrid({ items, tone, onNavigate }: { items: HubItem[]; tone: 'marketing' | 'remarketing'; onNavigate: (p: PageKey) => void }) {
  return (
    <div className="module-card-grid">
      {items.map(({ page, title, desc, icon: Icon }) => (
        <button key={page} className={`finance-module-card ${tone}-card`} onClick={() => onNavigate(page)}>
          <span className="module-card-icon"><Icon size={24} /></span>
          <span><strong>{title}</strong><small>{desc}</small></span>
        </button>
      ))}
    </div>
  )
}

export function Empty({ icon: Icon, title, text, children }: { icon: ComponentType<{ size?: number }>; title: string; text: string; children?: ReactNode }) {
  return (
    <article className="growth-panel feature-empty">
      <Icon size={34} />
      <h3>{title}</h3>
      <p>{text}</p>
      {children}
    </article>
  )
}

export const channelLabel: Record<string, string> = {
  instagram: 'Instagram', google: 'Google', whatsapp: 'WhatsApp', email: 'E-mail', afiliados: 'Afiliados',
  facebook: 'Facebook', tiktok: 'TikTok', multicanal: 'Multicanal', direto: 'Direto',
}
export const labelOf = (v: string | null | undefined) => (v ? channelLabel[v] || v : 'Não informado')
