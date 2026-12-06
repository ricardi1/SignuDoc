-- Entrega 5:
-- 1. Metadados ricos em `public.templates` (categoria, descrição, ordem, prazo/lembretes padrão, anexos exigidos, ativo)
-- 2. Tabela `public.template_documents` para modelos Multi-PDF (kits reutilizáveis) com backfill zero-downtime
-- 3. Coluna `instructions` em `public.signer_attachments`

-- ============================================================================
-- 1. Evolução de `public.templates`
-- ============================================================================

alter table public.templates
  add column if not exists description text,
  add column if not exists category text,
  add column if not exists signing_order_mode text not null default 'parallel',
  add column if not exists expiration_days integer,
  add column if not exists reminder_interval_days smallint not null default 0,
  add column if not exists max_reminders smallint not null default 3,
  add column if not exists active boolean not null default true,
  add column if not exists attachment_requirements jsonb not null default '[]'::jsonb;

alter table public.templates
  drop constraint if exists templates_signing_order_mode_check;

alter table public.templates
  add constraint templates_signing_order_mode_check
    check (signing_order_mode in ('parallel', 'sequential'));

alter table public.templates
  drop constraint if exists templates_expiration_days_check;

alter table public.templates
  add constraint templates_expiration_days_check
    check (expiration_days is null or expiration_days between 1 and 365);

alter table public.templates
  drop constraint if exists templates_reminder_interval_days_check;

alter table public.templates
  add constraint templates_reminder_interval_days_check
    check (reminder_interval_days between 0 and 30);

alter table public.templates
  drop constraint if exists templates_max_reminders_check;

alter table public.templates
  add constraint templates_max_reminders_check
    check (max_reminders between 1 and 20);

-- ============================================================================
-- 2. Tabela `public.template_documents` (Kits Multi-PDF em Modelos)
-- ============================================================================

create table if not exists public.template_documents (
  id text primary key,
  template_id text not null references public.templates(id) on delete cascade,
  position integer not null check (position >= 1),
  title text not null,
  original_filename text not null,
  storage_path text not null,
  original_sha256 text not null default '',
  page_count integer not null check (page_count >= 1),
  page_start integer not null default 1 check (page_start >= 1),
  page_end integer not null default 1 check (page_end >= 1),
  created_at bigint not null default (extract(epoch from now())::bigint),
  unique (template_id, position)
);

create index if not exists idx_template_documents_template_id
  on public.template_documents (template_id, position);

-- Backfill idempotente para modelos já existentes (posição 1)
insert into public.template_documents (
  id,
  template_id,
  position,
  title,
  original_filename,
  storage_path,
  original_sha256,
  page_count,
  page_start,
  page_end,
  created_at
)
select
  'tdoc_' || t.id || '_1',
  t.id,
  1,
  coalesce(nullif(trim(t.name), ''), 'Documento 1'),
  coalesce(nullif(trim(t.source_pdf_filename), ''), 'modelo.pdf'),
  coalesce(t.source_pdf_key, ''),
  '',
  greatest(1, coalesce(t.page_count, 1)),
  1,
  greatest(1, coalesce(t.page_count, 1)),
  coalesce(t.created_at, extract(epoch from now())::bigint)
from public.templates t
where not exists (
  select 1 from public.template_documents td
  where td.template_id = t.id
);

-- ============================================================================
-- 3. Instruções opcionais em `public.signer_attachments`
-- ============================================================================

alter table public.signer_attachments
  add column if not exists instructions text;
