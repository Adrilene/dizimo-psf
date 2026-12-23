-- Make each administration request return and finalize its own audit event.
alter table public.profiles
  add column management_version bigint not null default 0 check (management_version >= 0);

alter table public.profile_access_revocation_events
  alter column target_user_id drop not null,
  add column auth_user_id uuid,
  add column operation text not null default 'deactivation'
    check (operation in ('deactivation', 'reactivation', 'creation_compensation')),
  add column operation_status text not null default 'pending'
    check (operation_status in ('pending', 'succeeded', 'partial', 'failed', 'compensated')),
  add column auth_action text,
  add column auth_action_succeeded boolean,
  add column auth_action_error text,
  add column management_version bigint not null default 0 check (management_version >= 0),
  add column operation_error text;

do $$
declare
  v_constraint record;
  v_column_number smallint;
begin
  select a.attnum into v_column_number
    from pg_attribute a
   where a.attrelid = 'public.profile_access_revocation_events'::regclass
     and a.attname = 'session_revocation_status'
     and not a.attisdropped;

  for v_constraint in
    select c.conname
      from pg_constraint c
     where c.conrelid = 'public.profile_access_revocation_events'::regclass
       and c.contype = 'c'
       and v_column_number = any(c.conkey)
  loop
    execute format(
      'alter table public.profile_access_revocation_events drop constraint %I',
      v_constraint.conname
    );
  end loop;
end;
$$;

alter table public.profile_access_revocation_events
  add constraint profile_revocation_session_status_check
    check (session_revocation_status in (
      'pending', 'not_applicable', 'unavailable_without_target_access_token', 'failed', 'revoked'
    ));

create or replace function public.guard_profile_access_revocation_event()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Registros de auditoria são preservados' using errcode = '42501';
  end if;

  if old.operation_status <> 'pending' then
    raise exception 'Evento de auditoria concluído é imutável' using errcode = '42501';
  end if;
  if new.id is distinct from old.id
    or new.actor_id is distinct from old.actor_id
    or new.target_user_id is distinct from old.target_user_id
    or new.auth_user_id is distinct from old.auth_user_id
    or new.operation is distinct from old.operation
    or new.created_at is distinct from old.created_at then
    raise exception 'A identidade do evento de auditoria é imutável' using errcode = '42501';
  end if;
  if new.operation_status = 'pending' then
    raise exception 'Atualização de auditoria deve concluir a operação' using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger profile_access_revocation_events_guard
before update or delete on public.profile_access_revocation_events
for each row execute function public.guard_profile_access_revocation_event();

revoke all on table public.profile_access_revocation_events from public, anon, authenticated;
revoke delete, truncate, references, trigger on table public.profile_access_revocation_events from service_role;
grant select, insert, update on table public.profile_access_revocation_events to service_role;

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
      insert into public.profile_access_revocation_events (
        actor_id, target_user_id, auth_user_id, operation
      ) values (v_actor_id, p_user_id, p_user_id, 'deactivation')
      returning id into v_event_id;
    end if;
    return jsonb_build_object(
      'user_id', p_user_id,
      'audit_event_id', v_event_id,
      'operation', case when p_active then 'creation' else 'deactivation' end
    );
  end if;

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

  update public.profiles
     set full_name = btrim(p_full_name), username = btrim(p_username), role = p_role,
         community_id = p_community_id,
         active = case when p_active and not v_target_active then false else p_active end,
         management_version = management_version + 1
   where id = p_user_id;

  v_event_operation := case when p_active then 'reactivation' else 'deactivation' end;
  insert into public.profile_access_revocation_events (
    actor_id, target_user_id, auth_user_id, operation, management_version
  ) values (v_actor_id, p_user_id, p_user_id, v_event_operation, v_target_version + 1)
  returning id into v_event_id;

  return jsonb_build_object(
    'user_id', p_user_id,
    'audit_event_id', v_event_id,
    'operation', v_event_operation,
    'profile_activation_pending', p_active and not v_target_active,
    'management_version', v_target_version + 1
  );
end;
$$;

-- A reactivation remains blocked by RLS until Auth unban succeeds in the Edge Function.
create function public.complete_profile_reactivation(p_user_id uuid, p_event_id uuid)
returns boolean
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
  v_target_version bigint;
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
  if p_user_id = v_actor_id then
    raise exception 'Não é permitido alterar o próprio perfil por este fluxo' using errcode = '42501';
  end if;

  select p.role, p.community_id, p.management_version
    into v_target_role, v_target_community_id, v_target_version
    from public.profiles p where p.id = p_user_id for update;
  if not found then
    raise exception 'Perfil não encontrado' using errcode = 'P0002';
  end if;
  if v_actor_role = 'coordenador'
    and (v_target_role = 'admin_paroquial' or v_target_community_id is distinct from v_actor_community_id) then
    raise exception 'Coordenador só pode gerenciar usuários da própria comunidade' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.profile_access_revocation_events e
     where e.id = p_event_id and e.actor_id = v_actor_id and e.target_user_id = p_user_id
       and e.operation = 'reactivation' and e.operation_status = 'pending'
       and e.management_version = v_target_version
  ) then
    raise exception 'Evento de reativação pendente não encontrado' using errcode = '42501';
  end if;

  update public.profiles set active = true where id = p_user_id;
  return true;
end;
$$;

revoke all on function public.manage_profile(text, uuid, text, text, public.profile_role, uuid, boolean)
  from public, anon;
grant execute on function public.manage_profile(text, uuid, text, text, public.profile_role, uuid, boolean)
  to authenticated;
revoke all on function public.complete_profile_reactivation(uuid, uuid) from public, anon;
grant execute on function public.complete_profile_reactivation(uuid, uuid) to authenticated;

comment on table public.profile_access_revocation_events is
  'Append-preserving audit of profile deactivation/reactivation, Auth synchronization and session-revocation outcome.';
