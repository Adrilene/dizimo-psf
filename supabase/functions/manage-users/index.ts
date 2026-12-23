import { createClient } from 'npm:@supabase/supabase-js@2.121.0'
import { compensateInvitedUser, processProfileAuthQueue } from './workflow.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const authorization = req.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return json({ error: 'Autenticação obrigatória' }, 401)

  const token = authorization.slice('Bearer '.length)
  const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } })
  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(15000) }) },
  })
  const { data: authData, error: authError } = await caller.auth.getUser(token)
  if (authError || !authData.user) return json({ error: 'Sessão inválida' }, 401)

  const actorId = authData.user.id
  const { data: actor, error: actorError } = await admin.from('profiles')
    .select('role,community_id,active').eq('id', actorId).maybeSingle()
  if (actorError || !actor?.active || !['admin_paroquial', 'coordenador'].includes(actor.role)) {
    return json({ error: 'Perfil sem permissão ou inativo' }, 403)
  }

  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'JSON inválido' }, 400) }
  const operation = body.operation
  const targetId = typeof body.user_id === 'string' ? body.user_id : undefined
  if (operation !== 'create' && operation !== 'update') return json({ error: 'Operação inválida' }, 400)
  if (operation === 'update' && !targetId) return json({ error: 'user_id obrigatório' }, 400)
  if (targetId === actorId) return json({ error: 'Não é permitido gerenciar o próprio perfil' }, 403)

  let userId = targetId
  if (operation === 'create') {
    if (typeof body.email !== 'string' || !body.email.includes('@')) return json({ error: 'E-mail inválido' }, 400)
    const { data, error } = await admin.auth.admin.inviteUserByEmail(body.email)
    if (error || !data.user) return json({ error: error?.message ?? 'Não foi possível criar convite' }, 400)
    userId = data.user.id
  }

  const { data: result, error: rpcError } = await caller.rpc('manage_profile', {
    p_operation: operation,
    p_user_id: userId,
    p_full_name: body.full_name,
    p_username: body.username,
    p_role: body.role,
    p_community_id: body.community_id ?? null,
    p_active: body.active,
  })

  if (rpcError) {
    if (operation === 'create' && userId) {
      const compensation = await compensateInvitedUser(admin, actorId, userId, rpcError.message)
      const recoveryRequired = !compensation.compensated || compensation.auditError !== null
      if (recoveryRequired) console.error('Invite compensation requires administrative recovery', compensation)
      return json({
        error: 'A criação do perfil falhou após o convite no Auth.',
        profile_error: compensation.profileError,
        auth_user_id: compensation.authUserId,
        auth_user_deleted: compensation.compensated,
        compensation_error: compensation.deleteError,
        audit_event_id: compensation.auditEventId,
        audit_error: compensation.auditError,
        recovery_required: recoveryRequired,
        operation_status: recoveryRequired ? 'partial' : 'compensated',
      }, recoveryRequired ? 202 : 400)
    }
    return json({ error: rpcError.message }, rpcError.code === '42501' ? 403 : 400)
  }

  const resultRecord = asRecord(result)
  const eventId = typeof resultRecord.audit_event_id === 'string' ? resultRecord.audit_event_id : null
  const userResultId = typeof resultRecord.user_id === 'string' ? resultRecord.user_id : userId
  if (!userResultId) return json({ error: 'RPC retornou resultado sem user_id', partial: true }, 202)

  const needsAuthSync = resultRecord.auth_sync_required === true
  if (!needsAuthSync) {
    return json({ user_id: userResultId, profile_active: body.active, operation_status: 'succeeded' }, operation === 'create' ? 201 : 200)
  }
  if (!eventId) {
    console.error('Profile operation has no audit event ID', { actorId, userId: userResultId, operation })
    return json({ user_id: userResultId, profile_active: body.active, operation_status: 'partial', error: 'RPC não retornou o ID da auditoria.' }, 202)
  }

  const authResult = await processProfileAuthQueue(admin, userResultId, eventId)
  const actualProfileActive = authResult.latestProfileActive

  if (authResult.auditError) {
    console.error('Auth action completed but exact audit event could not be finalized', {
      actorId, userId: userResultId, eventId, authError: authResult.authError, auditError: authResult.auditError,
    })
    return json({
      user_id: userResultId,
      audit_event_id: eventId,
      profile_active: actualProfileActive,
      auth_action: authResult.authAction,
      auth_action_succeeded: authResult.authActionSucceeded,
      operation_status: 'partial',
      error: authResult.auditError,
    }, 202)
  }

  const complete = authResult.operationStatus === 'succeeded'
  return json({
    user_id: userResultId,
    audit_event_id: eventId,
    profile_active: actualProfileActive,
    auth_action: authResult.authAction,
    auth_action_succeeded: authResult.authActionSucceeded,
    session_revocation: authResult.sessionRevocationStatus,
    operation_status: authResult.operationStatus,
    ...(authResult.authError ? { auth_error: authResult.authError } : {}),
    ...(authResult.profileActivationError ? { profile_activation_error: authResult.profileActivationError } : {}),
    ...(authResult.sessionError ? { session_note: authResult.sessionError } : {}),
  }, complete ? 200 : 202)
})

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? value as Record<string, unknown> : {}
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

