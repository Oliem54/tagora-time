-- NOT APPLIED.
-- Distinct GO required. Name this file and one database before any apply.
-- Depends on public.sales_objectives, public.commission_entries and public.commission_rules.
-- public.commission_sale_lines is attached only when that table already exists.
-- No backfill. Past values that were never stored are not invented.
-- Future inserts, updates and deletes are appended. The event table itself rejects update and delete.

begin;

create table if not exists public.horora_finance_change_events (
  id uuid primary key default gen_random_uuid(),
  recorded_at timestamptz not null default timezone('utc', now()),
  organization_id uuid null,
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

create or replace function public.horora_record_finance_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog
as $$
declare
  payload jsonb;
  previous jsonb;
  org_text text;
begin
  if tg_op = 'DELETE' then
    previous := to_jsonb(old);
    payload := null;
  elsif tg_op = 'UPDATE' then
    previous := to_jsonb(old);
    payload := to_jsonb(new);
  else
    previous := null;
    payload := to_jsonb(new);
  end if;

  org_text := nullif(coalesce(payload, previous)->>'organization_id', '');

  insert into public.horora_finance_change_events (
    organization_id,
    company_context,
    entity_table,
    entity_id,
    action,
    actor_user_id,
    actor_name,
    before_row,
    after_row
  ) values (
    case when org_text is null then null else org_text::uuid end,
    nullif(coalesce(payload, previous)->>'company_context', ''),
    tg_table_name,
    coalesce(payload, previous)->>'id',
    lower(tg_op),
    auth.uid(),
    nullif(
      coalesce(
        nullif(coalesce(payload, previous)->>'updated_by_name', ''),
        nullif(coalesce(payload, previous)->>'created_by_name', '')
      ),
      ''
    ),
    previous,
    payload
  );
  return null;
end;
$$;

comment on function public.horora_record_finance_change() is
  'Writes the real old and new row for a future finance change. Does not reconstruct missing history.';

revoke all on function public.horora_record_finance_change() from public;
revoke all on function public.horora_record_finance_change() from anon;
revoke all on function public.horora_record_finance_change() from authenticated;
revoke all on function public.horora_finance_change_events_append_only() from public;
revoke all on function public.horora_finance_change_events_append_only() from anon;
revoke all on function public.horora_finance_change_events_append_only() from authenticated;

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

commit;
