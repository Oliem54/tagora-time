-- NOT APPLIED.
-- Distinct GO required. Name this file, its SHA256, and one database before any apply.
-- Depends on public.sales_objectives, public.commission_entries and public.commission_rules.
-- public.commission_sale_lines is attached only when that table already exists.
-- No backfill. Past values that were never stored are not invented.
-- An insert or update records the session actor from horora.actor_user_id,
-- then the new row's updated_by / created_by, then auth.uid().
-- A delete never copies the author already stored on the row. It records only
-- horora.actor_user_id or auth.uid(). Without that session actor, the business
-- delete still succeeds and no event is written.
-- An event is written only when both the organization and the company can be
-- attached. A child row borrows those fields from its sales objective.
-- A row that still has no organization or no company does not create an event
-- and does not block the business write.
-- Supported commission writes stamp the HORORA session user on the row.
-- Deleting estimated commission entries goes through
-- horora_delete_estimated_commission_entries so the deleter is that session user.
-- Direct inserts are refused. Update, delete and truncate of the event table are refused.

begin;

create table if not exists public.horora_finance_change_events (
  id uuid primary key default gen_random_uuid(),
  recorded_at timestamptz not null default timezone('utc', now()),
  organization_id uuid null,
  organization_company_id uuid null,
  company_context text null,
  entity_table text not null,
  entity_id text not null,
  action text not null,
  actor_user_id uuid null,
  actor_name text null,
  before_row jsonb null,
  after_row jsonb null,
  constraint horora_finance_change_events_action_check check (
    action in ('insert', 'update', 'delete')
  ),
  constraint horora_finance_change_events_payload_check check (
    (action = 'insert' and before_row is null and after_row is not null)
    or (action = 'update' and before_row is not null and after_row is not null)
    or (action = 'delete' and before_row is not null and after_row is null)
  )
);

create index if not exists horora_finance_change_events_entity_idx
  on public.horora_finance_change_events (entity_table, entity_id, recorded_at desc);

comment on table public.horora_finance_change_events is
  'Append-only trace of future finance and commission changes. No historical backfill.';

alter table public.horora_finance_change_events enable row level security;
alter table public.horora_finance_change_events force row level security;

revoke all on table public.horora_finance_change_events from public;
revoke all on table public.horora_finance_change_events from anon;
revoke all on table public.horora_finance_change_events from authenticated;
revoke truncate on table public.horora_finance_change_events from public;
revoke truncate on table public.horora_finance_change_events from anon;
revoke truncate on table public.horora_finance_change_events from authenticated;

create or replace function public.horora_finance_change_payload(row_data jsonb)
returns jsonb
language sql
immutable
set search_path = pg_catalog
as $$
  select case
    when row_data is null then null
    else (
      select coalesce(jsonb_object_agg(item.key, item.value), '{}'::jsonb)
      from jsonb_each(row_data) as item
      where item.key not in (
        'email', 'phone', 'telephone', 'password', 'token', 'secret',
        'iban', 'nas', 'sin', 'ssn', 'bank_account'
      )
        and item.key not ilike '%password%'
        and item.key not ilike '%token%'
        and item.key not ilike '%secret%'
    )
  end;
$$;

create or replace function public.horora_finance_change_events_append_only()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  raise exception 'horora_finance_change_events is append-only';
end;
$$;

drop trigger if exists horora_finance_change_events_no_update
  on public.horora_finance_change_events;
create trigger horora_finance_change_events_no_update
  before update or delete on public.horora_finance_change_events
  for each row execute function public.horora_finance_change_events_append_only();

drop trigger if exists horora_finance_change_events_no_truncate
  on public.horora_finance_change_events;
create trigger horora_finance_change_events_no_truncate
  before truncate on public.horora_finance_change_events
  for each statement execute function public.horora_finance_change_events_append_only();

create or replace function public.horora_finance_change_events_guard()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if current_setting('horora.finance_event_internal', true) is distinct from '1' then
    raise exception 'direct finance event insert is refused';
  end if;
  return new;
end;
$$;

drop trigger if exists horora_finance_change_events_guard
  on public.horora_finance_change_events;
create trigger horora_finance_change_events_guard
  before insert on public.horora_finance_change_events
  for each row execute function public.horora_finance_change_events_guard();

create or replace function public.horora_record_finance_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  payload jsonb;
  previous jsonb;
  source jsonb;
  org_text text;
  company_text text;
  company_context_text text;
  actor_text text;
  actor_name_text text;
  session_actor text;
  parent_org text;
  parent_company text;
  org_id uuid;
  company_id uuid;
  actor_id uuid;
