-- Phase A containment. Apply this file alone to Production.
-- It does not create User Central, identities, or company grants.
-- It does not update or delete delivery rows or storage objects.
--
-- Observed Production state this file removes:
--   livraisons_planifiees policy "allow all" FOR ALL TO public USING (true)
--   anon and authenticated privileges including TRUNCATE
--   operation_proofs policies that expose every row to authenticated
--   storage policies that allow read and upload for the whole photos-dossiers bucket
--
-- Do not restore "allow all" as a rollback. Direct access stays closed.
-- Later company policies are not dropped: only the permissive names above.

begin;

revoke all on table public.livraisons_planifiees from public;
revoke all on table public.livraisons_planifiees from anon;
revoke all on table public.livraisons_planifiees from authenticated;

revoke all on table public.operation_proofs from public;
revoke all on table public.operation_proofs from anon;
revoke all on table public.operation_proofs from authenticated;

alter table public.livraisons_planifiees enable row level security;
alter table public.livraisons_planifiees force row level security;
alter table public.operation_proofs enable row level security;
alter table public.operation_proofs force row level security;

drop policy if exists "allow all" on public.livraisons_planifiees;
drop policy if exists "livraisons_planifiees_select_policy" on public.livraisons_planifiees;
drop policy if exists "livraisons_planifiees_insert_policy" on public.livraisons_planifiees;
drop policy if exists "livraisons_planifiees_update_policy" on public.livraisons_planifiees;
drop policy if exists "livraisons_planifiees_delete_policy" on public.livraisons_planifiees;

drop policy if exists "operation_proofs_select_policy" on public.operation_proofs;
drop policy if exists "operation_proofs_insert_policy" on public.operation_proofs;
drop policy if exists "operation_proofs_delete_policy" on public.operation_proofs;

do $$
begin
  if exists (
    select 1
    from pg_catalog.pg_namespace
    where nspname = 'storage'
  ) then
    execute 'drop policy if exists "allow read 19jhn84_0" on storage.objects';
    execute 'drop policy if exists "allow upload 19jhn84_0" on storage.objects';
  end if;
end $$;

-- Trace this single file when the Supabase migration history table exists.
-- A full `supabase db push` is not the apply method.
do $$
declare
  has_version boolean;
  has_name boolean;
  has_statements boolean;
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    return;
  end if;
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'supabase_migrations'
      and table_name = 'schema_migrations'
      and column_name = 'version'
  ) into has_version;
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'supabase_migrations'
      and table_name = 'schema_migrations'
      and column_name = 'name'
  ) into has_name;
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'supabase_migrations'
      and table_name = 'schema_migrations'
      and column_name = 'statements'
  ) into has_statements;
  if has_version and has_name and has_statements then
    insert into supabase_migrations.schema_migrations (version, name, statements)
    values ('20261129180000', 'production_access_containment', array[]::text[])
    on conflict (version) do nothing;
  elsif has_version and has_name then
    insert into supabase_migrations.schema_migrations (version, name)
    values ('20261129180000', 'production_access_containment')
    on conflict (version) do nothing;
  elsif has_version then
    insert into supabase_migrations.schema_migrations (version)
    values ('20261129180000')
    on conflict (version) do nothing;
  end if;
end $$;

commit;
