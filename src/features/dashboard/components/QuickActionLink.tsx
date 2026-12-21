type QuickActionLinkProps = {
  label: string
  symbol: string
}

export function QuickActionLink({ label, symbol }: QuickActionLinkProps) {
  return (
    <a
      href="#recursos-em-desenvolvimento"
      className="group flex min-h-20 items-center gap-3 rounded-2xl border border-parish-line bg-white p-4 transition-colors hover:border-parish-medium hover:bg-parish-highlight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-parish-dark"
      aria-describedby="quick-actions-note"
    >
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-parish-sand text-lg font-medium text-parish-dark">{symbol}</span>
      <span className="min-w-0"><span className="block text-sm font-semibold text-parish-ink">{label}</span><span className="mt-1 block text-xs text-parish-muted">Ainda não implementado</span></span>
    </a>
  )
}
