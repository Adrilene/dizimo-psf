import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.121.0'

export type AuthWorkflowResult = {
  operationStatus: 'succeeded' | 'partial' | 'pending'
  authAction: string | null
  authActionSucceeded: boolean | null
  authError: string | null
  profileActivationError: string | null
  latestProfileActive: boolean | null
  sessionRevocationStatus: 'not_applicable' | 'unavailable_without_target_access_token' | null
  sessionError: string | null
  auditError: string | null
}

type AuthUpdater = (userId: string, active: boolean) => Promise<string | null>
type AuthStateReader = (userId: string) => Promise<{ active: boolean | null; error: string | null }>

/**
 * Processes one lease. Auth has no conditional version update, so the lease protects
 * database finalization, while periodic verification repairs an older delayed Auth write.
 */
export async function processProfileAuthQueue(
  admin: SupabaseClient,
  userId: string,
  expectedEventId?: string,
  authUpdater?: AuthUpdater,
  authStateReader?: AuthStateReader,
): Promise<AuthWorkflowResult> {
  const maxDrainSteps = 16
  for (let step = 0; step < maxDrainSteps; step += 1) {
    const { data: claimed, error: claimError } = await admin.rpc('claim_profile_auth_sync_job', { p_user_id: userId })
    if (claimError) return pendingResult(claimError.message)
    const job = asRecord(claimed)
    if (job.status === 'busy') return pendingResult('Outra execução possui o lease ativo para este usuário.')
    if (job.status === 'idle') {
      if (expectedEventId) return readAuditOutcome(admin, expectedEventId)
      return pendingResult(null)
    }
    if (job.status !== 'claimed' || typeof job.event_id !== 'string'
      || typeof job.lease_token !== 'string' || typeof job.desired_version !== 'number'
      || typeof job.desired_active !== 'boolean' || typeof job.attempt_no !== 'number') {
      return pendingResult('RPC retornou uma reivindicação de outbox inválida.')
    }

    const eventId = job.event_id
    const leaseToken = job.lease_token
    const version = job.desired_version
    const attemptNo = job.attempt_no
    const desiredActive = job.desired_active
    const profileActive = job.profile_active === true

    const before = await readAuthState(admin, userId, authStateReader)
    const authAction = before.error === null && before.active !== desiredActive
      ? desiredActive ? 'unban' : 'ban'
      : 'verify'
    const { error: attemptInsertError } = await admin.from('profile_auth_sync_attempts').insert({
      user_id: userId,
      event_id: eventId,
      attempt_no: attemptNo,
      auth_action: authAction,
    })
    if (attemptInsertError) return pendingResult(attemptInsertError.message)

    let authError = before.error
    let authActionSucceeded = false
    if (before.error === null && before.active === desiredActive) {
      authActionSucceeded = true
    } else if (before.error === null) {
      authError = await applyAuthState(admin, userId, desiredActive, authUpdater)
      if (authError === null) {
        const after = await readAuthState(admin, userId, authStateReader)
        if (after.error) authError = after.error
        else if (after.active !== desiredActive) authError = 'Auth não confirmou o estado solicitado após a atualização.'
        else authActionSucceeded = true
      }
    }

    let profileActivationError: string | null = null
    if (desiredActive && authActionSucceeded && !profileActive) {
      const { data, error } = await admin.rpc('complete_profile_reactivation', {
        p_user_id: userId,
        p_event_id: eventId,
        p_lease_token: leaseToken,
        p_management_version: version,
      })
      if (error) profileActivationError = error.message
      else if (data !== true) profileActivationError = 'RPC não confirmou a ativação do perfil.'
    }

    const { data: finished, error: finishError } = await admin.rpc('finish_profile_auth_sync_job', {
      p_user_id: userId,
      p_event_id: eventId,
      p_lease_token: leaseToken,
      p_management_version: version,
      p_auth_action_succeeded: authActionSucceeded,
      p_auth_action_error: authError,
      p_profile_activation_error: profileActivationError,
      p_attempt_no: attemptNo,
      p_auth_action: authAction,
    })
    if (finishError) return pendingResult(finishError.message)
    const completion = asRecord(finished)
    if (completion.status === 'superseded') continue
    if (completion.status === 'lease_lost') {
      await admin.rpc('requeue_profile_auth_sync_job', { p_user_id: userId })
      continue
    }
    if (completion.status !== 'succeeded' && completion.status !== 'partial') {
      return pendingResult('RPC não confirmou a conclusão do trabalho da outbox.')
    }
    if (expectedEventId) return readAuditOutcome(admin, expectedEventId)

    return {
      operationStatus: completion.status,
      authAction,
      authActionSucceeded,
      authError,
      profileActivationError,
      latestProfileActive: typeof completion.profile_active === 'boolean' ? completion.profile_active : null,
      sessionRevocationStatus: desiredActive ? 'not_applicable' : 'unavailable_without_target_access_token',
      sessionError: desiredActive ? null : 'Revogação global indisponível sem o JWT de acesso do usuário-alvo.',
      auditError: null,
    }
  }
  return pendingResult('A fila excedeu o limite desta execução; o worker periódico retomará a reconciliação.')
}

