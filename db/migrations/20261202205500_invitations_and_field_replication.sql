-- Workspace user invitations (email + shareable link + RBAC) and field replication grouping.

create table if not exists public.workspace_invitations (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  email text not null,
  role_id text not null references public.workspace_roles(id) on delete restrict,
  token text not null unique,
  invited_by text references public."user"(id) on delete set null,
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_workspace_invitations_workspace_email
  on public.workspace_invitations (workspace_id, email);

create index if not exists idx_workspace_invitations_token
  on public.workspace_invitations (token);

alter table public.fields
  add column if not exists replica_group_id text;

create index if not exists idx_fields_replica_group_id
  on public.fields (envelope_id, replica_group_id)
  where replica_group_id is not null;
