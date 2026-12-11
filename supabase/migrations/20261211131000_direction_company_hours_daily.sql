-- NOT APPLIED.
-- The 2026-12-11 GO named SHA256 E063172C6E6E2B2B4AD42D0012CC06E059986B0F1FB7C5100CA8DAB9C1CD7918.
-- That text showed only stored duree_heures. The validated summary uses
-- payable_minutes / 60 when that value is positive, otherwise duree_heures.
-- Application of the previous text was stopped. This file awaits a new GO
-- that names its new fingerprint and the database qokyobcvplzufshydhih.
-- Depends on public.horora_caller_can_read_direction_payroll from
-- 20261211103000_direction_payroll_caller_predicate.sql.
-- Does not replace public.direction_payroll_operational_summary.
-- company_context stays the stored value. The hour column uses the same
-- payable rule as the summary. No salary amount is selected.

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
  case
    when coalesce(tt.payable_minutes, 0) > 0 then tt.payable_minutes::numeric / 60.0
    else coalesce(tt.duree_heures, 0)
  end as duree_heures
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
