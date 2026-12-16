import { ArrowLeft, Construction } from 'lucide-react'

type Props = {
  title: string
  description: string
  onBack: () => void
  backLabel?: string
}

export default function ModulePlaceholder({ title, description, onBack, backLabel = 'Voltar ao Hub Financeiro' }: Props) {
  return (
    <section className="placeholder-module">
      <div className="placeholder-icon"><Construction size={30} /></div>
      <h2>{title}</h2>
      <p>{description}</p>
      <button type="button" className="tool-btn" onClick={onBack}><ArrowLeft size={16} />{backLabel}</button>
    </section>
  )
}
