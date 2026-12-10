-- HORORA nominative personal punch grants. Local migration file only.
-- Do not apply this file without a distinct database GO.
-- Dependencies verified in earlier migrations: auth.users,
-- public.organizations, public.organization_companies and
-- public.set_saas_foundation_updated_at().
-- Applying it still requires that distinct GO. The application may write a
-- row only after the table exists. A revoked row is kept.
-- This is not a portal role and does not change organization_memberships.role.
-- No open RLS policy. Service role only.

begin;

create table if not exists public.horora_personal_punch_grants (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null references auth.users (id) on delete restrict,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  organization_company_id uuid not null references public.organization_companies (id) on delete restrict,
  company_code text not null,
  capabilities text[] not null,
  status text not null default 'inactive',
  expires_at timestamptz,
  granted_at timestamptz not null default timezone('utc', now()),
  revoked_at timestamptz,
  reason text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint horora_personal_punch_grants_company_ck
    check (
      char_length(btrim(company_code)) between 1 and 80
      and btrim(company_code) <> 'all'
    ),
  constraint horora_personal_punch_grants_status_ck
    check (status in ('active', 'inactive', 'revoked', 'expired')),
  constraint horora_personal_punch_grants_capabilities_ck
    check (
      cardinality(capabilities) > 0
      and capabilities <@ array['punch_in_out', 'punch_break_meal']::text[]
    )
);

comment on table public.horora_personal_punch_grants is
  'Explicit personal punch grant for one direction user, one organization and one company. Not an AppRole. Not granted to every direction or admin user.';

create unique index if not exists horora_personal_punch_grants_active_scope_uidx
  on public.horora_personal_punch_grants (
    auth_user_id,
    organization_id,
    organization_company_id
  )
  where status = 'active';

create index if not exists horora_personal_punch_grants_auth_user_id_idx
  on public.horora_personal_punch_grants (auth_user_id);

drop trigger if exists horora_personal_punch_grants_touch_updated_at
  on public.horora_personal_punch_grants;
create trigger horora_personal_punch_grants_touch_updated_at
  before update on public.horora_personal_punch_grants
  for each row execute function public.set_saas_foundation_updated_at();

alter table public.horora_personal_punch_grants enable row level security;
alter table public.horora_personal_punch_grants force row level security;

revoke all on table public.horora_personal_punch_grants from public;
revoke all on table public.horora_personal_punch_grants from anon;
revoke all on table public.horora_personal_punch_grants from authenticated;

grant all on table public.horora_personal_punch_grants to service_role;

create table if not exists public.horora_personal_punch_grant_events (
  id uuid primary key default gen_random_uuid(),
  grant_id uuid not null references public.horora_personal_punch_grants (id) on delete restrict,
  auth_user_id uuid not null,
  organization_id uuid not null,
  organization_company_id uuid not null,
  company_code text not null,
  action text not null,
  previous_status text,
  next_status text not null,
  actor_auth_user_id uuid not null,
  created_at timestamptz not null default timezone('utc', now()),
  constraint horora_personal_punch_grant_events_action_ck
    check (action in ('granted', 'revoked')),
  constraint horora_personal_punch_grant_events_company_ck
    check (
      char_length(btrim(company_code)) between 1 and 80
      and btrim(company_code) <> 'all'
    )
);

comment on table public.horora_personal_punch_grant_events is
  'Append-only history of personal punch grants. A revocation stays visible. Rows are never deleted.';

create index if not exists horora_personal_punch_grant_events_grant_idx
  on public.horora_personal_punch_grant_events (grant_id, created_at);

alter table public.horora_personal_punch_grant_events enable row level security;
alter table public.horora_personal_punch_grant_events force row level security;
revoke all on table public.horora_personal_punch_grant_events from public;
revoke all on table public.horora_personal_punch_grant_events from anon;
revoke all on table public.horora_personal_punch_grant_events from authenticated;
grant select, insert on table public.horora_personal_punch_grant_events to service_role;

create or replace function public.horora_personal_punch_grants_forbid_delete()
returns trigger
language plpgsql
as $$
begin
  raise exception 'personal punch grants are retained';
end;
$$;

drop trigger if exists horora_personal_punch_grants_forbid_delete
  on public.horora_personal_punch_grants;
create trigger horora_personal_punch_grants_forbid_delete
  before delete on public.horora_personal_punch_grants
  for each row execute function public.horora_personal_punch_grants_forbid_delete();

