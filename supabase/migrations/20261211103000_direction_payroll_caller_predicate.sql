-- Caller correction for 20261210223000.
-- organization_memberships and organization_companies are not granted to
-- authenticated, and their RLS is forced with no policy. The hour rows stay
-- on a security invoker view, so temps_titan and chauffeurs RLS still apply.
-- The authorization predicate runs as definer and returns only a boolean.

begin;

create or replace function public.horora_caller_can_read_direction_payroll(
  p_organization_id uuid,
  p_company_id uuid,
  p_company_context text
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog
as $$
  select exists (
    select 1
    from public.organization_memberships m
    join public.organization_companies oc
      on oc.organization_id = m.organization_id
     and oc.id = p_company_id
     and oc.status = 'active'
     and btrim(oc.company_code) <> 'all'
    where m.user_id = auth.uid()
      and m.status = 'active'
      and m.organization_id = p_organization_id
      and (
        m.role in ('organization_owner', 'organization_admin')
        or (
          m.role = 'direction'
          and public.has_app_permission('terrain')
        )
      )
      and (
        p_company_context is null
        or btrim(p_company_context) = btrim(oc.company_code)
      )
  );
$$;

comment on function public.horora_caller_can_read_direction_payroll(uuid, uuid, text) is
  'True only for the caller active organization, authorized company, and Direction payroll role. No amounts.';

revoke all on function public.horora_caller_can_read_direction_payroll(uuid, uuid, text) from public;
revoke all on function public.horora_caller_can_read_direction_payroll(uuid, uuid, text) from anon;
grant execute on function public.horora_caller_can_read_direction_payroll(uuid, uuid, text) to authenticated;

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
where public.horora_caller_can_read_direction_payroll(
  c.organization_id,
  c.organization_company_id,
  tt.company_context
)
group by tt.company_context, tt.employe_id, tt.employe_nom;

comment on view public.direction_payroll_operational_summary is
  'Heures Direction limitees a l organisation et a l entreprise autorisees de l appelant. Aucun montant.';

revoke all on table public.direction_payroll_operational_summary from public;
revoke all on table public.direction_payroll_operational_summary from anon;
revoke all on table public.direction_payroll_operational_summary from authenticated;
grant select on table public.direction_payroll_operational_summary to authenticated;

commit;
