import type { ReactNode } from 'react'

const navItems = [
  { label: 'Visão geral', icon: '⌂', active: true },
  { label: 'Comunidade', icon: '◎', active: false },
  { label: 'Relatórios', icon: '▤', active: false },
]

export function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-parish-cream text-parish-ink lg:flex">
      <aside className="flex w-full flex-col border-b border-parish-line bg-parish-cream px-5 py-4 lg:min-h-screen lg:w-64 lg:border-b-0 lg:border-r lg:px-6 lg:py-8">
        <a className="flex items-center gap-3 lg:flex-col lg:gap-3" href="#inicio" aria-label="Dízimo PSF, início">
          <img
            src={`${import.meta.env.BASE_URL}images/logo-paroquia.png`}
            alt="Paróquia São Francisco de Assis — Conjunto Palmeiras"
            className="size-14 shrink-0 rounded-lg object-contain lg:size-32"
          />
          <span className="leading-tight lg:text-center"><strong className="block text-sm font-semibold text-parish-ink lg:text-base">Dízimo PSF</strong><span className="text-xs text-parish-muted">Painel da comunidade</span></span>
        </a>
        <p className="mb-3 mt-8 hidden text-[10px] font-semibold uppercase tracking-[.18em] text-parish-muted lg:block">Menu principal</p>
        <nav aria-label="Navegação principal" className="mt-4 flex gap-2 overflow-x-auto lg:mt-0 lg:flex-col">
          {navItems.map((item) => <a key={item.label} href="#inicio" aria-current={item.active ? 'page' : undefined} className={`flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${item.active ? 'bg-parish-sand font-medium text-parish-dark' : 'text-parish-medium hover:bg-parish-highlight hover:text-parish-ink'}`}><span className="grid size-6 place-items-center text-lg" aria-hidden="true">{item.icon}</span>{item.label}</a>)}
        </nav>
        <div className="mt-auto hidden rounded-2xl bg-parish-highlight p-4 lg:block"><span className="text-xs font-semibold text-parish-dark">Estrutura inicial</span><p className="mb-0 mt-1 text-xs leading-relaxed text-parish-muted">Um espaço preparado para apoiar a organização da comunidade.</p></div>
      </aside>
      <main id="inicio" className="min-w-0 flex-1 px-5 py-7 sm:px-8 lg:px-12 lg:py-10">
        <header className="mb-10 flex items-center justify-between gap-4"><div><p className="mb-1 text-xs font-medium text-parish-medium">PAINEL DA COMUNIDADE</p><h1 className="m-0 text-xl font-semibold tracking-tight sm:text-2xl">Visão geral</h1></div><div className="flex size-10 items-center justify-center rounded-full border border-parish-line bg-parish-sand text-sm font-semibold text-parish-dark" aria-label="Perfil">PS</div></header>
        {children}
      </main>
    </div>
  )
}
