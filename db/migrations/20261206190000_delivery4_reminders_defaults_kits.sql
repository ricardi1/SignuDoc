-- Entrega 4:
-- 1. Padrões de expiração e lembretes por Departamento (`workspaces`)
-- 2. Rastreamento de limite de lembretes e modo de ordem de assinatura em `envelopes`
-- 3. Entidade `envelope_documents` para Envelopes Multi-PDF (Kits de Documentos) com backfill retrocompatível

-- ============================================================================
-- 1. Padrões por Departamento (`workspaces`)
-- ============================================================================

alter table public.workspaces
  add column if not exists default_expiration_days integer,
  add column if not exists default_reminder_interval_days smallint not null default 0,
  add column if not exists default_max_reminders smallint not null default 3;

alter table public.workspaces
  drop constraint if exists workspaces_default_expiration_days_check;

alter table public.workspaces
  add constraint workspaces_default_expiration_days_check
    check (default_expiration_days is null or default_expiration_days between 1 and 365);

alter table public.workspaces
  drop constraint if exists workspaces_default_reminder_interval_days_check;

alter table public.workspaces
  add constraint workspaces_default_reminder_interval_days_check
    check (default_reminder_interval_days between 0 and 30);

alter table public.workspaces
  drop constraint if exists workspaces_default_max_reminders_check;

alter table public.workspaces
  add constraint workspaces_default_max_reminders_check
    check (default_max_reminders between 1 and 20);

-- ============================================================================
-- 2. Rastreamento de lembretes e modo de ordem em `envelopes`
-- ============================================================================

alter table public.envelopes
  add column if not exists max_reminders smallint not null default 3,
  add column if not exists reminders_sent_count integer not null default 0,
  add column if not exists last_reminder_at bigint,
  add column if not exists signing_order_mode text not null default 'parallel';

alter table public.envelopes
  drop constraint if exists envelopes_max_reminders_check;

alter table public.envelopes
  add constraint envelopes_max_reminders_check
    check (max_reminders between 1 and 20);

alter table public.envelopes
  drop constraint if exists envelopes_signing_order_mode_check;

alter table public.envelopes
  add constraint envelopes_signing_order_mode_check
    check (signing_order_mode in ('parallel', 'sequential'));

-- ============================================================================
-- 3. Tabela `envelope_documents` (Kits Multi-PDF) + backfill zero-downtime
-- ============================================================================

create table if not exists public.envelope_documents (
  id text primary key,
  envelope_id text not null references public.envelopes(id) on delete cascade,
  position integer not null check (position >= 1),
  title text not null,
  original_filename text not null,
  storage_path text not null,
  signed_storage_path text,
  original_sha256 text not null,
  signed_sha256 text,
  page_count integer not null check (page_count >= 1),
  page_start integer not null default 1 check (page_start >= 1),
  page_end integer not null default 1 check (page_end >= 1),
  created_at bigint not null default (extract(epoch from now())::bigint),
  unique (envelope_id, position)
);

create index if not exists idx_envelope_documents_envelope_id
  on public.envelope_documents (envelope_id, position);

-- Vincula campos posicionados ao documento específico do kit (nullable para retrocompatibilidade)
alter table public.fields
  add column if not exists document_id text references public.envelope_documents(id) on delete set null;

create index if not exists idx_fields_document_id
  on public.fields (document_id)
  where document_id is not null;

-- Backfill automático e idempotente: todo envelope existente (1 PDF) recebe seu registro na posição 1
insert into public.envelope_documents (
  id,
  envelope_id,
  position,
  title,
  original_filename,
  storage_path,
  signed_storage_path,
  original_sha256,
  signed_sha256,
  page_count,
  page_start,
  page_end,
  created_at
)
select
  'doc_' || e.id || '_1',
  e.id,
  1,
  coalesce(nullif(trim(e.title), ''), 'Documento 1'),
  coalesce(nullif(trim(e.source_pdf_filename), ''), 'documento.pdf'),
  coalesce(e.source_pdf_key, ''),
  e.signed_pdf_key,
  coalesce(e.source_pdf_hash, ''),
  e.signed_pdf_sha256,
  greatest(1, coalesce(e.page_count, 1)),
  1,
  greatest(1, coalesce(e.page_count, 1)),
  coalesce(e.created_at, extract(epoch from now())::bigint)
from public.envelopes e
where not exists (
  select 1 from public.envelope_documents d
  where d.envelope_id = e.id
);