begin
  if tg_op = 'DELETE' then
    previous := public.horora_finance_change_payload(to_jsonb(old));
    payload := null;
  elsif tg_op = 'UPDATE' then
    previous := public.horora_finance_change_payload(to_jsonb(old));
    payload := public.horora_finance_change_payload(to_jsonb(new));
  else
    previous := null;
    payload := public.horora_finance_change_payload(to_jsonb(new));
  end if;

  source := coalesce(payload, previous);
  org_text := nullif(source->>'organization_id', '');
  company_text := nullif(source->>'organization_company_id', '');
  company_context_text := nullif(btrim(source->>'company_context'), '');

  if org_text is null or company_context_text is null then
    if nullif(source->>'objective_id', '') is not null then
      begin
        select so.organization_id::text, nullif(btrim(so.company_context), '')
          into parent_org, parent_company
        from public.sales_objectives so
        where so.id = (source->>'objective_id')::uuid;
      exception when others then
        parent_org := null;
        parent_company := null;
      end;
      org_text := coalesce(org_text, parent_org);
      company_context_text := coalesce(company_context_text, parent_company);
    end if;
  end if;

  begin
    session_actor := nullif(auth.uid()::text, '');
  exception when others then
    session_actor := null;
  end;

  if tg_op = 'DELETE' then
    -- Session actor only. The stored created_by / updated_by belong to the previous author.
    actor_text := coalesce(
      nullif(current_setting('horora.actor_user_id', true), ''),
      session_actor
    );
    actor_name_text := nullif(current_setting('horora.actor_name', true), '');
  else
    actor_text := coalesce(
      nullif(current_setting('horora.actor_user_id', true), ''),
      nullif(source->>'updated_by', ''),
      nullif(source->>'created_by', ''),
      session_actor
    );
    actor_name_text := nullif(
      coalesce(
        nullif(current_setting('horora.actor_name', true), ''),
        nullif(source->>'updated_by_name', ''),
        nullif(source->>'created_by_name', '')
      ),
      ''
    );
  end if;

  begin
    org_id := org_text::uuid;
  exception when invalid_text_representation then
    org_id := null;
  end;
  begin
    company_id := company_text::uuid;
  exception when invalid_text_representation then
    company_id := null;
  end;
  begin
    actor_id := nullif(actor_text, '')::uuid;
  exception when others then
    actor_id := null;
  end;

  if org_id is null or company_context_text is null or actor_id is null then
    return null;
  end if;

  perform set_config('horora.finance_event_internal', '1', true);
  insert into public.horora_finance_change_events (
    organization_id,
    organization_company_id,
    company_context,
    entity_table,
    entity_id,
    action,
    actor_user_id,
    actor_name,
    before_row,
    after_row
  ) values (
    org_id,
    company_id,
    company_context_text,
    tg_table_name,
    source->>'id',
    lower(tg_op),
    actor_id,
    actor_name_text,
    previous,
    payload
  );
  return null;
end;
$$;

comment on function public.horora_record_finance_change() is
  'Writes the real old and new finance fields for a future change. Does not reconstruct missing history.';

revoke all on function public.horora_record_finance_change() from public;
revoke all on function public.horora_record_finance_change() from anon;
revoke all on function public.horora_record_finance_change() from authenticated;
revoke all on function public.horora_finance_change_events_append_only() from public;
revoke all on function public.horora_finance_change_events_append_only() from anon;
revoke all on function public.horora_finance_change_events_append_only() from authenticated;
revoke all on function public.horora_finance_change_events_guard() from public;
revoke all on function public.horora_finance_change_events_guard() from anon;
revoke all on function public.horora_finance_change_events_guard() from authenticated;
revoke all on function public.horora_finance_change_payload(jsonb) from public;
revoke all on function public.horora_finance_change_payload(jsonb) from anon;
revoke all on function public.horora_finance_change_payload(jsonb) from authenticated;

