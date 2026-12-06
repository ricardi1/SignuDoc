-- Delivery 7A: Persistent Webhook Retry Queue with Dead-Letter,
-- Administrative Audit Trail (LGPD), Operational Alerts, and Cron Heartbeats.

-- 1. Extend public.webhook_deliveries with multi-company/workspace retry & dead-letter fields
alter table public.webhook_deliveries
  add column if not exists company_id text references public.companies(id) on delete set null,
  add column if not exists workspace_id text references public.workspaces(id) on delete set null,
  add column if not exists target_url text,
  add column if not exists max_attempts integer not null default 6,
  add column if not exists next_attempt_at bigint,
  add column if not exists last_http_status integer,
  add column if not exists last_error_summary text,
  add column if not exists idempotency_key text;

create index if not exists idx_webhook_deliveries_retry_due
  on public.webhook_deliveries (status, next_attempt_at)
  where webhook_id is not null and status in ('pending', 'retrying');

create index if not exists idx_webhook_deliveries_company_created
  on public.webhook_deliveries (company_id, created_at desc)
  where company_id is not null;

create index if not exists idx_webhook_deliveries_workspace_created
  on public.webhook_deliveries (workspace_id, created_at desc)
  where workspace_id is not null;

create unique index if not exists idx_webhook_deliveries_idempotency
  on public.webhook_deliveries (idempotency_key)
  where idempotency_key is not null;

-- Backfill workspace_id, company_id and target_url for existing workspace webhook deliveries
update public.webhook_deliveries wd
set
  workspace_id = coalesce(wd.workspace_id, w.workspace_id),
  company_id = coalesce(wd.company_id, ws.company_id),
  target_url = coalesce(wd.target_url, w.url),
  last_http_status = coalesce(wd.last_http_status, wd.status_code),
  last_error_summary = coalesce(wd.last_error_summary, left(wd.last_error, 400))
from public.webhooks w
left join public.workspaces ws on ws.id = w.workspace_id
where wd.webhook_id = w.id
  and (wd.workspace_id is null or wd.company_id is null or wd.target_url is null);

-- 2. Append-only Administrative Audit Log (LGPD)
create table if not exists public.admin_audit_logs (
  id text primary key,
  occurred_at bigint not null default (extract(epoch from now())::bigint),
  actor_user_id text references public."user"(id) on delete set null,
  actor_name text not null,
  actor_role text not null,
  company_id text references public.companies(id) on delete set null,
  workspace_id text references public.workspaces(id) on delete set null,
  action text not null,
  category text not null default 'security',
  resource_type text not null,
  resource_id text,
  resource_label text,
  ip_address text,
  metadata_json jsonb not null default '{}'::jsonb
);

create index if not exists idx_admin_audit_logs_occurred
  on public.admin_audit_logs (occurred_at desc);

create index if not exists idx_admin_audit_logs_company_occurred
  on public.admin_audit_logs (company_id, occurred_at desc);

create index if not exists idx_admin_audit_logs_workspace_occurred
  on public.admin_audit_logs (workspace_id, occurred_at desc);

create index if not exists idx_admin_audit_logs_actor_occurred
  on public.admin_audit_logs (actor_user_id, occurred_at desc);

create index if not exists idx_admin_audit_logs_category_occurred
  on public.admin_audit_logs (category, occurred_at desc);

-- 3. Operational Alert Config (global when company_id IS NULL, or scoped per company)
create table if not exists public.operational_alert_configs (
  id text primary key,
  company_id text references public.companies(id) on delete cascade,
  recipient_emails jsonb not null default '[]'::jsonb,
  alert_webhook_url text,
  alert_on_webhook_dead_letter boolean not null default true,
  alert_on_email_failure boolean not null default true,
  alert_on_queue_backlog boolean not null default true,
  queue_backlog_minutes integer not null default 30,
  alert_on_batch_high_failure boolean not null default true,
  cooldown_minutes integer not null default 30,
  updated_by text references public."user"(id) on delete set null,
  updated_at bigint not null default (extract(epoch from now())::bigint)
);

create unique index if not exists idx_operational_alert_configs_company
  on public.operational_alert_configs (company_id)
  where company_id is not null;

create unique index if not exists idx_operational_alert_configs_global
  on public.operational_alert_configs ((company_id is null))
  where company_id is null;

-- 4. Operational Alert Logs (history, cooldown tracking, acknowledge/resolve)
create table if not exists public.operational_alert_logs (
  id text primary key,
  company_id text references public.companies(id) on delete set null,
  workspace_id text references public.workspaces(id) on delete set null,
  alert_type text not null,
  source_key text not null,
  severity text not null default 'warning',
  title text not null,
  message text not null,
  delivered_via jsonb not null default '[]'::jsonb,
  status text not null default 'open',
  acknowledged_by text references public."user"(id) on delete set null,
  acknowledged_at bigint,
  created_at bigint not null default (extract(epoch from now())::bigint)
);

create index if not exists idx_operational_alert_logs_cooldown
  on public.operational_alert_logs (alert_type, source_key, created_at desc);

create index if not exists idx_operational_alert_logs_company_created
  on public.operational_alert_logs (company_id, created_at desc);

-- 5. Cron Job Heartbeats (for system health monitoring)
create table if not exists public.cron_job_heartbeats (
  job_name text primary key,
  last_run_at bigint not null,
  last_status text not null default 'ok',
  last_summary jsonb not null default '{}'::jsonb,
  updated_at bigint not null default (extract(epoch from now())::bigint)
);
