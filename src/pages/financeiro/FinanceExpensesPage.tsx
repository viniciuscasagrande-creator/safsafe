import ExpensesBoard from '../../components/financeiro/ExpensesBoard'
import type { EventItem } from '../../data/events'

type Props = { events: EventItem[]; notify: (m: string) => void; producerId: number | null; producerName: string }

export default function FinanceExpensesPage(props: Props) {
  return <ExpensesBoard mode="expenses" {...props} />
}
