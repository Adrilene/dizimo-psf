-- Initial financial opening per community. Corrections are immutable audit records.

create table public.community_initial_balances (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null unique references public.communities(id) on delete restrict,
  principal_balance numeric not null,
  donation_balance numeric not null,
  reference_date date not null,
  notes text,
  registered_by uuid not null references public.profiles(id) on delete restrict,
  registered_at timestamptz not null default clock_timestamp(),
  constraint community_initial_balances_principal_check check (
    principal_balance >= 0
    and principal_balance not in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
    and principal_balance = round(principal_balance, 2)
  ),
  constraint community_initial_balances_donations_check check (
    donation_balance >= 0
    and donation_balance not in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
    and donation_balance = round(donation_balance, 2)
  ),
  constraint community_initial_balances_notes_length_check check (notes is null or length(notes) <= 2000)
);

-- The existing schema has no closing records. This minimal marker lets future, trusted
-- closing flows lock direct corrections without inventing or rewriting closed reports.
create table public.community_financial_period_closures (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete restrict,
  competence date not null check (extract(day from competence) = 1),
  closed_by uuid not null references public.profiles(id) on delete restrict,
  closed_at timestamptz not null default clock_timestamp(),
  unique (community_id, competence)
);
create index community_financial_period_closures_community_idx
  on public.community_financial_period_closures(community_id, competence desc);

create table public.community_initial_balance_corrections (
  id uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete restrict,
  initial_balance_id uuid not null references public.community_initial_balances(id) on delete restrict,
  previous_principal_balance numeric not null,
  new_principal_balance numeric not null,
  previous_donation_balance numeric not null,
  new_donation_balance numeric not null,
  reason text not null check (length(btrim(reason)) between 1 and 2000),
  status text not null check (status in ('applied', 'pending_after_closing')),
  actor_id uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default clock_timestamp(),
  constraint community_initial_balance_corrections_amounts_check check (
    previous_principal_balance >= 0
    and new_principal_balance >= 0
    and previous_donation_balance >= 0
    and new_donation_balance >= 0
    and previous_principal_balance not in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
    and new_principal_balance not in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
    and previous_donation_balance not in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
    and new_donation_balance not in ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric)
    and previous_principal_balance = round(previous_principal_balance, 2)
    and new_principal_balance = round(new_principal_balance, 2)
    and previous_donation_balance = round(previous_donation_balance, 2)
    and new_donation_balance = round(new_donation_balance, 2)
  )
);
create index community_initial_balance_corrections_history_idx
  on public.community_initial_balance_corrections(community_id, created_at desc);

alter table public.community_initial_balances enable row level security;
alter table public.community_initial_balance_corrections enable row level security;
alter table public.community_financial_period_closures enable row level security;

revoke all on table public.community_initial_balances from public, anon, authenticated, service_role;
grant select on table public.community_initial_balances to authenticated;
revoke all on table public.community_initial_balance_corrections from public, anon, authenticated, service_role;
grant select on table public.community_initial_balance_corrections to authenticated;
revoke all on table public.community_financial_period_closures from public, anon, authenticated;
grant select, insert on table public.community_financial_period_closures to service_role;

create policy community_initial_balance_read_scope
on public.community_initial_balances for select to authenticated
using (
  (select public.current_profile_role()) = 'admin_paroquial'
  or (
    (select public.current_profile_role()) in ('coordenador', 'tesoureiro')
    and community_id = (select public.current_profile_community_id())
  )
);

create policy community_initial_balance_corrections_read_scope
on public.community_initial_balance_corrections for select to authenticated
using (
  (select public.current_profile_role()) = 'admin_paroquial'
  or (
    (select public.current_profile_role()) in ('coordenador', 'tesoureiro')
    and community_id = (select public.current_profile_community_id())
  )
);

