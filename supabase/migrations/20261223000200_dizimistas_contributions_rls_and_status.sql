create table public.dizimistas (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities (id) on delete restrict,
  full_name text not null check (length(btrim(full_name)) > 0),
  phone text,
  birth_date date,
  address text,
  notes text,
  created_at timestamptz not null default now(),
  constraint dizimistas_community_id_id_unique unique (community_id, id)
);

create index dizimistas_community_name_idx on public.dizimistas (community_id, full_name);

create type public.contribution_payment_method as enum ('cash', 'pix');
create type public.contribution_status as enum ('valid', 'cancelled');

create table public.tithe_contributions (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities (id) on delete restrict,
  dizimista_id uuid not null,
  contribution_date date not null default (timezone('America/Fortaleza', now()))::date,
  amount numeric(12, 2) not null check (amount > 0),
  payment_method public.contribution_payment_method not null,
  status public.contribution_status not null default 'valid',
  created_by uuid not null references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint tithe_contributions_dizimista_community_fk
    foreign key (community_id, dizimista_id)
    references public.dizimistas (community_id, id)
    on delete restrict
);

create index tithe_contributions_community_date_idx
  on public.tithe_contributions (community_id, contribution_date desc);
create index tithe_contributions_valid_dizimista_date_idx
  on public.tithe_contributions (dizimista_id, contribution_date desc)
  where status = 'valid';
create index tithe_contributions_created_by_idx
  on public.tithe_contributions (created_by);

-- A comunidade sempre vem do dizimista relacionado. Um community_id enviado pelo cliente
-- é ignorado e a FK composta também protege a consistência entre os dois registros.
create function public.set_contribution_community_from_dizimista()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  select d.community_id
    into new.community_id
    from public.dizimistas as d
   where d.id = new.dizimista_id;

  if not found then
    raise exception 'Dizimista não encontrado ou sem acesso';
  end if;

  return new;
end;
$$;

create trigger tithe_contributions_set_community
before insert on public.tithe_contributions
for each row execute function public.set_contribution_community_from_dizimista();

alter table public.dizimistas enable row level security;
alter table public.tithe_contributions enable row level security;

create policy dizimistas_read_operational_scope
on public.dizimistas
for select
to authenticated
using (
  (select public.current_profile_role()) = 'admin_paroquial'
  or (
    (select public.current_profile_role()) in ('coordenador', 'tesoureiro')
    and community_id = (select public.current_profile_community_id())
  )
);

create policy dizimistas_insert_operational_scope
on public.dizimistas
for insert
to authenticated
with check (
  (select public.current_profile_role()) = 'admin_paroquial'
  or (
    (select public.current_profile_role()) in ('coordenador', 'tesoureiro')
    and community_id = (select public.current_profile_community_id())
  )
);

create policy dizimistas_update_operational_scope
on public.dizimistas
for update
to authenticated
using (
  (select public.current_profile_role()) = 'admin_paroquial'
  or (
    (select public.current_profile_role()) in ('coordenador', 'tesoureiro')
    and community_id = (select public.current_profile_community_id())
  )
)
with check (
  (select public.current_profile_role()) = 'admin_paroquial'
  or (
    (select public.current_profile_role()) in ('coordenador', 'tesoureiro')
    and community_id = (select public.current_profile_community_id())
  )
);

create policy contributions_read_operational_scope
on public.tithe_contributions
for select
to authenticated
using (
  (select public.current_profile_role()) = 'admin_paroquial'
  or (
    (select public.current_profile_role()) in ('coordenador', 'tesoureiro')
    and community_id = (select public.current_profile_community_id())
  )
);

create policy contributions_insert_operational_scope
on public.tithe_contributions
for insert
to authenticated
with check (
  created_by = (select auth.uid())
  and (
    (select public.current_profile_role()) = 'admin_paroquial'
    or (
      (select public.current_profile_role()) in ('coordenador', 'tesoureiro')
      and community_id = (select public.current_profile_community_id())
    )
  )
);

create policy contributions_cancel_operational_scope
on public.tithe_contributions
for update
to authenticated
using (
  (select public.current_profile_role()) = 'admin_paroquial'
  or (
    (select public.current_profile_role()) in ('coordenador', 'tesoureiro')
    and community_id = (select public.current_profile_community_id())
  )
)
with check (
  (select public.current_profile_role()) = 'admin_paroquial'
  or (
    (select public.current_profile_role()) in ('coordenador', 'tesoureiro')
    and community_id = (select public.current_profile_community_id())
  )
);

revoke all on table public.dizimistas, public.tithe_contributions from anon, authenticated;
grant select, insert, update on table public.dizimistas to authenticated;
grant select, insert on table public.tithe_contributions to authenticated;
grant update (status) on table public.tithe_contributions to authenticated;

-- SECURITY INVOKER garante que a view respeite as políticas RLS das tabelas-base.
create view public.dizimistas_status
with (security_invoker = true)
as
select
  d.id,
  d.community_id,
  d.full_name,
  d.phone,
  d.birth_date,
  d.address,
  d.notes,
  d.created_at,
  contribution_activity.last_valid_contribution_date,
  coalesce(
    contribution_activity.last_valid_contribution_date,
    (d.created_at at time zone 'America/Fortaleza')::date
  ) as status_reference_date,
  case
    when coalesce(
      contribution_activity.last_valid_contribution_date,
      (d.created_at at time zone 'America/Fortaleza')::date
    ) <= (timezone('America/Fortaleza', now())::date - interval '6 months')::date
      then 'inativo'
    else 'ativo'
  end as status
from public.dizimistas as d
left join lateral (
  select max(tc.contribution_date) as last_valid_contribution_date
  from public.tithe_contributions as tc
  where tc.dizimista_id = d.id
    and tc.status = 'valid'
) as contribution_activity on true;

revoke all on public.dizimistas_status from anon, authenticated;
grant select on public.dizimistas_status to authenticated;

comment on view public.dizimistas_status is
  'Calcula situação dinamicamente: usa cadastro ou última contribuição válida; inativo após completar seis meses sem contribuição. Canceladas não contam.';
