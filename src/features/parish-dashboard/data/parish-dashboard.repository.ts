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
  initialBalance: CommunityInitialBalance | null
  correctionHistory: CommunityInitialBalanceCorrection[] | null
}

export interface CommunityInitialBalance {
  id: string
  principalCents: bigint
  donationsCents: bigint
  referenceDate: string
  notes: string | null
  registeredAt: string
}

export interface CommunityInitialBalanceCorrection {
  id: string
  previousPrincipalCents: bigint
  newPrincipalCents: bigint
  previousDonationsCents: bigint
  newDonationsCents: bigint
  reason: string
  status: 'applied' | 'pending_after_closing'
  createdAt: string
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

  const [openingResult, correctionResult] = await Promise.all([
    client.from('community_initial_balances')
      .select('id,principal_balance::text,donation_balance::text,reference_date,notes,registered_at')
      .eq('community_id', communityId)
      .abortSignal(signal)
      .maybeSingle(),
    client.from('community_initial_balance_corrections')
      .select('id,previous_principal_balance::text,new_principal_balance::text,previous_donation_balance::text,new_donation_balance::text,reason,status,created_at')
      .eq('community_id', communityId)
      .order('created_at', { ascending: false })
      .abortSignal(signal),
  ])

  if (openingResult.error) throw openingResult.error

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

  const initialBalance = openingResult.data ? {
    id: openingResult.data.id,
    principalCents: textAmountToCents(openingResult.data.principal_balance),
    donationsCents: textAmountToCents(openingResult.data.donation_balance),
    referenceDate: openingResult.data.reference_date,
    notes: openingResult.data.notes,
    registeredAt: openingResult.data.registered_at,
  } : null
  const correctionHistory = correctionResult.error ? null : (correctionResult.data ?? []).map((row: {
    id: string
    previous_principal_balance: string
    new_principal_balance: string
    previous_donation_balance: string
    new_donation_balance: string
    reason: string
    status: 'applied' | 'pending_after_closing'
    created_at: string
  }) => ({
    id: row.id,
    previousPrincipalCents: textAmountToCents(row.previous_principal_balance),
    newPrincipalCents: textAmountToCents(row.new_principal_balance),
    previousDonationsCents: textAmountToCents(row.previous_donation_balance),
    newDonationsCents: textAmountToCents(row.new_donation_balance),
    reason: row.reason,
    status: row.status,
    createdAt: row.created_at,
  }))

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
    initialBalance,
    correctionHistory,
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

function textAmountToCents(amount: string) {
  const [whole, fraction = ''] = amount.split('.')
  if (!/^\d+$/.test(whole) || !/^\d{0,2}$/.test(fraction)) {
    throw new Error('O banco retornou um valor monetário inválido.')
  }
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}

export function decimalFromCents(cents: bigint) {
  if (cents < 0n) throw new Error('Valor negativo não permitido.')
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

export async function registerCommunityInitialBalance(input: {
  communityId: string
  principalCents: bigint
  donationsCents: bigint
  referenceDate: string
  notes: string
}) {
  const client = getSupabaseClient()
  if (!client) throw new Error('A conexão com o Supabase não está configurada.')
  const { data, error } = await client.rpc('register_community_initial_balance', {
    p_community_id: input.communityId,
    p_principal_balance: decimalFromCents(input.principalCents),
    p_donation_balance: decimalFromCents(input.donationsCents),
    p_reference_date: input.referenceDate,
    p_notes: input.notes.trim() || null,
  })
  if (error) throw error
  return data
}

export async function correctCommunityInitialBalance(input: {
  communityId: string
  principalCents: bigint
  donationsCents: bigint
  reason: string
}) {
  const client = getSupabaseClient()
  if (!client) throw new Error('A conexão com o Supabase não está configurada.')
  const { data, error } = await client.rpc('correct_community_initial_balance', {
    p_community_id: input.communityId,
    p_principal_balance: decimalFromCents(input.principalCents),
    p_donation_balance: decimalFromCents(input.donationsCents),
    p_reason: input.reason.trim(),
  })
  if (error) throw error
  return data
}
