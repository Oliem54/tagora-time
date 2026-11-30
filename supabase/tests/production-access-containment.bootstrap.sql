-- Reproduces the Production privileges observed on 2026-11-29.
-- Isolated database only. No production connection.

create schema if not exists auth;
create or replace function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
create or replace function auth.role()
returns text
language sql
stable
as $$
  select current_user;
$$;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin nobypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end $$;
grant usage on schema public to anon, authenticated, service_role;
grant authenticated to postgres;
grant anon to postgres;
grant service_role to postgres;

create table if not exists public.livraisons_planifiees (
  id bigint primary key,
  company_context text not null,
  date_livraison date null
);
create table if not exists public.operation_proofs (
  id bigint generated always as identity primary key,
  module_source text not null,
  source_id text not null,
  type_preuve text not null,
  nom text not null,
  url_fichier text not null,
  cree_par uuid null
);

grant all on table public.livraisons_planifiees to anon, authenticated, service_role;
grant all on table public.operation_proofs to anon, authenticated, service_role;
alter table public.livraisons_planifiees enable row level security;
alter table public.operation_proofs enable row level security;

drop policy if exists "allow all" on public.livraisons_planifiees;
create policy "allow all"
  on public.livraisons_planifiees
  for all
  to public
  using (true)
  with check (true);

drop policy if exists "operation_proofs_select_policy" on public.operation_proofs;
create policy "operation_proofs_select_policy"
  on public.operation_proofs
  for select
  to authenticated
  using (auth.role() = 'authenticated');

drop policy if exists "operation_proofs_insert_policy" on public.operation_proofs;
create policy "operation_proofs_insert_policy"
  on public.operation_proofs
  for insert
  to authenticated
  with check (
    auth.role() = 'authenticated'
    and (cree_par is null or cree_par = auth.uid())
  );

drop policy if exists "operation_proofs_delete_policy" on public.operation_proofs;
create policy "operation_proofs_delete_policy"
  on public.operation_proofs
  for delete
  to authenticated
  using (cree_par = auth.uid());

create schema if not exists storage;
create table if not exists storage.buckets (
  id text primary key,
  public boolean not null
);
create table if not exists storage.objects (
  id bigint generated always as identity primary key,
  bucket_id text not null,
  name text not null
);
insert into storage.buckets (id, public)
values ('photos-dossiers', false)
on conflict (id) do update set public = false;
grant usage on schema storage to anon, authenticated, service_role;
grant all on storage.objects to anon, authenticated, service_role;
alter table storage.objects enable row level security;
drop policy if exists "allow read 19jhn84_0" on storage.objects;
create policy "allow read 19jhn84_0"
  on storage.objects
  for select
  to public
  using (bucket_id = 'photos-dossiers');
drop policy if exists "allow upload 19jhn84_0" on storage.objects;
create policy "allow upload 19jhn84_0"
  on storage.objects
  for insert
  to public
  with check (bucket_id = 'photos-dossiers');