create function public.community_has_financial_opening(p_community_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_role public.profile_role := (select public.current_profile_role());
begin
  if (select auth.role()) = 'service_role' then
    return exists (select 1 from public.community_initial_balances b where b.community_id = p_community_id);
  end if;

  if v_role = 'admin_paroquial' then
    return exists (select 1 from public.community_initial_balances b where b.community_id = p_community_id);
  end if;

  if v_role in ('coordenador', 'tesoureiro')
    and p_community_id = (select public.current_profile_community_id()) then
    return exists (select 1 from public.community_initial_balances b where b.community_id = p_community_id);
  end if;

  raise exception 'Sem permissão para consultar a abertura financeira desta comunidade' using errcode = '42501';
end;
$$;
revoke all on function public.community_has_financial_opening(uuid) from public, anon;
grant execute on function public.community_has_financial_opening(uuid) to authenticated, service_role;

create function public.register_community_initial_balance(
  p_community_id uuid,
  p_principal_balance numeric,
  p_donation_balance numeric,
  p_reference_date date,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_role public.profile_role := (select public.current_profile_role());
  v_balance_id uuid;
begin
  if v_actor_id is null or v_role is null or v_role not in ('admin_paroquial', 'coordenador') then
    raise exception 'Somente administrador paroquial ou coordenador ativo pode cadastrar o saldo inicial' using errcode = '42501';
  end if;
  if v_role = 'coordenador' and p_community_id <> (select public.current_profile_community_id()) then
    raise exception 'Coordenador só pode cadastrar o saldo da própria comunidade' using errcode = '42501';
  end if;
  if p_reference_date is null then
    raise exception 'A data de referência é obrigatória' using errcode = '22023';
  end if;
  if p_notes is not null and length(p_notes) > 2000 then
    raise exception 'As observações podem ter no máximo 2000 caracteres' using errcode = '22023';
  end if;
  if not exists (select 1 from public.communities c where c.id = p_community_id and c.active) then
    raise exception 'Comunidade não encontrada ou inativa' using errcode = '22023';
  end if;

  insert into public.community_initial_balances (
    community_id, principal_balance, donation_balance, reference_date, notes, registered_by
  ) values (
    p_community_id, p_principal_balance, p_donation_balance, p_reference_date,
    nullif(btrim(p_notes), ''), v_actor_id
  ) returning id into v_balance_id;
  return v_balance_id;
end;
$$;

create function public.correct_community_initial_balance(
  p_community_id uuid,
  p_principal_balance numeric,
  p_donation_balance numeric,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := (select auth.uid());
  v_role public.profile_role := (select public.current_profile_role());
  v_balance public.community_initial_balances%rowtype;
  v_status text;
  v_correction_id uuid;
begin
  if v_actor_id is null or v_role is null or v_role not in ('admin_paroquial', 'coordenador') then
    raise exception 'Somente administrador paroquial ou coordenador ativo pode solicitar correção' using errcode = '42501';
  end if;
  if v_role = 'coordenador' and p_community_id <> (select public.current_profile_community_id()) then
    raise exception 'Coordenador só pode corrigir o saldo da própria comunidade' using errcode = '42501';
  end if;
  if p_reason is null or length(btrim(p_reason)) not between 1 and 2000 then
    raise exception 'Informe uma justificativa entre 1 e 2000 caracteres' using errcode = '22023';
  end if;

  select b.* into v_balance
  from public.community_initial_balances b
  where b.community_id = p_community_id
  for update;
  if not found then raise exception 'Saldo inicial não encontrado' using errcode = 'P0002'; end if;
  if v_balance.principal_balance = p_principal_balance
    and v_balance.donation_balance = p_donation_balance then
    raise exception 'A correção precisa alterar pelo menos um valor' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.community_financial_period_closures c
    where c.community_id = p_community_id
  ) then
    v_status := 'pending_after_closing';
  else
    v_status := 'applied';
  end if;

  insert into public.community_initial_balance_corrections (
    community_id, initial_balance_id,
    previous_principal_balance, new_principal_balance,
    previous_donation_balance, new_donation_balance,
    reason, status, actor_id
  ) values (
    p_community_id, v_balance.id,
    v_balance.principal_balance, p_principal_balance,
    v_balance.donation_balance, p_donation_balance,
    btrim(p_reason), v_status, v_actor_id
  ) returning id into v_correction_id;

  if v_status = 'applied' then
    update public.community_initial_balances
       set principal_balance = p_principal_balance,
           donation_balance = p_donation_balance
     where id = v_balance.id;
  end if;

  return jsonb_build_object('correction_id', v_correction_id, 'status', v_status);
end;
$$;

revoke all on function public.register_community_initial_balance(uuid, numeric, numeric, date, text) from public, anon;
grant execute on function public.register_community_initial_balance(uuid, numeric, numeric, date, text) to authenticated;
revoke all on function public.correct_community_initial_balance(uuid, numeric, numeric, text) from public, anon;
grant execute on function public.correct_community_initial_balance(uuid, numeric, numeric, text) to authenticated;

-- Initial balance records cannot be deleted; direct client writes are denied by table grants.
create function public.guard_community_initial_balance_delete()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'O saldo inicial é histórico e não pode ser excluído' using errcode = '42501';
end;
$$;
create trigger community_initial_balance_no_delete
before delete on public.community_initial_balances
for each row execute function public.guard_community_initial_balance_delete();

create function public.guard_community_initial_balance_correction_history()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'O histórico de correções é imutável' using errcode = '42501';
end;
$$;
create trigger community_initial_balance_corrections_immutable
before update or delete on public.community_initial_balance_corrections
for each row execute function public.guard_community_initial_balance_correction_history();

-- Existing tithe insertion is the only current movement table. Its trigger and future
-- financial write RPCs can reuse this database authorization/opening guard.
create or replace function public.set_contribution_community_from_dizimista()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_community_active boolean;
begin
  select d.community_id, c.active
    into new.community_id, v_community_active
    from public.dizimistas as d
    join public.communities as c on c.id = d.community_id
   where d.id = new.dizimista_id;

  if not found then raise exception 'Dizimista não encontrado ou sem acesso'; end if;
  if not v_community_active then
    raise exception 'Não é permitido registrar contribuições em comunidade inativa';
  end if;
  if not public.community_has_financial_opening(new.community_id) then
    raise exception 'Cadastre o saldo inicial antes de registrar movimentações financeiras' using errcode = '23514';
  end if;
  return new;
end;
$$;

comment on table public.community_initial_balances is
  'One immutable opening record per community. Corrections are applied through the audited RPC before any financial period is closed.';
comment on table public.community_initial_balance_corrections is
  'Append-only audit history. After a period is closed, a correction is recorded as pending and does not change opening balances or closed reports.';
comment on table public.community_financial_period_closures is
  'Trusted marker for finalized periods. Future closing workflow must insert here atomically with its immutable report.';
comment on function public.community_has_financial_opening(uuid) is
  'Authorization-aware central opening check for financial operations; raises when the caller cannot access the community.';
