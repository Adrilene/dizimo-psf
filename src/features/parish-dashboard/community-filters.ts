import type { ParishCommunity } from './data/parish-dashboard.repository'

export type CommunityStatusFilter = 'all' | 'active' | 'inactive'

export function filterCommunities(
  communities: ParishCommunity[],
  query: string,
  status: CommunityStatusFilter,
) {
  const normalizedQuery = query.trim().toLocaleLowerCase('pt-BR')
  return communities.filter((community) => {
    const matchesName = community.name.toLocaleLowerCase('pt-BR').includes(normalizedQuery)
    const matchesStatus = status === 'all' || community.active === (status === 'active')
    return matchesName && matchesStatus
  })
}

export function formatCurrencyCents(cents: bigint) {
  const whole = cents / 100n
  const fraction = String(cents % 100n).padStart(2, '0')
  return `R$ ${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 }).format(whole)},${fraction}`
}

export function formatCompetence(competence: string) {
  const [year, month] = competence.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' })
    .format(new Date(year, month - 1, 1))
}
