-- PREPARED ONLY. Do not apply without a distinct database GO that names this
-- file and one database. This file was not applied on 2026-12-10.
-- It does not apply 20260525120000_phase_2b_2_finance_rls_views.sql.
-- It creates only public.direction_payroll_operational_summary.
-- Staging check the same evening: this view was absent and
-- public.payroll_company_summary was present. No other view is dropped.
-- No payroll row is written.

begin;

create or replace view public.direction_payroll_operational_summary as
select
  p.company_context,
  p.employe_id,
  p.employe_nom,
  p.first_work_date,
  p.last_work_date,
  p.total_hours
from public.payroll_company_summary p
where public.is_direction_or_admin();

comment on view public.direction_payroll_operational_summary is
  'Synthese operationnelle Direction sans montants (payroll_company_summary).';

revoke all on table public.direction_payroll_operational_summary from public, anon;
grant select on table public.direction_payroll_operational_summary to authenticated;

alter view public.direction_payroll_operational_summary set (security_invoker = false);

commit;
