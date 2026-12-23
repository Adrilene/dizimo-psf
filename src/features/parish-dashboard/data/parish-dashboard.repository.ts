import { getSupabaseClient } from '../../../lib/supabase/client'

const pageSize = 1000

export interface ParishCommunity {
  id: string
  name: string
  patronSaint: string | null
  address: string | null
  phone: string | null
  active: boolean
}

export interface ParishDashboardData {
  communities: ParishCommunity[]
  monthlyTitheCents: bigint | null
  monthlyTitheCentsByCommunity: Record<string, bigint>
}

export interface ParishCommunityDetailData {
  community: ParishCommunity
  monthlyTitheCents: bigint | null
}

export async function loadParishDashboardData(
  competence: string,
  signal: AbortSignal,
): Promise<ParishDashboardData> {
  const client = getSupabaseClient()
  if (!client) throw new Error('A conexão com o Supabase não está configurada.')

  const monthStart = `${competence}-01`
  const [year, month] = competence.split('-').map(Number)
  const nextMonth = new Date(Date.UTC(year, month, 1))
  const nextMonthStart = `${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, '0')}-01`

  const [communityResult, contributionResult] = await Promise.allSettled([
    client.from('communities')
      .select('id,name,patron_saint,address,phone,active')
      .order('name', { ascending: true })
      .abortSignal(signal),
    loadValidTitheRows(client, monthStart, nextMonthStart, signal),
  ])

  if (communityResult.status === 'rejected') throw communityResult.reason
  if (communityResult.value.error) throw communityResult.value.error

  const communities: ParishCommunity[] = (communityResult.value.data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    patronSaint: row.patron_saint,
    address: row.address,
    phone: row.phone,
    active: row.active,
  }))

  const monthlyTitheCentsByCommunity: Record<string, bigint> = {}
  if (contributionResult.status === 'fulfilled') {
    let monthlyTitheCents = 0n
    for (const row of contributionResult.value) {
      const cents = amountToCents(row.amount)
      monthlyTitheCents += cents
      monthlyTitheCentsByCommunity[row.community_id] = (monthlyTitheCentsByCommunity[row.community_id] ?? 0n) + cents
    }
    return { communities, monthlyTitheCents, monthlyTitheCentsByCommunity }
  }

  return { communities, monthlyTitheCents: null, monthlyTitheCentsByCommunity }
}

export async function loadParishCommunityDetail(
  communityId: string,
  competence: string,
  signal: AbortSignal,
): Promise<ParishCommunityDetailData | null> {
  const client = getSupabaseClient()
  if (!client) throw new Error('A conexão com o Supabase não está configurada.')

  const { data, error } = await client.from('communities')
    .select('id,name,patron_saint,address,phone,active')
    .eq('id', communityId)
    .abortSignal(signal)
    .maybeSingle()

  if (error) throw error
  if (!data) return null

  const [year, month] = competence.split('-').map(Number)
  const nextMonth = new Date(Date.UTC(year, month, 1))
  const monthStart = `${competence}-01`
  const nextMonthStart = `${nextMonth.getUTCFullYear()}-${String(nextMonth.getUTCMonth() + 1).padStart(2, '0')}-01`

  let monthlyTitheCents: bigint | null = null
  try {
    const rows = await loadValidTitheRows(client, monthStart, nextMonthStart, signal, communityId)
    monthlyTitheCents = rows.reduce((total, row) => total + amountToCents(row.amount), 0n)
  } catch {
    if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  }

  return {
    community: {
      id: data.id,
      name: data.name,
      patronSaint: data.patron_saint,
      address: data.address,
      phone: data.phone,
      active: data.active,
    },
    monthlyTitheCents,
  }
}

async function loadValidTitheRows(
  client: NonNullable<ReturnType<typeof getSupabaseClient>>,
  monthStart: string,
  nextMonthStart: string,
  signal: AbortSignal,
  communityId?: string,
) {
  const rows: Array<{ community_id: string; amount: number }> = []
  let expectedCount: number | null = null
  let offset = 0

  while (expectedCount === null || rows.length < expectedCount) {
    let query = client.from('tithe_contributions')
      .select('id,community_id,amount', { count: 'exact' })
      .eq('status', 'valid')
      .gte('contribution_date', monthStart)
      .lt('contribution_date', nextMonthStart)
    if (communityId) query = query.eq('community_id', communityId)
    const { data, count, error } = await query
      .order('id', { ascending: true })
      .range(offset, offset + pageSize - 1)
      .abortSignal(signal)

    if (error) throw error
    if (count === null) throw new Error('Não foi possível conferir a quantidade de dízimos.')
    expectedCount = count
    rows.push(...(data ?? []).map((row) => ({ community_id: row.community_id, amount: row.amount })))
    if (!data?.length || rows.length >= expectedCount) break
    offset += data.length
  }

  if (rows.length < (expectedCount ?? 0)) {
    throw new Error('Não foi possível carregar todos os dízimos da competência.')
  }

  return rows
}

function amountToCents(amount: number) {
  const [whole, fraction = ''] = String(amount).split('.')
  if (!/^\d+$/.test(whole) || !/^\d{0,2}$/.test(fraction)) {
    throw new Error('O banco retornou um valor de dízimo inválido.')
  }
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}
