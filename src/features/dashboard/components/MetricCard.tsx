import type { DashboardMetric } from '../model/dashboard.types'

type MetricCardProps = {
  metric: DashboardMetric
  emphasis?: boolean
}

export function MetricCard({ metric, emphasis = false }: MetricCardProps) {
  const formattedValue = new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(metric.value)

  return (
    <article className={`rounded-2xl border p-5 sm:p-6 ${emphasis ? 'border-parish-dark bg-parish-dark text-white' : 'border-parish-line bg-white text-parish-ink'}`}>
      <h3 className={`m-0 text-sm font-medium ${emphasis ? 'text-white/85' : 'text-parish-muted'}`}>{metric.label}</h3>
      <p className="mb-1 mt-4 break-words text-2xl font-semibold tracking-tight sm:text-[1.75rem]">{formattedValue}</p>
      <p className={`m-0 text-xs leading-5 ${emphasis ? 'text-white/75' : 'text-parish-muted'}`}>{metric.description}</p>
    </article>
  )
}
