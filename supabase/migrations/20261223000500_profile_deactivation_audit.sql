-- Durable audit for administrative deactivation and the Auth actions attempted afterward.
create table public.profile_access_revocation_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles (id) on delete restrict,
  target_user_id uuid not null references public.profiles (id) on delete restrict,
  auth_login_blocked boolean,
  auth_error text,
  session_revocation_status text not null default 'pending'
    check (session_revocation_status in ('pending', 'unavailable_without_target_access_token', 'failed', 'revoked')),
  session_error text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index profile_access_revocation_events_target_created_idx
  on public.profile_access_revocation_events (target_user_id, created_at desc);

alter table public.profile_access_revocation_events enable row level security;
revoke all on table public.profile_access_revocation_events from public, anon, authenticated;
grant select, update on table public.profile_access_revocation_events to service_role;

-- Recreate the profile RPC body to record an event in the same transaction as deactivation.
create or replace function public.manage_profile(
  p_operation text,
  p_user_id uuid,
  p_full_name text,
  p_username text,
  p_role public.profile_role,
  p_community_id uuid,
  p_active boolean
)
returns uuid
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
      insert into public.profile_access_revocation_events (actor_id, target_user_id)
      values (v_actor_id, p_user_id);
    end if;
    return p_user_id;
  end if;

  select p.role, p.community_id
    into v_target_role, v_target_community_id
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
         community_id = p_community_id, active = p_active
   where id = p_user_id;

  if not p_active then
    insert into public.profile_access_revocation_events (actor_id, target_user_id)
    values (v_actor_id, p_user_id);
  end if;
  return p_user_id;
end;
$$;

comment on table public.profile_access_revocation_events is
  'Server-only audit of administrative profile deactivation, Auth login ban and supported session-revocation outcome.';
