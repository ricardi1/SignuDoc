-- Multi-company / per-workspace branding, email, legal texts and WhatsApp (Evolution) settings.
-- NULL values inherit from global app_settings / environment variables.

create table if not exists public.workspace_settings (
  workspace_id text primary key references public.workspaces(id) on delete cascade,
  organization_name text,
  logo_key text,
  logo_hash text,
  logo_content_type text,
  logo_data bytea,
  brand_color text,
  sender_address text,
  support_address text,
  terms_url text,
  privacy_url text,
  consent_disclosure text,
  evolution_instance_name text,
  evolution_api_url text,
  evolution_api_key_enc text,
  updated_at timestamptz not null default now()
);