create or replace function public.horora_personal_punch_grant_events_forbid_change()
returns trigger
language plpgsql
as $$
begin
  raise exception 'personal punch grant history is append-only';
end;
$$;

drop trigger if exists horora_personal_punch_grant_events_forbid_change
  on public.horora_personal_punch_grant_events;
create trigger horora_personal_punch_grant_events_forbid_change
  before update or delete on public.horora_personal_punch_grant_events
  for each row execute function public.horora_personal_punch_grant_events_forbid_change();

create or replace function public.horora_record_personal_punch_grant(
  p_auth_user_id uuid,
  p_organization_id uuid,
  p_organization_company_id uuid,
  p_company_code text,
  p_action text,
  p_actor_auth_user_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_active_id uuid;
  v_previous text;
  v_grant_id uuid;
  v_company text;
begin
  v_company := btrim(coalesce(p_company_code, ''));
  if p_action not in ('grant', 'revoke')
     or p_actor_auth_user_id is null
     or v_company = ''
     or v_company = 'all' then
    return jsonb_build_object('ok', false, 'writes', 0, 'code', 'request_invalid');
  end if;

  if not exists (
    select 1
    from public.organization_companies oc
    where oc.id = p_organization_company_id
      and oc.organization_id = p_organization_id
      and oc.company_code = v_company
      and oc.status = 'active'
  ) then
    return jsonb_build_object('ok', false, 'writes', 0, 'code', 'organization_mismatch');
  end if;

  select id, status
    into v_active_id, v_previous
  from public.horora_personal_punch_grants
  where auth_user_id = p_auth_user_id
    and organization_id = p_organization_id
    and organization_company_id = p_organization_company_id
    and company_code = v_company
    and status = 'active'
  limit 1;

  if p_action = 'grant' and v_active_id is not null then
    return jsonb_build_object('ok', true, 'writes', 0, 'code', 'grant_already_active', 'grant_status', 'active');
  end if;
  if p_action = 'revoke' and v_active_id is null then
    return jsonb_build_object('ok', true, 'writes', 0, 'code', 'grant_already_absent', 'grant_status', 'absent');
  end if;

  if p_action = 'revoke' then
    update public.horora_personal_punch_grants
      set status = 'revoked',
          revoked_at = timezone('utc', now())
      where id = v_active_id;
    insert into public.horora_personal_punch_grant_events (
      grant_id, auth_user_id, organization_id, organization_company_id,
      company_code, action, previous_status, next_status, actor_auth_user_id
    ) values (
      v_active_id, p_auth_user_id, p_organization_id, p_organization_company_id,
      v_company, 'revoked', v_previous, 'revoked', p_actor_auth_user_id
    );
    return jsonb_build_object('ok', true, 'writes', 1, 'code', 'grant_revoked', 'grant_status', 'revoked');
  end if;

  insert into public.horora_personal_punch_grants (
    auth_user_id, organization_id, organization_company_id, company_code,
    capabilities, status, reason
  ) values (
    p_auth_user_id, p_organization_id, p_organization_company_id, v_company,
    array['punch_in_out', 'punch_break_meal']::text[], 'active', 'user_central_personal_punch'
  )
  returning id into v_grant_id;

  insert into public.horora_personal_punch_grant_events (
    grant_id, auth_user_id, organization_id, organization_company_id,
    company_code, action, previous_status, next_status, actor_auth_user_id
  ) values (
    v_grant_id, p_auth_user_id, p_organization_id, p_organization_company_id,
    v_company, 'granted', null, 'active', p_actor_auth_user_id
  );
  return jsonb_build_object('ok', true, 'writes', 1, 'code', 'grant_active', 'grant_status', 'active');
exception
  when unique_violation then
    return jsonb_build_object('ok', true, 'writes', 0, 'code', 'grant_already_active', 'grant_status', 'active');
end;
$$;

comment on function public.horora_record_personal_punch_grant(uuid, uuid, uuid, text, text, uuid) is
  'Records one personal punch grant or revocation inside the caller organization. Does not change membership role.';

revoke all on function public.horora_record_personal_punch_grant(uuid, uuid, uuid, text, text, uuid) from public;
revoke all on function public.horora_record_personal_punch_grant(uuid, uuid, uuid, text, text, uuid) from anon;
revoke all on function public.horora_record_personal_punch_grant(uuid, uuid, uuid, text, text, uuid) from authenticated;
grant execute on function public.horora_record_personal_punch_grant(uuid, uuid, uuid, text, text, uuid) to service_role;

commit;
