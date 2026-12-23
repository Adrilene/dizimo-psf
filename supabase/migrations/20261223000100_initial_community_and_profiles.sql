-- Estrutura de comunidades e perfis. Esta migration deve ser aplicada somente em banco local
-- durante a revisão inicial; não contém dados reais nem cria usuários de autenticação.

create type public.profile_role as enum (
  'admin_paroquial',
  'coordenador',
  'tesoureiro',
  'consulta'
);

create table public.communities (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  patron_saint text,
  address text,
  phone text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (length(btrim(full_name)) > 0),
  username text not null check (length(btrim(username)) > 0),
  role public.profile_role not null,
  community_id uuid references public.communities (id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint profiles_role_community_check check (
    (role = 'admin_paroquial' and community_id is null)
    or (role <> 'admin_paroquial' and community_id is not null)
  )
);

create unique index profiles_username_lower_uidx on public.profiles (lower(username));
create index profiles_community_id_idx on public.profiles (community_id) where community_id is not null;

-- SECURITY DEFINER evita recursão ao consultar profiles dentro das próprias policies RLS.
-- As funções retornam somente o contexto do usuário autenticado atual.
create function public.current_profile_role()
returns public.profile_role
language sql
stable
security definer
set search_path = ''
as $$
  select p.role
  from public.profiles as p
  where p.id = (select auth.uid())
    and p.active = true
$$;

create function public.current_profile_community_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.community_id
  from public.profiles as p
  where p.id = (select auth.uid())
    and p.active = true
$$;

revoke all on function public.current_profile_role() from public, anon;
revoke all on function public.current_profile_community_id() from public, anon;
grant execute on function public.current_profile_role() to authenticated;
grant execute on function public.current_profile_community_id() to authenticated;

alter table public.communities enable row level security;
alter table public.profiles enable row level security;

create policy communities_read_for_active_profiles
on public.communities
for select
to authenticated
using (
  (select public.current_profile_role()) = 'admin_paroquial'
  or id = (select public.current_profile_community_id())
);

create policy communities_admin_manage
on public.communities
for all
to authenticated
using ((select public.current_profile_role()) = 'admin_paroquial')
with check ((select public.current_profile_role()) = 'admin_paroquial');

create policy profiles_read_permitted_scope
on public.profiles
for select
to authenticated
using (
  (id = (select auth.uid()) and active = true)
  or (select public.current_profile_role()) = 'admin_paroquial'
  or (
    (select public.current_profile_role()) in ('coordenador', 'tesoureiro')
    and community_id = (select public.current_profile_community_id())
  )
);

revoke all on table public.communities, public.profiles from anon, authenticated;
grant select, insert, update, delete on table public.communities to authenticated;
grant select on table public.profiles to authenticated;

comment on table public.profiles is
  'One profile per auth.users user. Profile creation and role changes must use a trusted server-side admin flow; never expose the service role key in the frontend.';
