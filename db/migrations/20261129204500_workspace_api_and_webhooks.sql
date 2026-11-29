-- Public REST API (/api/v1) & Outgoing Webhooks scoped by Workspace (Department).

-- 1. Optional external_id on envelopes for ERP / CRM correlation.
alter table public.envelopes
  add column if not exists external_id text;

create index if not exists idx_envelopes_workspace_external_id
  on public.envelopes (workspace_id, external_id)
  where external_id is not null;

-- 2. Extend api_keys with workspace isolation while keeping backward compatibility.
alter table public.api_keys
  add column if not exists workspace_id text references public.workspaces(id) on delete cascade,
  add column if not exists key_prefix text,
  add column if not exists is_active boolean not null default true,
  add column if not exists created_by text references public."user"(id) on delete set null;

create index if not exists idx_api_keys_workspace_id
  on public.api_keys (workspace_id);

update public.api_keys
set workspace_id = (select id from public.workspaces where slug = 'geral' limit 1)
where workspace_id is null;

update public.api_keys
set key_prefix = prefix
where key_prefix is null;

update public.api_keys
set created_by = user_id
where created_by is null;

update public.api_keys
set is_active = false
where revoked_at is not null and is_active = true;

-- 3. Workspace-scoped outgoing webhooks table.
create table if not exists public.webhooks (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  name text not null,
  url text not null,
  secret text not null,
  events jsonb not null default '[]'::jsonb,
  is_active boolean not null default true,
  created_at bigint not null default (extract(epoch from now())::bigint)
);

create index if not exists idx_webhooks_workspace_id
  on public.webhooks (workspace_id);

-- 4. Extend webhook_deliveries to record workspace webhook deliveries without breaking legacy endpoints.
alter table public.webhook_deliveries
  alter column endpoint_id drop not null;

alter table public.webhook_deliveries
  add column if not exists webhook_id text references public.webhooks(id) on delete cascade,
  add column if not exists event text,
  add column if not exists status_code integer,
  add column if not exists response_body text,
  add column if not exists success boolean;

create index if not exists idx_webhook_deliveries_webhook_id_created
  on public.webhook_deliveries (webhook_id, created_at desc)
  where webhook_id is not null;
