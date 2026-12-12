-- NOT APPLIED.
-- Distinct GO required. Name this file's SHA256 and the database
-- qokyobcvplzufshydhih before applying.
-- Does not replace direction_payroll_operational_summary or
-- direction_company_hours_daily. Their payable formula stays
-- payable_minutes / 60 when positive, otherwise duree_heures.
-- A stored company_context stays visible after the employee changes company,
-- when that company is still active in the same organization.
-- A null company_context keeps the previous guard: the employee's current
-- company must be an active company of that organization.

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
        (
          p_company_context is null
          and exists (
            select 1
            from public.organization_companies current_company
            where current_company.organization_id = m.organization_id
              and current_company.id = p_company_id
              and current_company.status = 'active'
              and btrim(current_company.company_code) <> 'all'
          )
        )
        or (
          p_company_context is not null
          and exists (
            select 1
            from public.organization_companies oc
            where oc.organization_id = m.organization_id
              and oc.status = 'active'
              and btrim(oc.company_code) <> 'all'
              and btrim(oc.company_code) = btrim(p_company_context)
          )
        )
      )
  );
$$;

comment on function public.horora_caller_can_read_direction_payroll(uuid, uuid, text) is
  'Direction payroll read for the caller organization. Stored company hours stay visible. A null company still requires the employee current company to be active. No amounts.';

revoke all on function public.horora_caller_can_read_direction_payroll(uuid, uuid, text) from public;
revoke all on function public.horora_caller_can_read_direction_payroll(uuid, uuid, text) from anon;
grant execute on function public.horora_caller_can_read_direction_payroll(uuid, uuid, text) to authenticated;

commit;
