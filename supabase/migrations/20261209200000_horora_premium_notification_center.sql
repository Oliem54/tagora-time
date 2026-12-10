-- Centre Notifications & SMS. Lecture et écriture réservées au rôle service.
-- Aucune policy authenticated : un lien ou une session employé ne lit pas la configuration d'une autre organisation.

create table if not exists public.horodateur_notification_center (
  organization_id uuid primary key,
  config jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists public.horodateur_notification_center_audit (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  changed_by uuid,
  previous_config jsonb,
  next_config jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists horodateur_notification_center_audit_org_created
  on public.horodateur_notification_center_audit (organization_id, created_at desc);

create table if not exists public.horodateur_sms_action_tokens (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  organization_id uuid not null,
  employee_id integer not null,
  audience text not null,
  recipient_ref text not null,
  event_type text not null,
  work_date date not null,
  scheduled_label text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  choice text,
  declared_time text,
  actor_user_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists horodateur_sms_action_tokens_event
  on public.horodateur_sms_action_tokens (organization_id, employee_id, work_date, event_type);

alter table public.horodateur_notification_center enable row level security;
alter table public.horodateur_notification_center_audit enable row level security;
alter table public.horodateur_sms_action_tokens enable row level security;

revoke all on table public.horodateur_notification_center from public, anon, authenticated;
revoke all on table public.horodateur_notification_center_audit from public, anon, authenticated;
revoke all on table public.horodateur_sms_action_tokens from public, anon, authenticated;
