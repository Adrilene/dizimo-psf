type FinancialStatusCardProps = {
  title: string
  value: string
  description: string
  symbol: string
}

export function FinancialStatusCard({ title, value, description, symbol }: FinancialStatusCardProps) {
  return (
    <article className="rounded-2xl border border-parish-line bg-white p-5 sm:p-6">
      <div className="flex items-start gap-3"><span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-parish-highlight text-lg text-parish-dark">{symbol}</span><div className="min-w-0"><h3 className="m-0 text-sm font-medium text-parish-muted">{title}</h3><p className="mb-1 mt-2 text-base font-semibold leading-snug text-parish-ink">{value}</p><p className="m-0 text-xs leading-5 text-parish-muted">{description}</p></div></div>
    </article>
  )
}
