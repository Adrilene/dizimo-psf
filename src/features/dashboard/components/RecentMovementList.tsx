import type { RecentMovement } from '../model/dashboard.types'

type RecentMovementListProps = {
  movements: RecentMovement[]
}

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export function RecentMovementList({ movements }: RecentMovementListProps) {
  return (
    <div className="divide-y divide-parish-line">
      {movements.map((movement) => (
        <article key={movement.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-4 first:pt-0 last:pb-0">
          <div className="flex min-w-0 items-center gap-3">
            <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full bg-parish-highlight text-sm font-semibold text-parish-dark">{movement.kind.slice(0, 1)}</span>
            <div className="min-w-0"><h3 className="m-0 truncate text-sm font-medium text-parish-ink">{movement.person}</h3><p className="mb-0 mt-1 text-xs text-parish-muted">{movement.kind} <span aria-hidden="true">·</span> {movement.date}</p></div>
          </div>
          <p className={`m-0 ml-13 text-sm font-semibold sm:ml-0 ${movement.amount < 0 ? 'text-parish-medium' : 'text-parish-dark'}`}>
            {movement.amount < 0 ? '−' : '+'}{currency.format(Math.abs(movement.amount))}
          </p>
        </article>
      ))}
    </div>
  )
}
