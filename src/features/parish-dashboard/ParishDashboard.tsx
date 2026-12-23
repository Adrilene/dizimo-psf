import { useEffect, useMemo, useState } from 'react'
import { filterCommunities, formatCompetence, formatCurrencyCents, type CommunityStatusFilter } from './community-filters'
import { loadParishDashboardData, type ParishDashboardData, type ParishCommunity } from './data/parish-dashboard.repository'

type ParishDashboardLoader = typeof loadParishDashboardData

const unavailable = 'Dados ainda não disponíveis'
const unsupportedIndicators = [
  'Saldo principal consolidado',
  'Saldo de doações consolidado',
  'Total de ofertas no mês',
  'Total de despesas no mês',
  'Repasses pendentes',
  'Competências pendentes de fechamento',
]
const emptyCommunities: ParishCommunity[] = []

function currentCompetence() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
}

function MetricCard({ label, value, description }: { label: string; value: string; description?: string }) {
  const isUnavailable = value === unavailable
  return (
    <article className={`min-h-32 rounded-2xl border p-4 sm:p-5 ${isUnavailable ? 'border-parish-line bg-parish-highlight/70' : 'border-parish-line bg-white'}`}>
      <h3 className="m-0 text-xs font-medium leading-5 text-parish-muted">{label}</h3>
      <p className={`mb-0 mt-3 text-xl font-semibold tracking-tight ${isUnavailable ? 'text-parish-muted' : 'text-parish-dark'}`}>{value}</p>
      {description && <p className="mb-0 mt-2 text-xs leading-5 text-parish-muted">{description}</p>}
    </article>
  )
}

