-- HORORA nominative personal punch grants. Local migration file only.
-- Do not apply this file to local, Staging, or Production Supabase in the
-- staging code GO. Applying it, and inserting a row, require a distinct GO.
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

commit;
