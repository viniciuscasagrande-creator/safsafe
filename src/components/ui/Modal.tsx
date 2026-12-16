import { useEffect, useRef, type ComponentType, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'

type Props = {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  icon?: ComponentType<{ size?: number }>
  size?: 'md' | 'lg' | 'xl'
  children: ReactNode
  /** Rodapé com ações. Se `formId` for passado, o botão de envio pode usar form={formId}. */
  footer?: ReactNode
  className?: string
}

/** Janela modal: fecha com Esc ou clique fora, trava a rolagem e foca o primeiro campo. */
export default function Modal({ open, onClose, title, description, icon: Icon, size = 'md', children, footer, className = '' }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); closeRef.current() }
      if (e.key === 'Tab' && panel.current) {
        // Mantém o foco dentro do modal.
        const items = panel.current.querySelectorAll<HTMLElement>('input,select,textarea,button,[href],[tabindex]:not([tabindex="-1"])')
        const list = [...items].filter(el => !el.hasAttribute('disabled'))
        if (!list.length) return
        const first = list[0], last = list[list.length - 1]
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    requestAnimationFrame(() => {
      const target = panel.current?.querySelector<HTMLElement>('.ds-modal-body input:not([type=hidden]),.ds-modal-body select,.ds-modal-body textarea') || panel.current
      target?.focus()
    })
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previous?.focus?.()
    }
  }, [open])

  if (!open) return null
  const mainClasses = typeof document !== 'undefined'
    ? Array.from(document.querySelector('main.content')?.classList ?? []).filter(c => c.startsWith('perm-no-')).join(' ')
    : ''
  return createPortal(
    <div className={`app-shell ds-portal ${mainClasses}`}>
      <div className="ds-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
        <div ref={panel} className={`ds-modal ${size} ${className}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
          <div className="ds-modal-head">
            {Icon && <span className="ds-modal-icon"><Icon size={20} /></span>}
            <div><h3>{title}</h3>{description && <p>{description}</p>}</div>
            <button type="button" className="ds-modal-close" onClick={onClose} aria-label="Fechar"><X size={18} /></button>
          </div>
          <div className="ds-modal-body">{children}</div>
          {footer && <div className="ds-modal-foot">{footer}</div>}
        </div>
      </div>
    </div>,
    document.body,
  )
}
