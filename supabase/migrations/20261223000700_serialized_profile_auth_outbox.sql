-- Durable per-profile outbox. One lease serializes Auth writes for each target.
alter table public.profile_access_revocation_events
  drop constraint profile_access_revocation_events_operation_status_check,
  add constraint profile_access_revocation_events_operation_status_check
    check (operation_status in ('pending', 'succeeded', 'partial', 'failed', 'compensated', 'superseded'));

create table public.profile_auth_sync_queue (
  user_id uuid primary key references public.profiles (id) on delete restrict,
  actor_id uuid not null references public.profiles (id) on delete restrict,
  event_id uuid not null references public.profile_access_revocation_events (id) on delete restrict,
  desired_active boolean not null,
  desired_version bigint not null check (desired_version >= 0),
  state text not null default 'pending' check (state in ('pending', 'processing', 'idle', 'failed')),
  lease_token uuid,
  lease_until timestamptz,
  synced_version bigint not null default -1,
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  updated_at timestamptz not null default now(),
  constraint profile_auth_sync_queue_lease_check check (
    (state = 'processing' and lease_token is not null and lease_until is not null)
    or (state <> 'processing' and lease_token is null and lease_until is null)
  )
);

create index profile_auth_sync_queue_pending_idx
  on public.profile_auth_sync_queue (updated_at)
  where state = 'pending' or state = 'processing';

alter table public.profile_auth_sync_queue enable row level security;
revoke all on table public.profile_auth_sync_queue from public, anon, authenticated;
revoke delete, truncate, references, trigger on table public.profile_auth_sync_queue from service_role;
grant select, insert, update on table public.profile_auth_sync_queue to service_role;

