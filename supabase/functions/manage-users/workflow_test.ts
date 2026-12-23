import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { compensateInvitedUser, processProfileAuthQueue } from './workflow.ts'

Deno.test('outbox serializes opposite operations and only completes after real Auth synchronization', async () => {
  const url = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  if (!url || !serviceKey || !anonKey) throw new Error('Defina SUPABASE_URL, SUPABASE_ANON_KEY e SUPABASE_SERVICE_ROLE_KEY do Supabase local.')
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)) {
    throw new Error('Este teste executa mutações reais somente contra Supabase local.')
  }

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  const suffix = `${Date.now()}-${crypto.randomUUID()}`
  const actorPassword = `Test-${crypto.randomUUID()}-aA1!`
  const createAuthUser = async (prefix: string, password = `Test-${crypto.randomUUID()}-aA1!`) => {
    const { data, error } = await admin.auth.admin.createUser({
      email: `${prefix}-${suffix}@test.invalid`, password, email_confirm: true,
    })
    if (error || !data.user) throw error ?? new Error(`Não criou usuário ${prefix}.`)
    return data.user
  }
  const actor = await createAuthUser('actor', actorPassword)
  const target = await createAuthUser('target')
  const coordinatorPassword = `Test-${crypto.randomUUID()}-cC1!`
  const coordinator = await createAuthUser('coordinator', coordinatorPassword)
  const communityId = crypto.randomUUID()
  const { error: communityError } = await admin.from('communities').insert({ id: communityId, name: `Workflow ${suffix}` })
  if (communityError) throw communityError
  const { error: profileError } = await admin.from('profiles').insert([
    { id: actor.id, full_name: 'Workflow actor', username: `actor-${suffix}`, role: 'admin_paroquial', community_id: null, active: true },
    { id: target.id, full_name: 'Workflow target', username: `target-${suffix}`, role: 'tesoureiro', community_id: communityId, active: true },
    { id: coordinator.id, full_name: 'Workflow coordinator', username: `coord-${suffix}`, role: 'coordenador', community_id: communityId, active: true },
  ])
  if (profileError) throw profileError

  const caller = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
  const { data: session, error: signInError } = await caller.auth.signInWithPassword({
    email: `actor-${suffix}@test.invalid`, password: actorPassword,
  })
  if (signInError || !session.session) throw signInError ?? new Error('Ator de teste não iniciou sessão.')
  const coordinatorCaller = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } })
  const { error: coordinatorSignInError } = await coordinatorCaller.auth.signInWithPassword({
    email: `coordinator-${suffix}@test.invalid`, password: coordinatorPassword,
  })
  if (coordinatorSignInError) throw coordinatorSignInError

  const update = async (active: boolean) => {
    const { data, error } = await caller.rpc('manage_profile', {
      p_operation: 'update', p_user_id: target.id, p_full_name: 'Workflow target',
      p_username: `target-${suffix}`, p_role: 'tesoureiro', p_community_id: communityId, p_active: active,
    })
    if (error || !data?.audit_event_id) throw error ?? new Error('RPC não retornou ID exato da auditoria.')
    return data as { audit_event_id: string; management_version: number }
  }
  const activeEdit = await caller.rpc('manage_profile', {
    p_operation: 'update', p_user_id: target.id, p_full_name: 'Workflow target edited',
    p_username: `target-${suffix}`, p_role: 'tesoureiro', p_community_id: communityId, p_active: true,
  })
  if (activeEdit.error || activeEdit.data?.auth_sync_required !== false || activeEdit.data?.audit_event_id) {
    throw activeEdit.error ?? new Error('Edição cadastral de perfil ativo criou sincronização Auth desnecessária.')
  }
  const profileActive = async () => {
    const { data, error } = await admin.from('profiles').select('active').eq('id', target.id).single()
    if (error) throw error
    return data.active as boolean
  }
  const authBanned = async () => {
    const { data, error } = await admin.auth.admin.getUserById(target.id)
    if (error || !data.user) throw error ?? new Error('Auth não retornou o usuário-alvo.')
    return Boolean(data.user.banned_until && Date.parse(data.user.banned_until) > Date.now())
  }
  const assertConsistent = async (expected: boolean, label: string) => {
    const actualProfile = await profileActive()
    const actualBan = await authBanned()
    if (actualProfile !== expected || actualBan === expected) {
      throw new Error(`${label}: perfil=${actualProfile}, Auth banido=${actualBan}, esperado ativo=${expected}.`)
    }
  }

  // Real Auth operations are performed by processProfileAuthQueue; only the failed call is injected.
  const deactivation = await update(false)
  const deactivated = await processProfileAuthQueue(admin, target.id, deactivation.audit_event_id)
  if (deactivated.operationStatus !== 'succeeded' || !deactivated.authActionSucceeded
    || deactivated.sessionRevocationStatus !== 'unavailable_without_target_access_token') {
    throw new Error(`Desativação com banimento real não foi classificada corretamente: ${JSON.stringify(deactivated)}`)
  }
  await assertConsistent(false, 'desativação com logout global indisponível')
  const inactiveEdit = await caller.rpc('manage_profile', {
    p_operation: 'update', p_user_id: target.id, p_full_name: 'Workflow target inactive edit',
    p_username: `target-${suffix}`, p_role: 'tesoureiro', p_community_id: communityId, p_active: false,
  })
  if (inactiveEdit.error || inactiveEdit.data?.auth_sync_required !== false || await profileActive()) {
    throw inactiveEdit.error ?? new Error('Edição de usuário inativo criou sync ou desbloqueou o perfil.')
  }

  const activationRequest = await update(true)
  const { error: directCompletionError } = await caller.rpc('complete_profile_reactivation', {
    p_user_id: target.id, p_event_id: activationRequest.audit_event_id,
    p_lease_token: crypto.randomUUID(), p_management_version: activationRequest.management_version,
  })
  if (!directCompletionError || directCompletionError.code !== '42501') {
    throw new Error('Cliente autenticado conseguiu chamar diretamente a conclusão da reativação.')
  }
  if (await profileActive()) throw new Error('A solicitação direta liberou o perfil antes da sincronização Auth.')
  const deactivateAfterPendingReactivation = await update(false)
  const pendingReactivationResult = await admin.from('profile_access_revocation_events')
    .select('operation_status').eq('id', activationRequest.audit_event_id).single()
  if (pendingReactivationResult.data?.operation_status !== 'superseded') {
    throw new Error('Reativação pendente não foi marcada como substituída pela desativação posterior.')
  }
  const deactivatedAfterPending = await processProfileAuthQueue(admin, target.id, deactivateAfterPendingReactivation.audit_event_id)
  if (deactivatedAfterPending.operationStatus !== 'succeeded') {
    throw new Error(`Desativação posterior à reativação pendente falhou: ${JSON.stringify(deactivatedAfterPending)}`)
  }
  await assertConsistent(false, 'reativação pendente seguida de desativação')

  const actualActivationRequest = await update(true)
  const reactivated = await processProfileAuthQueue(admin, target.id, actualActivationRequest.audit_event_id)
  if (reactivated.operationStatus !== 'succeeded' || !reactivated.authActionSucceeded) {
    throw new Error(`Reativação Auth real falhou: ${JSON.stringify(reactivated)}`)
  }
  await assertConsistent(true, 'reativação')

  // Integration scenario: an old real Auth ban call is deliberately delayed past lease expiry.
  let markOldCallStarted!: () => void
  let releaseOldCall!: () => void
  const oldCallStarted = new Promise<void>((resolve) => { markOldCallStarted = resolve })
  const oldCallGate = new Promise<void>((resolve) => { releaseOldCall = resolve })
  const staleDeactivation = await update(false)
  const delayedOldWorker = processProfileAuthQueue(admin, target.id, staleDeactivation.audit_event_id, async (userId, active) => {
    markOldCallStarted()
    await oldCallGate
    const result = await admin.auth.admin.updateUserById(userId, { ban_duration: active ? 'none' : '876000h' })
    return result.error?.message ?? null
  })
  await oldCallStarted
  const latestReactivation = await update(true)
  await admin.from('profile_auth_sync_queue').update({ lease_until: new Date(Date.now() - 1000).toISOString() })
    .eq('user_id', target.id)
  const latestWorker = await processProfileAuthQueue(admin, target.id, latestReactivation.audit_event_id)
  if (latestWorker.operationStatus !== 'succeeded') throw new Error('Operação posterior não concluiu após expiração do lease.')
  releaseOldCall()
  await delayedOldWorker
  // The old external call can still finish after the newer one. Force the periodic verification due now.
  await admin.from('profile_auth_sync_queue').update({ reconcile_after: new Date(Date.now() - 1000).toISOString() })
    .eq('user_id', target.id)
  const reconciliation = await processProfileAuthQueue(admin, target.id)
  if (reconciliation.operationStatus !== 'succeeded') {
    throw new Error(`Reconciliação posterior não corrigiu a chamada Auth atrasada: ${JSON.stringify(reconciliation)}`)
  }
  await assertConsistent(true, 'reconciliação após chamada Auth antiga atrasada')

  // Reactivation followed by deactivation while the target is already active.
  await update(true)
  const finalDeactivation = await update(false)
  const deactivateLast = await processProfileAuthQueue(admin, target.id, finalDeactivation.audit_event_id)
  if (deactivateLast.operationStatus !== 'succeeded') throw new Error(`Desativação mais recente falhou: ${JSON.stringify(deactivateLast)}`)
  await assertConsistent(false, 'reativação seguida de desativação')

  // Deactivation followed by reactivation: only latest desired state should win.
  await update(false)
  const finalReactivation = await update(true)
  const activateLast = await processProfileAuthQueue(admin, target.id, finalReactivation.audit_event_id)
  if (activateLast.operationStatus !== 'succeeded') throw new Error(`Reativação mais recente falhou: ${JSON.stringify(activateLast)}`)
  await assertConsistent(true, 'desativação seguida de reativação')

  // Two distinct operations race. Database row locks serialize versions and the final queued state is authoritative.
  const concurrent = await Promise.all([update(false), update(true)])
  if (concurrent[0].audit_event_id === concurrent[1].audit_event_id) throw new Error('Operações concorrentes compartilharam ID de auditoria.')
  const { data: targetProfile } = await admin.from('profiles').select('active,management_version').eq('id', target.id).single()
  const { data: queue } = await admin.from('profile_auth_sync_queue').select('desired_active,desired_version,event_id').eq('user_id', target.id).single()
  if (!targetProfile || !queue || queue.desired_version !== targetProfile.management_version) {
    throw new Error('A versão desejada da outbox não corresponde à versão final do perfil.')
  }
  const concurrentResult = await processProfileAuthQueue(admin, target.id, queue.event_id)
  if (concurrentResult.operationStatus !== 'succeeded') throw new Error(`Reconciliação concorrente falhou: ${JSON.stringify(concurrentResult)}`)
  await assertConsistent(queue.desired_active, 'operações concorrentes de tipos diferentes')

  // Explicit failure injection exercises error handling; it is never reported as Auth success.
  const failureTarget = await createAuthUser('failure')
  const { error: failureProfileError } = await admin.from('profiles').insert({
    id: failureTarget.id, full_name: 'Failure target', username: `failure-${suffix}`,
    role: 'tesoureiro', community_id: communityId, active: true,
  })
  if (failureProfileError) throw failureProfileError
  const failureRequest = await caller.rpc('manage_profile', {
    p_operation: 'update', p_user_id: failureTarget.id, p_full_name: 'Failure target',
    p_username: `failure-${suffix}`, p_role: 'tesoureiro', p_community_id: communityId, p_active: false,
  })
  if (failureRequest.error || !failureRequest.data?.audit_event_id) throw failureRequest.error ?? new Error('Sem evento de falha.')
  const injectedFailure = await processProfileAuthQueue(admin, failureTarget.id, failureRequest.data.audit_event_id, async () => 'falha Auth injetada')
  if (injectedFailure.operationStatus !== 'partial' || injectedFailure.authActionSucceeded !== false) {
    throw new Error(`Falha Auth não foi registrada como falha: ${JSON.stringify(injectedFailure)}`)
  }
  const { data: failedAudit } = await admin.from('profile_access_revocation_events')
    .select('operation_status,auth_action_succeeded,auth_action_error').eq('id', failureRequest.data.audit_event_id).single()
  if (failedAudit?.operation_status !== 'partial' || failedAudit.auth_action_succeeded !== false || !failedAudit.auth_action_error) {
    throw new Error('Auditoria não preservou o erro real da chamada Auth.')
  }
  const { data: failedQueue } = await admin.from('profile_auth_sync_queue').select('state,attempts').eq('user_id', failureTarget.id).single()
  if (failedQueue?.state !== 'pending' || failedQueue.attempts !== 1) {
    throw new Error('Falha de sincronização não foi enfileirada para retry limitado.')
  }
  await admin.from('profile_auth_sync_queue').update({ next_attempt_at: new Date(Date.now() - 1000).toISOString() })
    .eq('user_id', failureTarget.id)
  const recovered = await processProfileAuthQueue(admin, failureTarget.id, failureRequest.data.audit_event_id)
  if (recovered.operationStatus !== 'succeeded' || !recovered.authActionSucceeded) {
    throw new Error(`Retry real do Auth local não recuperou a sincronização: ${JSON.stringify(recovered)}`)
  }
  const { data: recoveredQueue } = await admin.from('profile_auth_sync_queue')
    .select('state,synced_version,total_attempts').eq('user_id', failureTarget.id).single()
  const { data: recoveredAuth } = await admin.auth.admin.getUserById(failureTarget.id)
  if (recoveredQueue?.state !== 'idle' || !recoveredAuth.user?.banned_until) {
    throw new Error('Retry não deixou o perfil e o Auth sincronizados no estado inativo.')
  }

  // Admin-only, bounded recovery path. State is forced to the terminal failure shape for this integration scenario.
  const { error: forceFailedError } = await admin.from('profile_auth_sync_queue').update({
    state: 'failed', attempts: 5, lease_token: null, lease_until: null, last_error: 'falha terminal sintética do cenário',
  }).eq('user_id', failureTarget.id)
  if (forceFailedError) throw forceFailedError
  const { error: coordinatorRecoveryError } = await coordinatorCaller.rpc('admin_reprocess_profile_auth_sync', {
    p_user_id: failureTarget.id,
  })
  if (!coordinatorRecoveryError || coordinatorRecoveryError.code !== '42501') {
    throw new Error('Coordenador conseguiu reprocessar uma fila failed.')
  }
  const { data: recoveryRequest, error: recoveryError } = await caller.rpc('admin_reprocess_profile_auth_sync', {
    p_user_id: failureTarget.id,
  })
  if (recoveryError || recoveryRequest?.status !== 'queued') {
    throw recoveryError ?? new Error(`Administrador paroquial não enfileirou a recuperação: ${JSON.stringify(recoveryRequest)}`)
  }
  const { data: recoveryAudit } = await admin.from('profile_auth_sync_recovery_events')
    .select('actor_id,target_user_id,desired_active,attempts_before').eq('id', recoveryRequest.recovery_event_id).single()
  const { data: afterRecoveryRequest } = await admin.from('profile_auth_sync_queue')
    .select('state,attempts,total_attempts,desired_active').eq('user_id', failureTarget.id).single()
  if (recoveryAudit?.actor_id !== actor.id || recoveryAudit.target_user_id !== failureTarget.id
    || recoveryAudit.attempts_before !== 5 || afterRecoveryRequest?.state !== 'pending'
    || recoveryAudit.desired_active !== false || afterRecoveryRequest.attempts !== 0
    || afterRecoveryRequest.total_attempts !== recoveredQueue?.total_attempts || afterRecoveryRequest.desired_active !== false) {
    throw new Error('A recuperação não preservou auditoria/tentativas ou definiu estado incorreto.')
  }
  const adminRecovered = await processProfileAuthQueue(admin, failureTarget.id, failureRequest.data.audit_event_id)
  if (adminRecovered.operationStatus !== 'succeeded') {
    throw new Error(`Reprocessamento administrativo real não sincronizou Auth: ${JSON.stringify(adminRecovered)}`)
  }
  await assertConsistent(false, 'recuperação administrativa final')

  const compensationUser = await createAuthUser('compensation')
  await admin.auth.admin.deleteUser(compensationUser.id)
  const compensation = await compensateInvitedUser(admin, actor.id, compensationUser.id, 'erro de perfil do cenário de falha')
  if (compensation.compensated || !compensation.deleteError || !compensation.auditEventId) {
    throw new Error(`Falha da compensação não foi auditada: ${JSON.stringify(compensation)}`)
  }
})

