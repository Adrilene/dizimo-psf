import type { ReactNode } from 'react'
import type { AuthProfile } from '../../features/auth/auth.types'

const roleLabels = {
  admin_paroquial: 'Administrador paroquial',
  coordenador: 'Coordenador',
  tesoureiro: 'Tesoureiro',
  consulta: 'Consulta',
} satisfies Record<AuthProfile['role'], string>

const communityNavItems = [
  { label: 'Visão geral', icon: '⌂', href: '#inicio', active: true },
  { label: 'Comunidade', icon: '◎', href: '#inicio', active: false },
  { label: 'Relatórios', icon: '▤', href: '#inicio', active: false },
]
const parishNavItems = [
  { label: 'Visão paroquial', icon: '⌂', href: '#visao-paroquial', active: true },
  { label: 'Comunidades', icon: '◎', href: '#paroquia-comunidades', active: false },
  { label: 'Pendências', icon: '▤', href: '#paroquia-pendencias', active: false },
]

export function DashboardLayout({
  children,
  profile,
  onSignOut,
  variant = 'community',
}: {
  children: ReactNode
  profile: AuthProfile
  onSignOut: () => Promise<void>
  variant?: 'community' | 'parish'
}) {
  const canOpenOwnCommunity = profile.communityId !== null
    && (profile.role === 'coordenador' || profile.role === 'tesoureiro')
  const navItems = variant === 'parish'
    ? parishNavItems
    : communityNavItems.map((item) => item.label === 'Comunidade' && canOpenOwnCommunity
      ? { ...item, href: `#comunidade/${encodeURIComponent(profile.communityId as string)}` }
      : item)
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
          {navItems.map((item) => <a key={item.label} href={item.href} aria-current={item.active ? 'page' : undefined} className={`flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${item.active ? 'bg-parish-sand font-medium text-parish-dark' : 'text-parish-medium hover:bg-parish-highlight hover:text-parish-ink'}`}><span className="grid size-6 place-items-center text-lg" aria-hidden="true">{item.icon}</span>{item.label}</a>)}
        </nav>
        <div className="mt-auto hidden rounded-2xl bg-parish-highlight p-4 lg:block"><span className="text-xs font-semibold text-parish-dark">{variant === 'parish' ? 'Visão paroquial' : 'Estrutura inicial'}</span><p className="mb-0 mt-1 text-xs leading-relaxed text-parish-muted">{variant === 'parish' ? 'Acompanhamento das comunidades cadastradas.' : 'Um espaço preparado para apoiar a organização da comunidade.'}</p></div>
      </aside>
      <main id="inicio" className="min-w-0 flex-1 px-5 py-7 sm:px-8 lg:px-12 lg:py-10">
        <header className="mx-auto mb-7 flex max-w-7xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-parish-line bg-white px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <p className="m-0 truncate text-sm font-semibold text-parish-ink">{profile.fullName}</p>
            <p className="mb-0 mt-0.5 truncate text-xs text-parish-muted">{roleLabels[profile.role]} · {profile.communityName ?? 'Administração paroquial'}</p>
          </div>
          <button
            type="button"
            onClick={() => { void onSignOut() }}
            className="min-h-10 rounded-xl border border-parish-line px-3 text-sm font-medium text-parish-dark transition-colors hover:bg-parish-highlight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-parish-dark"
          >
            Sair
          </button>
        </header>
        {children}
      </main>
    </div>
  )
}
