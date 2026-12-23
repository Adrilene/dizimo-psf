-- Retry metadata and append-only records for each synchronization attempt.
alter table public.profile_auth_sync_queue
  add column next_attempt_at timestamptz not null default clock_timestamp(),
  add column reconcile_after timestamptz not null default clock_timestamp(),
  add column total_attempts bigint not null default 0 check (total_attempts >= 0),
  add column manual_retries integer not null default 0 check (manual_retries between 0 and 3);

-- Remove legacy entry points that did not accept or validate an active lease.
drop function public.finish_profile_auth_sync_job(uuid, uuid, uuid, bigint, boolean, text, text);

-- The two-argument overload from migration 006 remained after 007 added the four-argument RPC.
drop function if exists public.complete_profile_reactivation(uuid, uuid);

alter table public.profile_access_revocation_events
  add column superseded_by_event_id uuid references public.profile_access_revocation_events(id) on delete restrict,
  add column superseded_at timestamptz,
  add column supersession_reason text;

create or replace function public.guard_profile_access_revocation_event()
returns trigger language plpgsql set search_path = '' as $$
declare
  v_new jsonb;
  v_old jsonb;
begin
  if tg_op = 'DELETE' then
    raise exception 'Registros de auditoria são preservados' using errcode = '42501';
  end if;
  if new.id is distinct from old.id
    or new.actor_id is distinct from old.actor_id
    or new.target_user_id is distinct from old.target_user_id
    or new.auth_user_id is distinct from old.auth_user_id
    or new.operation is distinct from old.operation
    or new.created_at is distinct from old.created_at then
    raise exception 'A identidade do evento de auditoria é imutável' using errcode = '42501';
  end if;
  if old.operation_status = 'partial' and new.operation_status = 'superseded' then
    v_new := to_jsonb(new) - array['operation_status', 'completed_at', 'superseded_by_event_id', 'superseded_at', 'supersession_reason'];
    v_old := to_jsonb(old) - array['operation_status', 'completed_at', 'superseded_by_event_id', 'superseded_at', 'supersession_reason'];
    if v_new is distinct from v_old or new.superseded_by_event_id is null
      or new.superseded_at is null or new.supersession_reason is null then
      raise exception 'Falha parcial só pode receber metadados de substituição' using errcode = '42501';
    end if;
    return new;
  end if;
  if old.operation_status <> 'pending' then
    raise exception 'Evento de auditoria concluído é imutável' using errcode = '42501';
  end if;
  if new.operation_status = 'pending' then
    raise exception 'Atualização de auditoria deve concluir a operação' using errcode = '22023';
  end if;
  return new;
end;
$$;

create table public.profile_auth_sync_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles(id) on delete restrict,
  event_id uuid not null references public.profile_access_revocation_events(id) on delete restrict,
  attempt_no integer not null check (attempt_no > 0),
  started_at timestamptz not null default clock_timestamp(),
  completed_at timestamptz,
  auth_action text not null check (auth_action in ('ban', 'unban', 'verify')),
  auth_action_succeeded boolean,
  auth_action_error text,
  outcome text check (outcome in ('succeeded', 'failed', 'lease_expired', 'superseded', 'already_consistent')),
  unique (event_id, attempt_no)
);

alter table public.profile_auth_sync_attempts enable row level security;
revoke all on table public.profile_auth_sync_attempts from public, anon, authenticated;
revoke delete, truncate, references, trigger on table public.profile_auth_sync_attempts from service_role;
grant select, insert, update on table public.profile_auth_sync_attempts to service_role;

create table public.profile_auth_sync_recovery_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles(id) on delete restrict,
  target_user_id uuid not null references public.profiles(id) on delete restrict,
  event_id uuid not null references public.profile_access_revocation_events(id) on delete restrict,
  desired_active boolean not null,
  desired_version bigint not null,
  attempts_before integer not null,
  requested_at timestamptz not null default clock_timestamp()
);
alter table public.profile_auth_sync_recovery_events enable row level security;
revoke all on table public.profile_auth_sync_recovery_events from public, anon, authenticated;
revoke update, delete, truncate, references, trigger on table public.profile_auth_sync_recovery_events from service_role;
grant select, insert on table public.profile_auth_sync_recovery_events to service_role;