function CommunityCard({ community, titheCents }: {
  community: ParishCommunity
  titheCents: bigint | undefined
}) {
  return (
    <a
      href={`#comunidade/${encodeURIComponent(community.id)}`}
      aria-label={`Abrir detalhes de ${community.name}`}
      className="block w-full rounded-2xl border border-parish-line bg-white p-4 text-left transition-colors hover:bg-parish-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-parish-dark"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-parish-ink">{community.name}</span>
          <span className="mt-1 block truncate text-xs text-parish-muted">{community.patronSaint ? `Padroeiro: ${community.patronSaint}` : 'Padroeiro não informado'}</span>
        </span>
        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${community.active ? 'bg-[#E6EEE4] text-[#34543A]' : 'bg-parish-sand text-parish-dark'}`}>
          {community.active ? 'Ativa' : 'Inativa'}
        </span>
      </span>
      <span className="mt-4 grid gap-3 border-t border-parish-line/80 pt-3 text-xs sm:grid-cols-2">
        <span>
          <span className="block text-parish-muted">Dízimos válidos no mês</span>
          <span className="mt-1 block font-semibold text-parish-dark">{titheCents === undefined ? unavailable : formatCurrencyCents(titheCents)}</span>
        </span>
        <span>
          <span className="block text-parish-muted">Implantação financeira</span>
          <span className="mt-1 block font-medium text-parish-muted">{unavailable}</span>
        </span>
      </span>
      <span className="mt-4 inline-flex text-xs font-semibold text-parish-medium">Ver detalhes <span aria-hidden="true" className="ml-1">→</span></span>
    </a>
  )
}

export function ParishDashboard({ loadData = loadParishDashboardData }: { loadData?: ParishDashboardLoader }) {
  const [competence, setCompetence] = useState(currentCompetence)
  const [loadState, setLoadState] = useState<{
    competence: string
    status: 'loading' | 'ready' | 'error'
    data: ParishDashboardData | null
    error: string | null
  }>(() => ({ competence: currentCompetence(), status: 'loading', data: null, error: null }))
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<CommunityStatusFilter>('all')

  useEffect(() => {
    const controller = new AbortController()

    void loadData(competence, controller.signal)
      .then((nextData) => {
        if (controller.signal.aborted) return
        setLoadState({ competence, status: 'ready', data: nextData, error: null })
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoadState({ competence, status: 'error', data: null, error: 'Não foi possível carregar os dados do banco. Tente novamente.' })
        }
      })

    return () => controller.abort()
  }, [competence, loadData])

  const isCurrentRequest = loadState.competence === competence
  const loading = !isCurrentRequest || loadState.status === 'loading'
  const data = isCurrentRequest && loadState.status === 'ready' ? loadState.data : null
  const error = isCurrentRequest && loadState.status === 'error' ? loadState.error : null
  const communities = data?.communities ?? emptyCommunities
  const filteredCommunities = useMemo(
    () => filterCommunities(communities, search, statusFilter),
    [communities, search, statusFilter],
  )
  const activeCommunities = data?.communities.filter(({ active }) => active).length
  const inactiveCommunities = data?.communities.filter(({ active }) => !active).length
  const competenceLabel = formatCompetence(competence)

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <header id="visao-paroquial" className="rounded-[1.5rem] bg-parish-dark px-5 py-7 text-white sm:px-8 sm:py-9">
        <p className="mb-2 text-xs font-semibold uppercase tracking-[.15em] text-white/75">ADMINISTRAÇÃO PAROQUIAL</p>
        <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="m-0 text-2xl font-semibold tracking-tight sm:text-3xl">Visão paroquial</h1>
            <p className="mb-0 mt-2 text-sm text-white/80">Acompanhamento consolidado das comunidades cadastradas.</p>
          </div>
          <div className="w-full md:w-60">
            <label htmlFor="parish-competence" className="mb-1.5 block text-xs font-semibold text-white/90">Competência para dízimos</label>
            <input
              id="parish-competence"
              type="month"
              value={competence}
              onChange={(event) => setCompetence(event.target.value)}
              className="min-h-11 w-full rounded-xl border border-white/30 bg-white px-3 text-sm text-parish-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-parish-beige"
            />
          </div>
        </div>
      </header>

      {error && <p role="alert" className="m-0 rounded-xl border border-[#D9A6A0] bg-[#FAECEA] px-4 py-3 text-sm text-[#702C25]">{error}</p>}
      {loading && <p className="m-0 text-sm text-parish-muted" role="status">Carregando comunidades e dízimos…</p>}

      <section aria-labelledby="parish-metrics-title">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div><p className="mb-1 text-xs font-medium text-parish-medium">CONSOLIDADO</p><h2 id="parish-metrics-title" className="m-0 text-lg font-semibold text-parish-ink">Indicadores da paróquia</h2></div>
          <span className="text-xs text-parish-muted">{competenceLabel}</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <MetricCard label="Comunidades ativas" value={activeCommunities === undefined ? unavailable : String(activeCommunities)} />
          <MetricCard label="Comunidades inativas" value={inactiveCommunities === undefined ? unavailable : String(inactiveCommunities)} />
          <MetricCard label={`Total de dízimos válidos · ${competenceLabel}`} value={data?.monthlyTitheCents === null || !data ? unavailable : formatCurrencyCents(data.monthlyTitheCents)} description="Soma das contribuições válidas registradas no mês." />
          {unsupportedIndicators.map((label) => <MetricCard key={label} label={label} value={unavailable} />)}
        </div>
      </section>

      <section id="paroquia-comunidades" aria-labelledby="communities-title">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div><p className="mb-1 text-xs font-medium text-parish-medium">COMUNIDADES</p><h2 id="communities-title" className="m-0 text-lg font-semibold text-parish-ink">Cadastro paroquial</h2></div>
          <span className="text-xs text-parish-muted">{data ? `${communities.length} cadastrada${communities.length === 1 ? '' : 's'}` : unavailable}</span>
        </div>
        <div className="mb-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem]">
          <div>
            <label htmlFor="community-search" className="mb-1.5 block text-xs font-semibold text-parish-ink">Pesquisar comunidade</label>
            <input id="community-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Digite o nome" className="min-h-11 w-full rounded-xl border border-parish-line bg-white px-3 text-sm text-parish-ink outline-none focus-visible:border-parish-dark focus-visible:ring-2 focus-visible:ring-parish-beige" />
          </div>
          <div>
            <label htmlFor="community-status" className="mb-1.5 block text-xs font-semibold text-parish-ink">Situação</label>
            <select id="community-status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as CommunityStatusFilter)} className="min-h-11 w-full rounded-xl border border-parish-line bg-white px-3 text-sm text-parish-ink outline-none focus-visible:border-parish-dark focus-visible:ring-2 focus-visible:ring-parish-beige">
              <option value="all">Todas</option><option value="active">Ativas</option><option value="inactive">Inativas</option>
            </select>
          </div>
        </div>

        {!loading && !error && communities.length === 0 && <p className="m-0 rounded-2xl border border-parish-line bg-white px-4 py-6 text-center text-sm text-parish-muted">Nenhuma comunidade cadastrada no banco.</p>}
        {data && communities.length > 0 && filteredCommunities.length === 0 && <p className="m-0 rounded-2xl border border-parish-line bg-white px-4 py-6 text-center text-sm text-parish-muted">Nenhuma comunidade corresponde à pesquisa e ao filtro.</p>}
        {filteredCommunities.length > 0 && (
          <div className="grid gap-3 lg:grid-cols-2">
            {filteredCommunities.map((community) => (
              <CommunityCard
                key={community.id}
                community={community}
                titheCents={data?.monthlyTitheCents === null ? undefined : data?.monthlyTitheCentsByCommunity[community.id] ?? 0n}
              />
            ))}
          </div>
        )}
      </section>

      <section id="paroquia-pendencias" aria-labelledby="pending-title" className="rounded-2xl border border-parish-line bg-parish-highlight px-5 py-5 sm:px-6">
        <p className="mb-1 text-xs font-medium text-parish-medium">ACOMPANHAMENTO</p>
        <h2 id="pending-title" className="m-0 text-lg font-semibold text-parish-dark">Pendências</h2>
        <p className="mb-0 mt-2 max-w-3xl text-sm leading-6 text-parish-muted">O schema atual não possui registros de implantação financeira, confirmação de repasses, fechamento de competências ou divergências. Essas situações não podem ser identificadas sem tabelas próprias.</p>
        <ul className="mb-0 mt-4 grid gap-2 text-sm text-parish-dark sm:grid-cols-2">
          <li>Implantação financeira: {unavailable}</li>
          <li>Repasses pendentes ou divergentes: {unavailable}</li>
          <li>Competências pendentes de fechamento: {unavailable}</li>
        </ul>
      </section>
    </div>
  )
}