-- Replace the profile RPC so state change, version, event and outbox enqueue commit atomically.
drop function public.manage_profile(text, uuid, text, text, public.profile_role, uuid, boolean);
create function public.manage_profile(
  p_operation text,
  p_user_id uuid,
  p_full_name text,
  p_username text,
  p_role public.profile_role,
  p_community_id uuid,
  p_active boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_actor_role public.profile_role;
  v_actor_community_id uuid;
  v_actor_active boolean;
  v_target_role public.profile_role;
  v_target_community_id uuid;
  v_target_active boolean;
  v_target_version bigint;
  v_event_id uuid;
  v_event_operation text;
  v_version bigint;
begin
  if v_actor_id is null then
    raise exception 'Autenticação obrigatória' using errcode = '42501';
  end if;
  select p.role, p.community_id, p.active
    into v_actor_role, v_actor_community_id, v_actor_active
    from public.profiles p where p.id = v_actor_id for share;
  if not coalesce(v_actor_active, false) or v_actor_role not in ('admin_paroquial', 'coordenador') then
    raise exception 'Perfil sem permissão para gerenciar usuários' using errcode = '42501';
  end if;
  if p_operation not in ('create', 'update') or p_user_id is null then
    raise exception 'Operação ou usuário inválido' using errcode = '22023';
  end if;
  if p_user_id = v_actor_id then
    raise exception 'Não é permitido alterar o próprio perfil por este fluxo' using errcode = '42501';
  end if;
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
    if not p_active then
      v_version := 0;
      v_event_operation := 'deactivation';
    else
      return jsonb_build_object('user_id', p_user_id, 'operation', 'creation');
    end if;
  else
    select p.role, p.community_id, p.active, p.management_version
      into v_target_role, v_target_community_id, v_target_active, v_target_version
      from public.profiles p where p.id = p_user_id for update;
    if not found then
      raise exception 'Perfil não encontrado' using errcode = 'P0002';
    end if;
    if v_actor_role = 'coordenador'
      and (v_target_role = 'admin_paroquial' or v_target_community_id is distinct from v_actor_community_id) then
      raise exception 'Coordenador só pode gerenciar usuários da própria comunidade' using errcode = '42501';
    end if;

    v_version := v_target_version + 1;
    update public.profiles
       set full_name = btrim(p_full_name), username = btrim(p_username), role = p_role,
           community_id = p_community_id,
           active = case when p_active and not v_target_active then false else p_active end,
           management_version = v_version
     where id = p_user_id;
    v_event_operation := case when p_active then 'reactivation' else 'deactivation' end;
  end if;

  insert into public.profile_access_revocation_events (
    actor_id, target_user_id, auth_user_id, operation, management_version
  ) values (v_actor_id, p_user_id, p_user_id, v_event_operation, v_version)
  returning id into v_event_id;

  insert into public.profile_auth_sync_queue as q (
    user_id, actor_id, event_id, desired_active, desired_version, state, lease_token, lease_until, last_error, updated_at
  ) values (p_user_id, v_actor_id, v_event_id, p_active, v_version, 'pending', null, null, null, clock_timestamp())
  on conflict (user_id) do update
    set actor_id = excluded.actor_id,
        event_id = excluded.event_id,
        desired_active = excluded.desired_active,
        desired_version = excluded.desired_version,
        state = case
          when q.lease_token is not null and q.lease_until > clock_timestamp() then 'processing'
          else 'pending'
        end,
        lease_token = case
          when q.lease_token is not null and q.lease_until > clock_timestamp() then q.lease_token
          else null
        end,
        lease_until = case
          when q.lease_token is not null and q.lease_until > clock_timestamp() then q.lease_until
          else null
        end,
        last_error = null,
        updated_at = clock_timestamp();

  return jsonb_build_object(
    'user_id', p_user_id,
    'audit_event_id', v_event_id,
    'operation', v_event_operation,
    'management_version', v_version
  );
end;
$$;

create or replace function public.claim_profile_auth_sync_job(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.profile_auth_sync_queue%rowtype;
begin
  select q.* into v_job
    from public.profile_auth_sync_queue q
   where q.user_id = p_user_id
     and (q.state = 'pending' or (q.state = 'processing' and q.lease_until <= clock_timestamp()))
   for update skip locked;
  if not found then
    if exists (select 1 from public.profile_auth_sync_queue q where q.user_id = p_user_id and q.state = 'processing') then
      return jsonb_build_object('status', 'busy');
    end if;
    return jsonb_build_object('status', 'idle');
  end if;

  update public.profile_auth_sync_queue
     set state = 'processing', lease_token = gen_random_uuid(),
         lease_until = clock_timestamp() + interval '5 minutes',
         attempts = attempts + 1, updated_at = clock_timestamp()
   where user_id = p_user_id
  returning * into v_job;
  return jsonb_build_object(
    'status', 'claimed', 'user_id', v_job.user_id, 'event_id', v_job.event_id,
    'desired_active', v_job.desired_active, 'desired_version', v_job.desired_version,
    'lease_token', v_job.lease_token
  );
end;
$$;

-- Only the service-role worker can assert that Auth completed before reactivation.
create or replace function public.complete_profile_reactivation(
  p_user_id uuid, p_event_id uuid, p_lease_token uuid, p_management_version bigint
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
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
  if not found then
    raise exception 'Perfil não encontrado' using errcode = 'P0002';
  end if;
  select q.* into v_job from public.profile_auth_sync_queue q where q.user_id = p_user_id for update;
  if not found or v_job.state <> 'processing' or v_job.lease_token <> p_lease_token
    or v_job.event_id <> p_event_id or not v_job.desired_active
    or v_job.desired_version <> p_management_version then
    raise exception 'Lease de reativação inválido ou obsoleto' using errcode = '42501';
  end if;

  select p.role, p.community_id, p.active
    into v_actor_role, v_actor_community_id, v_actor_active
    from public.profiles p
    join public.profile_access_revocation_events e on e.actor_id = p.id
   where e.id = p_event_id and e.target_user_id = p_user_id
     and e.operation = 'reactivation' and e.operation_status = 'pending'
     and e.management_version = p_management_version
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
  p_user_id uuid,
  p_event_id uuid,
  p_lease_token uuid,
  p_management_version bigint,
  p_auth_action_succeeded boolean,
  p_auth_action_error text,
  p_profile_activation_error text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_job public.profile_auth_sync_queue%rowtype;
  v_profile_version bigint;
  v_profile_active boolean;
  v_event_operation text;
  v_operation_status text;
  v_session_status text;
  v_session_error text;
  v_operation_error text;
begin
  select p.management_version, p.active into v_profile_version, v_profile_active
    from public.profiles p where p.id = p_user_id for update;
  if not found then
    return jsonb_build_object('status', 'lease_lost');
  end if;
  select q.* into v_job from public.profile_auth_sync_queue q where q.user_id = p_user_id for update;
  if not found or v_job.state <> 'processing' or v_job.lease_token <> p_lease_token then
    return jsonb_build_object('status', 'lease_lost');
  end if;

  if v_job.event_id <> p_event_id or v_job.desired_version <> p_management_version
    or v_profile_version <> p_management_version then
    select e.operation into v_event_operation
      from public.profile_access_revocation_events e where e.id = p_event_id;
    update public.profile_access_revocation_events
       set operation_status = 'superseded',
           auth_action = case when v_event_operation = 'reactivation' then 'unban' else 'ban' end,
           auth_action_succeeded = p_auth_action_succeeded,
           auth_action_error = p_auth_action_error,
           operation_error = 'Operação superada por uma versão posterior; a outbox processará o estado mais recente.',
           session_revocation_status = case when v_event_operation = 'reactivation' then 'not_applicable' else 'unavailable_without_target_access_token' end,
           session_error = case when v_event_operation = 'reactivation' then null else 'Revogação global não disponível sem o JWT do usuário-alvo.' end,
           completed_at = clock_timestamp()
     where id = p_event_id and operation_status = 'pending';
    update public.profile_auth_sync_queue
       set state = 'pending', lease_token = null, lease_until = null, updated_at = clock_timestamp()
     where user_id = p_user_id;
    return jsonb_build_object('status', 'superseded', 'latest_version', v_job.desired_version);
  end if;

  select e.operation into v_event_operation
    from public.profile_access_revocation_events e where e.id = p_event_id and e.operation_status = 'pending';
  v_session_status := case when v_job.desired_active then 'not_applicable' else 'unavailable_without_target_access_token' end;
  v_session_error := case when v_job.desired_active then null else 'A API de logout global exige o JWT do usuário-alvo.' end;
  if p_auth_action_succeeded and p_profile_activation_error is null then
    v_operation_status := 'succeeded';
    v_operation_error := null;
    update public.profile_auth_sync_queue
       set state = 'idle', synced_version = p_management_version, lease_token = null,
           lease_until = null, last_error = null, updated_at = clock_timestamp()
     where user_id = p_user_id;
  else
    v_operation_status := 'partial';
    v_operation_error := coalesce(p_auth_action_error, p_profile_activation_error, 'Sincronização Auth incompleta.');
    update public.profile_auth_sync_queue
       set state = 'failed', lease_token = null, lease_until = null,
           last_error = v_operation_error, updated_at = clock_timestamp()
     where user_id = p_user_id;
  end if;

  update public.profile_access_revocation_events
     set operation_status = v_operation_status,
         auth_action = case when v_job.desired_active then 'unban' else 'ban' end,
         auth_action_succeeded = p_auth_action_succeeded,
         auth_action_error = p_auth_action_error,
         auth_login_blocked = case when v_job.desired_active then null else p_auth_action_succeeded end,
         auth_error = case when v_job.desired_active then null else p_auth_action_error end,
         session_revocation_status = v_session_status,
         session_error = v_session_error,
         operation_error = v_operation_error,
         completed_at = clock_timestamp()
   where id = p_event_id and operation_status = 'pending';
  return jsonb_build_object(
    'status', v_operation_status,
    'profile_active', v_profile_active,
    'auth_action_succeeded', p_auth_action_succeeded,
    'session_revocation_status', v_session_status,
    'error', v_operation_error
  );
end;
$$;

create or replace function public.requeue_profile_auth_sync_job(p_user_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profile_auth_sync_queue q
     set state = case
           when q.lease_token is not null and q.lease_until > clock_timestamp() then 'processing'
           else 'pending'
         end,
         lease_token = case
           when q.lease_token is not null and q.lease_until > clock_timestamp() then q.lease_token
           else null
         end,
         lease_until = case
           when q.lease_token is not null and q.lease_until > clock_timestamp() then q.lease_until
           else null
         end,
         updated_at = clock_timestamp()
   where q.user_id = p_user_id;
  return found;
end;
$$;

revoke all on function public.claim_profile_auth_sync_job(uuid) from public, anon, authenticated;
grant execute on function public.claim_profile_auth_sync_job(uuid) to service_role;
revoke all on function public.finish_profile_auth_sync_job(uuid, uuid, uuid, bigint, boolean, text, text) from public, anon, authenticated;
grant execute on function public.finish_profile_auth_sync_job(uuid, uuid, uuid, bigint, boolean, text, text) to service_role;
revoke all on function public.requeue_profile_auth_sync_job(uuid) from public, anon, authenticated;
grant execute on function public.requeue_profile_auth_sync_job(uuid) to service_role;
revoke all on function public.complete_profile_reactivation(uuid, uuid) from public, anon, authenticated;
revoke all on function public.complete_profile_reactivation(uuid, uuid, uuid, bigint) from public, anon, authenticated;
grant execute on function public.complete_profile_reactivation(uuid, uuid, uuid, bigint) to service_role;
revoke all on function public.manage_profile(text, uuid, text, text, public.profile_role, uuid, boolean)
  from public, anon;
grant execute on function public.manage_profile(text, uuid, text, text, public.profile_role, uuid, boolean)
  to authenticated;

comment on table public.profile_auth_sync_queue is
  'Durable per-user desired Auth state. A lease serializes Auth writes and version checks coalesce stale requests.';
