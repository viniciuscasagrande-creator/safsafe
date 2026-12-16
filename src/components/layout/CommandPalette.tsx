import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  BarChart3, Building2, Calculator, Clock3, CornerDownLeft, Headphones, Megaphone, MonitorSmartphone, Repeat2, Search, Star, Ticket, WalletCards,
} from 'lucide-react'
import type { PageKey } from './ModuleSidebar'

export type PaletteItem = { key: PageKey; label: string }

const RECENT_KEY = 'disk_recent_pages'
const groups: { test: (k: string) => boolean; name: string; icon: typeof Ticket }[] = [
  { test: k => k.startsWith('marketing-'), name: 'Marketing', icon: Megaphone },
  { test: k => k.startsWith('remarketing-'), name: 'Remarketing', icon: Repeat2 },
  { test: k => k.startsWith('finance'), name: 'Financeiro', icon: WalletCards },
  { test: k => k.startsWith('accounting-'), name: 'Contabilidade', icon: Calculator },
  { test: k => k.startsWith('sac-'), name: 'Atendimento', icon: Headphones },
  { test: k => k.startsWith('pos'), name: 'POS', icon: MonitorSmartphone },
  { test: k => k.startsWith('admin-') || k === 'global-dashboard', name: 'Administração', icon: Building2 },
  { test: k => k.endsWith('dashboard'), name: 'Dashboards', icon: BarChart3 },
  { test: () => true, name: 'Eventos e operação', icon: Ticket },
]
const groupOf = (k: string) => groups.find(g => g.test(k))!
const normalize = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

export function readList(key: string): PageKey[] {
  try { return JSON.parse(localStorage.getItem(key) || '[]') } catch { return [] }
}
/** Guarda a página nas recentes (chamado a cada navegação). */
export function rememberPage(page: PageKey) {
  const list = [page, ...readList(RECENT_KEY).filter(p => p !== page)].slice(0, 6)
  localStorage.setItem(RECENT_KEY, JSON.stringify(list))
}

type Section = { name: string; items: PaletteItem[]; icon?: typeof Star }
type Props = { open: boolean; onClose: () => void; items: PaletteItem[]; favorites: PageKey[]; onSelect: (k: PageKey) => void }

export default function CommandPalette({ open, onClose, items, favorites, onSelect }: Props) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => { if (open) { setQuery(''); setIndex(0); requestAnimationFrame(() => input.current?.focus()) } }, [open])

  const sections = useMemo((): Section[] => {
    const byKey = new Map(items.map(i => [i.key, i]))
    if (!query.trim()) {
      const fav = favorites.map(k => byKey.get(k)).filter(Boolean) as PaletteItem[]
      const recent = readList(RECENT_KEY).filter(k => !favorites.includes(k)).map(k => byKey.get(k)).filter(Boolean) as PaletteItem[]
      const out: Section[] = []
      if (fav.length) out.push({ name: 'Favoritos', items: fav, icon: Star })
      if (recent.length) out.push({ name: 'Recentes', items: recent, icon: Clock3 })
      if (!out.length) out.push({ name: 'Sugestões', items: items.slice(0, 8) })
      return out
    }
    const terms = normalize(query).split(/\s+/).filter(Boolean)
    const matches = items.filter(i => { const hay = normalize(`${i.label} ${groupOf(i.key).name}`); return terms.every(t => hay.includes(t)) })
    const map = new Map<string, PaletteItem[]>()
    for (const m of matches) { const g = groupOf(m.key).name; map.set(g, [...(map.get(g) || []), m]) }
    return [...map.entries()].map(([name, items]) => ({ name, items }))
  }, [query, items, favorites, open])

  const flat = sections.flatMap(s => s.items)
  useEffect(() => { setIndex(0) }, [query])
  useEffect(() => { list.current?.querySelector('.ds-palette-item.active')?.scrollIntoView({ block: 'nearest' }) }, [index])

  if (!open) return null
  const choose = (item?: PaletteItem) => { if (!item) return; onSelect(item.key); onClose() }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (flat.length) setIndex(i => Math.min(i + 1, flat.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); if (flat.length) setIndex(i => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter') { e.preventDefault(); choose(flat[index]) }
    else if (e.key === 'Escape') { e.preventDefault(); onClose() }
  }

  let position = -1
  return createPortal(
    <div className="app-shell ds-portal">
      <div className="ds-modal-backdrop ds-palette-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
        <div className="ds-modal ds-palette" role="dialog" aria-modal="true" aria-label="Ir para página" onKeyDown={onKey}>
          <div className="ds-palette-input">
            <Search size={19} />
            <input ref={input} value={query} onChange={e => setQuery(e.target.value)} placeholder="Ir para... (ex.: cupons, extrato, carrinhos)" aria-label="Buscar página" />
            <span className="palette-kbd">Esc</span>
          </div>
          <div className="ds-palette-list" ref={list}>
            {sections.map(section => (
              <div key={section.name}>
                <div className="ds-palette-group">{section.name}</div>
                {section.items.map(item => {
                  position++
                  const current = position
                  const Icon = section.icon || groupOf(item.key).icon
                  return (
                    <button key={`${section.name}-${item.key}`} className={`ds-palette-item ${current === index ? 'active' : ''}`}
                      onMouseEnter={() => setIndex(current)} onClick={() => choose(item)}>
                      <span className="ds-palette-dot"><Icon size={15} /></span>
                      {item.label}
                      <small>{groupOf(item.key).name}</small>
                    </button>
                  )
                })}
              </div>
            ))}
            {!flat.length && <div className="ds-palette-empty">Nenhuma página encontrada para “{query}”.</div>}
          </div>
          <div className="ds-palette-foot">
            <span><span className="palette-kbd">↑</span> <span className="palette-kbd">↓</span> navegar</span>
            <span><span className="palette-kbd"><CornerDownLeft size={10} /></span> abrir</span>
            <span><span className="palette-kbd">Ctrl</span> + <span className="palette-kbd">K</span> abre de qualquer tela</span>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  )
}