drop function public.manage_profile(text, uuid, text, text, public.profile_role, uuid, boolean);
create function public.manage_profile(
  p_operation text, p_user_id uuid, p_full_name text, p_username text,
  p_role public.profile_role, p_community_id uuid, p_active boolean
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_actor_role public.profile_role;
  v_actor_community_id uuid;
  v_actor_active boolean;
  v_target_role public.profile_role;
  v_target_community_id uuid;
  v_target_active boolean;
  v_target_version bigint;
  v_outbox_desired_active boolean;
  v_current_desired_active boolean;
  v_version bigint;
  v_event_id uuid;
  v_event_operation text;
begin
  if v_actor_id is null then raise exception 'Autenticação obrigatória' using errcode = '42501'; end if;
  select p.role, p.community_id, p.active into v_actor_role, v_actor_community_id, v_actor_active
    from public.profiles p where p.id = v_actor_id for share;
  if not coalesce(v_actor_active, false) or v_actor_role not in ('admin_paroquial', 'coordenador') then
    raise exception 'Perfil sem permissão para gerenciar usuários' using errcode = '42501';
  end if;
  if p_operation not in ('create', 'update') or p_user_id is null then
    raise exception 'Operação ou usuário inválido' using errcode = '22023';
  end if;
  if p_user_id = v_actor_id then raise exception 'Não é permitido alterar o próprio perfil por este fluxo' using errcode = '42501'; end if;
  if p_role is null or p_active is null or p_full_name is null or length(btrim(p_full_name)) = 0
    or p_username is null or length(btrim(p_username)) = 0 then
    raise exception 'Nome, username, papel e estado são obrigatórios' using errcode = '22023';
  end if;
  if p_role = 'admin_paroquial' then
    if v_actor_role <> 'admin_paroquial' or p_community_id is not null then
      raise exception 'Somente administrador paroquial pode atribuir esse papel' using errcode = '42501';
    end if;
  elsif p_community_id is null then
    raise exception 'Usuários operacionais precisam de comunidade' using errcode = '23514';
  elsif not exists (select 1 from public.communities c where c.id = p_community_id) then
    raise exception 'Comunidade não encontrada' using errcode = '23503';
  end if;
  if v_actor_role = 'coordenador' and p_community_id is distinct from v_actor_community_id then
    raise exception 'Coordenador só pode gerenciar usuários da própria comunidade' using errcode = '42501';
  end if;

  if p_operation = 'create' then
    if exists (select 1 from public.profiles p where p.id = p_user_id) then
      raise exception 'Usuário já possui perfil' using errcode = '23505';
    end if;
    insert into public.profiles (id, full_name, username, role, community_id, active)
    values (p_user_id, btrim(p_full_name), btrim(p_username), p_role, p_community_id, p_active);
    if p_active then
      return jsonb_build_object('user_id', p_user_id, 'operation', 'creation');
    end if;
    v_version := 0;
    v_event_operation := 'deactivation';
  else
    select p.role, p.community_id, p.active, p.management_version
      into v_target_role, v_target_community_id, v_target_active, v_version
      from public.profiles p where p.id = p_user_id for update;
    if not found then raise exception 'Perfil não encontrado' using errcode = 'P0002'; end if;
    if v_actor_role = 'coordenador'
      and (v_target_role = 'admin_paroquial' or v_target_community_id is distinct from v_actor_community_id) then
      raise exception 'Coordenador só pode gerenciar usuários da própria comunidade' using errcode = '42501';
    end if;
    select q.desired_active into v_outbox_desired_active
      from public.profile_auth_sync_queue q where q.user_id = p_user_id for update;
    v_current_desired_active := coalesce(v_outbox_desired_active, v_target_active);

    update public.profiles
       set full_name = btrim(p_full_name), username = btrim(p_username), role = p_role,
           community_id = p_community_id,
           active = case when p_active then (v_target_active and v_current_desired_active) else false end,
           management_version = management_version + case when p_active is distinct from v_current_desired_active then 1 else 0 end
     where id = p_user_id
     returning management_version into v_version;

    -- Only transitions between active and inactive require an Auth synchronization.
    if p_active is not distinct from v_current_desired_active then
      return jsonb_build_object(
        'user_id', p_user_id,
        'operation', case when p_active then 'profile_updated' else 'profile_updated_inactive' end,
        'management_version', v_version,
        'auth_sync_required', false
      );
    end if;
    v_event_operation := case when p_active then 'reactivation' else 'deactivation' end;
  end if;

  insert into public.profile_access_revocation_events (
    actor_id, target_user_id, auth_user_id, operation, management_version
  ) values (v_actor_id, p_user_id, p_user_id, v_event_operation, v_version)
  returning id into v_event_id;

  update public.profile_access_revocation_events e
     set operation_status = 'superseded',
         operation_error = case when e.operation_status = 'partial' then e.operation_error
           else 'Substituída por uma solicitação posterior antes da conclusão.' end,
         superseded_by_event_id = v_event_id,
         superseded_at = clock_timestamp(),
         supersession_reason = 'Uma solicitação posterior definiu outro estado desejado para este usuário.',
         completed_at = clock_timestamp()
   where e.id = (select q.event_id from public.profile_auth_sync_queue q where q.user_id = p_user_id)
     and e.id <> v_event_id and e.operation_status in ('pending', 'partial');

  insert into public.profile_auth_sync_queue as q (
    user_id, actor_id, event_id, desired_active, desired_version, state,
    lease_token, lease_until, attempts, last_error, next_attempt_at, reconcile_after, updated_at
  ) values (
    p_user_id, v_actor_id, v_event_id, p_active, v_version, 'pending',
    null, null, 0, null, clock_timestamp(), clock_timestamp(), clock_timestamp()
  )
  on conflict (user_id) do update
    set actor_id = excluded.actor_id,
        event_id = excluded.event_id,
        desired_active = excluded.desired_active,
        desired_version = excluded.desired_version,
        state = case when q.lease_token is not null and q.lease_until > clock_timestamp() then 'processing' else 'pending' end,
        lease_token = case when q.lease_token is not null and q.lease_until > clock_timestamp() then q.lease_token else null end,
        lease_until = case when q.lease_token is not null and q.lease_until > clock_timestamp() then q.lease_until else null end,
        attempts = 0,
        manual_retries = 0,
        last_error = null,
        next_attempt_at = clock_timestamp(),
        reconcile_after = clock_timestamp(),
        updated_at = clock_timestamp();

  return jsonb_build_object(
    'user_id', p_user_id, 'audit_event_id', v_event_id,
    'operation', v_event_operation, 'management_version', v_version, 'auth_sync_required', true
  );
end;
$$;

create or replace function public.claim_profile_auth_sync_job(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_job public.profile_auth_sync_queue%rowtype;
  v_profile_active boolean;
begin
  select q.* into v_job from public.profile_auth_sync_queue q
   where q.user_id = p_user_id
     and (
       (q.state = 'pending' and q.next_attempt_at <= clock_timestamp())
       or (q.state = 'processing' and q.lease_until <= clock_timestamp())
       or (q.state = 'failed' and q.attempts < 5 and q.next_attempt_at <= clock_timestamp())
       or (q.state = 'idle' and q.reconcile_after <= clock_timestamp())
     )
   for update skip locked;
  if not found then
    if exists (select 1 from public.profile_auth_sync_queue q where q.user_id = p_user_id and q.state = 'processing') then
      return jsonb_build_object('status', 'busy');
    end if;
    return jsonb_build_object('status', 'idle');
  end if;
  select p.active into v_profile_active from public.profiles p where p.id = p_user_id;
  if not found then return jsonb_build_object('status', 'missing_profile'); end if;
  update public.profile_auth_sync_queue
     set state = 'processing', lease_token = gen_random_uuid(),
         lease_until = clock_timestamp() + interval '5 minutes',
         attempts = attempts + 1, total_attempts = total_attempts + 1, updated_at = clock_timestamp()
   where user_id = p_user_id returning * into v_job;
  return jsonb_build_object(
    'status', 'claimed', 'user_id', v_job.user_id, 'event_id', v_job.event_id,
    'desired_active', v_job.desired_active, 'profile_active', v_profile_active,
    'desired_version', v_job.desired_version, 'lease_token', v_job.lease_token,
    'attempt_no', v_job.total_attempts
  );
end;
$$;

create or replace function public.complete_profile_reactivation(
  p_user_id uuid, p_event_id uuid, p_lease_token uuid, p_management_version bigint
)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_job public.profile_auth_sync_queue%rowtype;
  v_actor_role public.profile_role;
  v_actor_community_id uuid;
  v_actor_active boolean;
  v_target_role public.profile_role;
  v_target_community_id uuid;
  v_target_version bigint;
  v_target_active boolean;
begin
  select p.role, p.community_id, p.management_version, p.active
    into v_target_role, v_target_community_id, v_target_version, v_target_active
    from public.profiles p where p.id = p_user_id for update;
  if not found then raise exception 'Perfil não encontrado' using errcode = 'P0002'; end if;
  select q.* into v_job from public.profile_auth_sync_queue q where q.user_id = p_user_id for update;
  if not found or v_job.state <> 'processing' or v_job.lease_token <> p_lease_token
    or v_job.lease_until <= clock_timestamp() or v_job.event_id <> p_event_id
    or not v_job.desired_active or v_job.desired_version <> p_management_version then
    raise exception 'Lease de reativação inválido, expirado ou obsoleto' using errcode = '42501';
  end if;
  select p.role, p.community_id, p.active into v_actor_role, v_actor_community_id, v_actor_active
    from public.profiles p join public.profile_access_revocation_events e on e.actor_id = p.id
   where e.id = p_event_id and e.target_user_id = p_user_id and e.operation = 'reactivation'
     and e.operation_status in ('pending', 'partial') and e.management_version = p_management_version
   for share of p;
  if not coalesce(v_actor_active, false) or v_actor_role not in ('admin_paroquial', 'coordenador') then
    raise exception 'Ator original inativo ou sem permissão' using errcode = '42501';
  end if;
  if v_target_version <> p_management_version or v_target_active then
    raise exception 'Versão do perfil foi superada ou já está ativa' using errcode = '40001';
  end if;
  if v_actor_role = 'coordenador'
    and (v_target_role = 'admin_paroquial' or v_target_community_id is distinct from v_actor_community_id) then
    raise exception 'Coordenador só pode reativar usuários da própria comunidade' using errcode = '42501';
  end if;
  update public.profiles set active = true where id = p_user_id;
  return true;
end;
$$;

create or replace function public.finish_profile_auth_sync_job(
  p_user_id uuid, p_event_id uuid, p_lease_token uuid, p_management_version bigint,
  p_auth_action_succeeded boolean, p_auth_action_error text,
  p_profile_activation_error text, p_attempt_no integer, p_auth_action text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_job public.profile_auth_sync_queue%rowtype;
  v_profile_version bigint;
  v_profile_active boolean;
  v_event_operation text;
  v_status text;
  v_operation_error text;
  v_attempt_error text;
  v_success boolean;
  v_completed_at timestamptz := clock_timestamp();
begin
  select p.management_version, p.active into v_profile_version, v_profile_active
    from public.profiles p where p.id = p_user_id for update;
  if not found then
    update public.profile_auth_sync_attempts set completed_at = v_completed_at,
      auth_action_succeeded = false, auth_action_error = 'Perfil ausente durante finalização do lease.',
      outcome = 'lease_expired' where event_id = p_event_id and attempt_no = p_attempt_no;
    return jsonb_build_object('status', 'lease_lost');
  end if;
  select q.* into v_job from public.profile_auth_sync_queue q where q.user_id = p_user_id for update;
  if not found or v_job.state <> 'processing' or v_job.lease_token <> p_lease_token
    or v_job.lease_until <= v_completed_at then
    update public.profile_auth_sync_attempts set completed_at = v_completed_at,
      auth_action_succeeded = false, auth_action_error = 'Lease expirado ou substituído antes da finalização.',
      outcome = 'lease_expired' where event_id = p_event_id and attempt_no = p_attempt_no;
    return jsonb_build_object('status', 'lease_lost');
  end if;
  if v_job.event_id <> p_event_id or v_job.desired_version <> p_management_version
    or v_profile_version <> p_management_version then
    update public.profile_access_revocation_events set operation_status = 'superseded',
      operation_error = case when operation_status = 'partial' then operation_error
        else 'Operação superada por versão posterior; a outbox reconcilia o estado mais recente.' end,
      superseded_by_event_id = v_job.event_id,
      superseded_at = v_completed_at,
      supersession_reason = 'Uma solicitação posterior definiu outro estado desejado para este usuário.',
      session_revocation_status = case when operation_status = 'partial' then session_revocation_status
        when operation = 'deactivation' then 'unavailable_without_target_access_token' else 'not_applicable' end,
      session_error = case when operation_status = 'partial' then session_error
        when operation = 'deactivation' then 'A API de logout global exige o JWT do usuário-alvo.' else null end,
      completed_at = v_completed_at
      where id = p_event_id and operation_status in ('pending', 'partial');
    update public.profile_auth_sync_attempts set completed_at = v_completed_at,
      auth_action_succeeded = p_auth_action_succeeded, auth_action_error = p_auth_action_error,
      outcome = 'superseded' where user_id = p_user_id and attempt_no = p_attempt_no;
    update public.profile_auth_sync_queue set state = 'pending', lease_token = null, lease_until = null,
      next_attempt_at = v_completed_at, updated_at = v_completed_at where user_id = p_user_id;
    return jsonb_build_object('status', 'superseded');
  end if;

  v_success := p_auth_action_succeeded and p_profile_activation_error is null
    and v_profile_active is not distinct from v_job.desired_active;
  v_attempt_error := coalesce(
    p_auth_action_error,
    p_profile_activation_error,
    case when v_profile_active is distinct from v_job.desired_active then 'Estado do perfil diverge do estado desejado.' end
  );
  if v_success then
    update public.profile_auth_sync_attempts set completed_at = v_completed_at,
      auth_action_succeeded = true, auth_action_error = null,
      outcome = case when p_auth_action = 'verify' then 'already_consistent' else 'succeeded' end
      where user_id = p_user_id and attempt_no = p_attempt_no;
    update public.profile_auth_sync_queue set state = 'idle', synced_version = p_management_version,
      lease_token = null, lease_until = null, attempts = 0, last_error = null,
      next_attempt_at = v_completed_at, reconcile_after = v_completed_at + interval '1 minute',
      updated_at = v_completed_at where user_id = p_user_id;
    v_status := 'succeeded';
    v_operation_error := null;
  else
    v_status := 'partial';
    v_operation_error := coalesce(v_attempt_error, 'Sincronização Auth incompleta.');
    update public.profile_auth_sync_attempts set completed_at = v_completed_at,
      auth_action_succeeded = false, auth_action_error = v_operation_error,
      outcome = 'failed' where user_id = p_user_id and attempt_no = p_attempt_no;
    update public.profile_auth_sync_queue set
      state = case when attempts < 5 then 'pending' else 'failed' end,
      lease_token = null, lease_until = null, last_error = v_operation_error,
      next_attempt_at = v_completed_at + make_interval(secs => least(480, (60 * power(2, greatest(attempts - 1, 0)))::integer)),
      reconcile_after = v_completed_at + interval '1 minute', updated_at = v_completed_at
      where user_id = p_user_id;
  end if;

  select e.operation into v_event_operation from public.profile_access_revocation_events e where e.id = p_event_id;
  -- The first result is kept in the immutable operation event; retries are appended to the attempts table.
  update public.profile_access_revocation_events set operation_status = v_status,
    auth_action = p_auth_action, auth_action_succeeded = v_success,
    auth_action_error = v_attempt_error,
    auth_login_blocked = case when v_event_operation = 'deactivation' then v_success else null end,
    auth_error = case when v_event_operation = 'deactivation' then v_attempt_error else null end,
    session_revocation_status = case when v_event_operation = 'deactivation'
      then 'unavailable_without_target_access_token' else 'not_applicable' end,
    session_error = case when v_event_operation = 'deactivation'
      then 'A API de logout global exige o JWT do usuário-alvo.' else null end,
    operation_error = v_operation_error, completed_at = v_completed_at
    where id = p_event_id and operation_status = 'pending';
  return jsonb_build_object('status', v_status, 'profile_active', v_profile_active,
    'auth_action_succeeded', v_success, 'error', v_operation_error);
end;
$$;

create or replace function public.requeue_profile_auth_sync_job(p_user_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update public.profile_auth_sync_queue q set state = 'pending', lease_token = null, lease_until = null,
    next_attempt_at = clock_timestamp(), updated_at = clock_timestamp()
   where q.user_id = p_user_id and q.state = 'processing' and q.lease_until <= clock_timestamp();
  return found;
end;
$$;

create function public.admin_reprocess_profile_auth_sync(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_actor_role public.profile_role;
  v_actor_active boolean;
  v_profile_version bigint;
  v_queue public.profile_auth_sync_queue%rowtype;
  v_recovery_id uuid;
begin
  if v_actor_id is null then raise exception 'Autenticação obrigatória' using errcode = '42501'; end if;
  select p.role, p.active into v_actor_role, v_actor_active
    from public.profiles p where p.id = v_actor_id for share;
  if not coalesce(v_actor_active, false) or v_actor_role <> 'admin_paroquial' then
    raise exception 'Somente administrador paroquial ativo pode reprocessar a outbox' using errcode = '42501';
  end if;

  -- Keep the same profile-then-queue lock order used by manage_profile/finalizers.
  select p.management_version into v_profile_version
    from public.profiles p where p.id = p_user_id for update;
  if not found then raise exception 'Perfil-alvo não encontrado' using errcode = 'P0002'; end if;
  select q.* into v_queue from public.profile_auth_sync_queue q where q.user_id = p_user_id for update;
  if not found or v_queue.state <> 'failed' then
    raise exception 'Somente trabalhos failed podem ser reprocessados' using errcode = '22023';
  end if;
  if v_queue.lease_token is not null and v_queue.lease_until > clock_timestamp() then
    raise exception 'O trabalho possui lease ativo' using errcode = '55P03';
  end if;
  if v_queue.manual_retries >= 3 then
    raise exception 'Limite de reprocessamentos administrativos atingido' using errcode = '54000';
  end if;
  if v_queue.desired_version <> v_profile_version then
    raise exception 'A versão desejada da outbox está desatualizada' using errcode = '40001';
  end if;

  insert into public.profile_auth_sync_recovery_events (
    actor_id, target_user_id, event_id, desired_active, desired_version, attempts_before
  ) values (
    v_actor_id, p_user_id, v_queue.event_id, v_queue.desired_active,
    v_queue.desired_version, v_queue.attempts
  ) returning id into v_recovery_id;

  update public.profile_auth_sync_queue
     set state = 'pending', lease_token = null, lease_until = null,
         attempts = 0, manual_retries = manual_retries + 1,
         next_attempt_at = clock_timestamp(), last_error = null,
         updated_at = clock_timestamp()
   where user_id = p_user_id;
  return jsonb_build_object(
    'status', 'queued', 'recovery_event_id', v_recovery_id,
    'user_id', p_user_id, 'event_id', v_queue.event_id,
    'desired_active', v_queue.desired_active, 'desired_version', v_queue.desired_version,
    'manual_retries', v_queue.manual_retries + 1
  );
end;
$$;

revoke all on function public.claim_profile_auth_sync_job(uuid) from public, anon, authenticated;
grant execute on function public.claim_profile_auth_sync_job(uuid) to service_role;
revoke all on function public.finish_profile_auth_sync_job(uuid, uuid, uuid, bigint, boolean, text, text, integer, text) from public, anon, authenticated;
grant execute on function public.finish_profile_auth_sync_job(uuid, uuid, uuid, bigint, boolean, text, text, integer, text) to service_role;
revoke all on function public.requeue_profile_auth_sync_job(uuid) from public, anon, authenticated;
grant execute on function public.requeue_profile_auth_sync_job(uuid) to service_role;
revoke all on function public.admin_reprocess_profile_auth_sync(uuid) from public, anon;
grant execute on function public.admin_reprocess_profile_auth_sync(uuid) to authenticated;
revoke all on function public.complete_profile_reactivation(uuid, uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.complete_profile_reactivation(uuid, uuid, uuid, bigint) to service_role;
revoke all on function public.manage_profile(text, uuid, text, text, public.profile_role, uuid, boolean) from public, anon;
grant execute on function public.manage_profile(text, uuid, text, text, public.profile_role, uuid, boolean) to authenticated;

comment on table public.profile_auth_sync_attempts is
  'Retained per-attempt Auth verification and synchronization results; rows cannot be deleted by application roles.';