export async function processPendingProfileAuthQueue(admin: SupabaseClient, batchSize = 20) {
  const now = new Date().toISOString()
  const { data: rows, error } = await admin.from('profile_auth_sync_queue')
    .select('user_id')
    .or(`and(state.eq.pending,next_attempt_at.lte.${now}),and(state.eq.processing,lease_until.lte.${now}),and(state.eq.failed,attempts.lt.5,next_attempt_at.lte.${now}),and(state.eq.idle,reconcile_after.lte.${now})`)
    .order('updated_at').limit(batchSize)
  if (error) return { error: error.message, processed: [] as Array<{ user_id: string; result: AuthWorkflowResult }> }

  const processed: Array<{ user_id: string; result: AuthWorkflowResult }> = []
  for (const row of rows ?? []) {
    const userId = row.user_id as string
    processed.push({ user_id: userId, result: await processProfileAuthQueue(admin, userId) })
  }
  return { error: null, processed }
}

async function readAuthState(admin: SupabaseClient, userId: string, reader?: AuthStateReader) {
  if (reader) return reader(userId)
  try {
    const { data, error } = await admin.auth.admin.getUserById(userId)
    if (error || !data.user) return { active: null, error: error?.message ?? 'Usuário não encontrado no Supabase Auth.' }
    const banned = Boolean(data.user.banned_until && Date.parse(data.user.banned_until) > Date.now())
    return { active: !banned, error: null }
  } catch (error) {
    return { active: null, error: error instanceof Error ? error.message : String(error) }
  }
}

async function readAuditOutcome(admin: SupabaseClient, eventId: string): Promise<AuthWorkflowResult> {
  const { data, error } = await admin.from('profile_access_revocation_events')
    .select('operation_status,management_version,auth_action,auth_action_succeeded,auth_action_error,session_revocation_status,session_error,target_user_id')
    .eq('id', eventId).maybeSingle()
  if (error || !data) return pendingResult(error?.message ?? 'Evento de auditoria não encontrado.')
  if (data.operation_status === 'pending') return pendingResult(null)

  let effectiveStatus = data.operation_status
  let effectiveAuthAction = data.auth_action
  let effectiveAuthSucceeded = data.auth_action_succeeded
  let effectiveAuthError = data.auth_action_error
  if (effectiveStatus === 'partial' && data.target_user_id) {
    const { data: queue } = await admin.from('profile_auth_sync_queue')
      .select('state,synced_version').eq('user_id', data.target_user_id).maybeSingle()
    if (queue?.state === 'idle' && queue.synced_version >= data.management_version) {
      effectiveStatus = 'succeeded'
      const { data: latestAttempt } = await admin.from('profile_auth_sync_attempts')
        .select('auth_action,auth_action_succeeded,auth_action_error')
        .eq('event_id', eventId).order('attempt_no', { ascending: false }).limit(1).maybeSingle()
      effectiveAuthAction = latestAttempt?.auth_action ?? effectiveAuthAction
      effectiveAuthSucceeded = latestAttempt?.auth_action_succeeded ?? effectiveAuthSucceeded
      effectiveAuthError = latestAttempt?.auth_action_error ?? effectiveAuthError
    }
  }

  let latestProfileActive: boolean | null = null
  if (data.target_user_id) {
    const { data: profile } = await admin.from('profiles').select('active').eq('id', data.target_user_id).maybeSingle()
    latestProfileActive = profile?.active ?? null
  }
  return {
    operationStatus: effectiveStatus === 'succeeded' ? 'succeeded' : 'partial',
    authAction: effectiveAuthAction,
    authActionSucceeded: effectiveAuthSucceeded,
    authError: effectiveAuthError,
    profileActivationError: null,
    latestProfileActive,
    sessionRevocationStatus: data.session_revocation_status,
    sessionError: data.session_error,
    auditError: null,
  }
}

export async function compensateInvitedUser(admin: SupabaseClient, actorId: string, authUserId: string, profileError: string) {
  const deleteError = await deleteAuthUser(admin, authUserId)
  const compensated = deleteError === null
  try {
    const { data, error } = await admin.from('profile_access_revocation_events').insert({
      actor_id: actorId, target_user_id: null, auth_user_id: authUserId,
      operation: 'creation_compensation', operation_status: compensated ? 'compensated' : 'partial',
      auth_action: 'delete_invited_user', auth_action_succeeded: compensated,
      auth_action_error: deleteError, operation_error: `Criação do perfil falhou: ${profileError}`,
      session_revocation_status: 'not_applicable', session_error: null,
      completed_at: new Date().toISOString(),
    }).select('id').single()
    return { compensated, authUserId, profileError, deleteError, auditEventId: data?.id ?? null, auditError: error?.message ?? null }
  } catch (error) {
    return {
      compensated, authUserId, profileError, deleteError, auditEventId: null,
      auditError: error instanceof Error ? error.message : String(error),
    }
  }
}

function pendingResult(auditError: string | null): AuthWorkflowResult {
  return {
    operationStatus: 'pending', authAction: null, authActionSucceeded: null, authError: null,
    profileActivationError: null, latestProfileActive: null, sessionRevocationStatus: null,
    sessionError: null, auditError,
  }
}

async function applyAuthState(admin: SupabaseClient, userId: string, active: boolean, updater?: AuthUpdater): Promise<string | null> {
  try {
    return updater
      ? await updater(userId, active)
      : (await admin.auth.admin.updateUserById(userId, { ban_duration: active ? 'none' : '876000h' })).error?.message ?? null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

async function deleteAuthUser(admin: SupabaseClient, userId: string): Promise<string | null> {
  try {
    return (await admin.auth.admin.deleteUser(userId)).error?.message ?? null
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : {}
}
