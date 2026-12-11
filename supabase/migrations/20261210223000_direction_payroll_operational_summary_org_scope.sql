-- CORRECTED REPLACEMENT. NOT APPLIED.
-- Do not apply supabase/migrations/20261210220000_direction_payroll_operational_summary_only.sql.
-- Do not apply supabase/migrations/20260525120000_phase_2b_2_finance_rls_views.sql.
-- Apply this file only after a distinct GO that names this file and one database.
--
-- Hour formula is the payroll_company_summary formula.
-- No salary, margin, or billable column is selected.
-- security_invoker stays true, so the caller's RLS still applies.
-- A row is visible only when auth.uid() has an active membership in the
-- employee's organization, the membership role may read Direction payroll,
-- and the row belongs to that employee's active company.

begin;

create or replace view public.direction_payroll_operational_summary
with (security_invoker = true) as
select
  tt.company_context,
  tt.employe_id,
  tt.employe_nom,
  min(tt.date_travail) as first_work_date,
  max(tt.date_travail) as last_work_date,
  sum(
    case
      when coalesce(tt.payable_minutes, 0) > 0 then tt.payable_minutes::numeric / 60.0
      else coalesce(tt.duree_heures, 0)
    end
  ) as total_hours
from public.temps_titan tt
join public.chauffeurs c
  on c.id = tt.employe_id
where exists (
  select 1
  from public.organization_memberships m
  join public.organization_companies oc
    on oc.organization_id = m.organization_id
   and oc.id = c.organization_company_id
   and oc.status = 'active'
   and btrim(oc.company_code) <> 'all'
  where m.user_id = auth.uid()
    and m.status = 'active'
    and m.organization_id = c.organization_id
    and (
      m.role in ('organization_owner', 'organization_admin')
      or (
        m.role = 'direction'
        and public.has_app_permission('terrain')
      )
    )
    and (
      tt.company_context is null
      or btrim(tt.company_context) = btrim(oc.company_code)
    )
)
group by tt.company_context, tt.employe_id, tt.employe_nom;

comment on view public.direction_payroll_operational_summary is
  'Heures Direction limitees a l organisation et a l entreprise autorisees de l appelant. Aucun montant.';

revoke all on table public.direction_payroll_operational_summary from public, anon;
grant select on table public.direction_payroll_operational_summary to authenticated;

commit;
