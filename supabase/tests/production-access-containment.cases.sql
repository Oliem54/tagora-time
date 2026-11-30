\set ON_ERROR_STOP on

insert into public.livraisons_planifiees (id, company_context, date_livraison)
values
  (1, 'oliem_solutions', '2026-11-01'),
  (2, 'oliem_solutions', '2026-11-02'),
  (3, 'titan_produits_industriels', '2026-11-03');

insert into public.operation_proofs (module_source, source_id, type_preuve, nom, url_fichier, cree_par)
values
  ('livraison', '1', 'signature', 'signature', 'local://signature', '40000000-0000-4000-8000-000000000001'),
  ('livraison', '3', 'document', 'photo', 'local://photo', '40000000-0000-4000-8000-000000000002'),
  ('livraison', '3', 'voice', 'voix', 'local://voice', '40000000-0000-4000-8000-000000000002');

insert into storage.objects (bucket_id, name)
values ('photos-dossiers', 'operation-proofs/livraison/1/signature.png');

create or replace function public._contain_assert(p_name text, p_ok boolean)
returns void
language plpgsql
as $$
begin
  if not coalesce(p_ok, false) then
    raise exception 'CONTAIN_ASSERT_FAILED: %', p_name;
  end if;
end;
$$;

select public._contain_assert(
  'rows preserved',
  (select count(*) = 3 from public.livraisons_planifiees)
);
select public._contain_assert(
  'oliem rows preserved',
  (select count(*) = 2 from public.livraisons_planifiees where company_context = 'oliem_solutions')
);
select public._contain_assert(
  'allow all removed',
  (select count(*) = 0 from pg_catalog.pg_policies where policyname = 'allow all')
);
select public._contain_assert(
  'storage bucket policy removed',
  (select count(*) = 0 from pg_catalog.pg_policies where policyname in ('allow read 19jhn84_0', 'allow upload 19jhn84_0'))
);
select public._contain_assert(
  'authenticated truncate revoked',
  (select has_table_privilege('authenticated', 'public.livraisons_planifiees', 'TRUNCATE') is false)
);
select public._contain_assert(
  'anon select revoked',
  (select has_table_privilege('anon', 'public.livraisons_planifiees', 'SELECT') is false)
);
select public._contain_assert(
  'authenticated proof select revoked',
  (select has_table_privilege('authenticated', 'public.operation_proofs', 'SELECT') is false)
);
select public._contain_assert(
  'storage object preserved',
  (select count(*) = 1 from storage.objects)
);

set role anon;
do $$
declare
  seen integer;
begin
  select count(*) into seen from public.livraisons_planifiees;
  if seen <> 0 then
    raise exception 'CONTAIN_ASSERT_FAILED: anon read returned rows';
  end if;
exception
  when insufficient_privilege then
    null;
end $$;
do $$
begin
  insert into public.livraisons_planifiees (id, company_context) values (9, 'oliem_solutions');
  raise exception 'CONTAIN_ASSERT_FAILED: anon insert succeeded';
exception
  when insufficient_privilege then
    null;
end $$;
do $$
begin
  truncate public.livraisons_planifiees;
  raise exception 'CONTAIN_ASSERT_FAILED: anon truncate succeeded';
exception
  when insufficient_privilege then
    null;
end $$;
reset role;

set role authenticated;
do $$
declare
  seen integer;
begin
  select count(*) into seen
  from public.livraisons_planifiees
  where company_context in ('oliem_solutions', 'titan_produits_industriels');
  if seen <> 0 then
    raise exception 'CONTAIN_ASSERT_FAILED: authenticated read another company';
  end if;
exception
  when insufficient_privilege then
    null;
end $$;
do $$
declare
  seen integer;
begin
  select count(*) into seen from public.operation_proofs;
  if seen <> 0 then
    raise exception 'CONTAIN_ASSERT_FAILED: authenticated read a proof';
  end if;
exception
  when insufficient_privilege then
    null;
end $$;
do $$
declare
  seen integer;
begin
  select count(*) into seen from storage.objects;
  if seen <> 0 then
    raise exception 'CONTAIN_ASSERT_FAILED: authenticated read a stored file';
  end if;
exception
  when insufficient_privilege then
    null;
end $$;
do $$
begin
  insert into storage.objects (bucket_id, name) values ('photos-dossiers', 'operation-proofs/livraison/3/leak.png');
  raise exception 'CONTAIN_ASSERT_FAILED: storage upload succeeded';
exception
  when insufficient_privilege then
    null;
end $$;
do $$
begin
  truncate public.operation_proofs;
  raise exception 'CONTAIN_ASSERT_FAILED: authenticated truncate succeeded';
exception
  when insufficient_privilege then
    null;
end $$;
reset role;

set role service_role;
select public._contain_assert(
  'service role still reads preserved rows',
  (select count(*) = 3 from public.livraisons_planifiees)
);
reset role;

select public._contain_assert(
  'no user central table required',
  (select count(*) = 0 from pg_catalog.pg_class where relname = 'horora_user_central_profiles')
);
