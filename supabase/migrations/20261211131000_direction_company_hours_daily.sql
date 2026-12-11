-- NOT APPLIED.
-- Distinct GO required. Name this file and one database before any apply.
-- Depends on public.horora_caller_can_read_direction_payroll from
-- 20261211103000_direction_payroll_caller_predicate.sql.
-- Does not replace public.direction_payroll_operational_summary.
-- Does not recompute hours: duree_heures stays the stored column.
-- The validated total remains the existing summary view.

begin;

create or replace view public.direction_company_hours_daily
with (security_invoker = true) as
select
  tt.id,
  tt.company_context,
  tt.employe_id,
  tt.employe_nom,
  tt.date_travail,
  tt.type_travail,
  tt.duree_heures
from public.temps_titan tt
join public.chauffeurs c
  on c.id = tt.employe_id
where public.horora_caller_can_read_direction_payroll(
  c.organization_id,
  c.organization_company_id,
  tt.company_context
);

comment on view public.direction_company_hours_daily is
  'Lignes horaires Direction par entreprise. Heures stockees, sans montant, meme isolation que le resume valide.';

revoke all on table public.direction_company_hours_daily from public;
revoke all on table public.direction_company_hours_daily from anon;
revoke all on table public.direction_company_hours_daily from authenticated;
grant select on table public.direction_company_hours_daily to authenticated;

commit;