create or replace function public.horora_list_finance_change_events(
  p_actor uuid,
  p_organization_id uuid,
  p_company_codes text[]
)
returns table (
  id uuid,
  recorded_at timestamptz,
  organization_id uuid,
  organization_company_id uuid,
  company_context text,
  entity_table text,
  entity_id text,
  action text,
  actor_user_id uuid,
  actor_name text,
  before_row jsonb,
  after_row jsonb
)
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select
    e.id,
    e.recorded_at,
    e.organization_id,
    e.organization_company_id,
    e.company_context,
    e.entity_table,
    e.entity_id,
    e.action,
    e.actor_user_id,
    e.actor_name,
    e.before_row,
    e.after_row
  from public.horora_finance_change_events e
  where p_actor is not null
    and p_organization_id is not null
    and e.organization_id = p_organization_id
    and e.company_context is not null
    and exists (
      select 1
      from pg_catalog.unnest(coalesce(p_company_codes, array[]::text[])) as allowed(code)
      where pg_catalog.btrim(allowed.code) <> ''
        and pg_catalog.btrim(e.company_context) = pg_catalog.btrim(allowed.code)
    )
    and exists (
      select 1
      from public.organization_memberships m
      where m.user_id = p_actor
        and m.organization_id = p_organization_id
        and m.status = 'active'
        and m.role in ('organization_owner', 'organization_admin', 'direction')
    )
    and exists (
      select 1
      from auth.users u
      where u.id = p_actor
        and (
          coalesce(u.raw_app_meta_data ->> 'role', '') = 'admin'
          or (
            coalesce(u.raw_app_meta_data ->> 'role', '') = 'direction'
            and pg_catalog.jsonb_exists(
              coalesce(u.raw_app_meta_data -> 'permissions', '[]'::jsonb),
              'commissions'
            )
          )
        )
    )
  order by e.recorded_at desc
  limit 200;
$$;

comment on function public.horora_list_finance_change_events(uuid, uuid, text[]) is
  'Lists future finance events for the caller organization, authorized companies, and finance permission. The API passes the HORORA session actor and server-derived companies.';

revoke all on function public.horora_list_finance_change_events(uuid, uuid, text[]) from public;
revoke all on function public.horora_list_finance_change_events(uuid, uuid, text[]) from anon;
revoke all on function public.horora_list_finance_change_events(uuid, uuid, text[]) from authenticated;

do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'revoke all on table public.horora_finance_change_events from service_role';
    execute 'revoke truncate on table public.horora_finance_change_events from service_role';
    execute 'revoke all on function public.horora_record_finance_change() from service_role';
    execute 'grant execute on function public.horora_list_finance_change_events(uuid, uuid, text[]) to service_role';
  end if;
end $$;

drop trigger if exists horora_record_finance_change on public.sales_objectives;
create trigger horora_record_finance_change
  after insert or update or delete on public.sales_objectives
  for each row execute function public.horora_record_finance_change();

drop trigger if exists horora_record_finance_change on public.commission_entries;
create trigger horora_record_finance_change
  after insert or update or delete on public.commission_entries
  for each row execute function public.horora_record_finance_change();

drop trigger if exists horora_record_finance_change on public.commission_rules;
create trigger horora_record_finance_change
  after insert or update or delete on public.commission_rules
  for each row execute function public.horora_record_finance_change();

do $$
begin
  if to_regclass('public.commission_sale_lines') is not null then
    execute 'drop trigger if exists horora_record_finance_change on public.commission_sale_lines';
    execute 'create trigger horora_record_finance_change after insert or update or delete on public.commission_sale_lines for each row execute function public.horora_record_finance_change()';
  end if;
end $$;

alter table public.commission_rules
  add column if not exists organization_id uuid,
  add column if not exists company_context text,
  add column if not exists created_by uuid,
  add column if not exists created_by_name text;

alter table public.commission_entries
  add column if not exists company_context text,
  add column if not exists created_by uuid,
  add column if not exists created_by_name text,
  add column if not exists updated_by uuid,
  add column if not exists updated_by_name text;

create or replace function public.horora_delete_estimated_commission_entries(
  p_objective_id uuid,
  p_actor uuid,
  p_actor_name text,
  p_organization_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog
as $$
begin
  if p_objective_id is null or p_actor is null or p_organization_id is null then
    raise exception 'finance actor, objective and organization are required';
  end if;
  if not exists (
    select 1
    from public.sales_objectives so
    where so.id = p_objective_id
      and so.organization_id = p_organization_id
  ) then
    raise exception 'objective outside authorized organization';
  end if;
  perform set_config('horora.actor_user_id', p_actor::text, true);
  perform set_config('horora.actor_name', coalesce(p_actor_name, ''), true);
  delete from public.commission_entries
  where objective_id = p_objective_id
    and status = 'estimated'
    and (organization_id is null or organization_id = p_organization_id);
end;
$$;

comment on function public.horora_delete_estimated_commission_entries(uuid, uuid, text, uuid) is
  'Deletes estimated commission entries for an objective in the session organization. The actor argument is the server session user.';

revoke all on function public.horora_delete_estimated_commission_entries(uuid, uuid, text, uuid) from public;
revoke all on function public.horora_delete_estimated_commission_entries(uuid, uuid, text, uuid) from anon;
revoke all on function public.horora_delete_estimated_commission_entries(uuid, uuid, text, uuid) from authenticated;

do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.horora_delete_estimated_commission_entries(uuid, uuid, text, uuid) to service_role';
  end if;
end $$;

commit;
