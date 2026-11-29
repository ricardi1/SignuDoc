-- Stage 8: Public signing links (from templates) and In-Person signing mode.

create table if not exists public.public_signing_links (
  id text primary key,
  template_id text not null references public.templates(id) on delete cascade,
  slug text not null unique,
  is_active boolean not null default true,
  max_submissions integer check (max_submissions is null or max_submissions > 0),
  submissions_count integer not null default 0 check (submissions_count >= 0),
  expires_at timestamptz,
  folder_id text references public.folders(id) on delete set null,
  created_by text not null references public."user"(id) on delete cascade,
  created_at bigint not null default (extract(epoch from now())::bigint)
);

create index if not exists idx_public_signing_links_template_id
  on public.public_signing_links (template_id);

alter table public.envelopes
  add column if not exists public_link_id text references public.public_signing_links(id) on delete set null;

create index if not exists idx_envelopes_public_link_id
  on public.envelopes (public_link_id)
  where public_link_id is not null;

alter table public.signers
  add column if not exists signed_in_person boolean not null default false,
  add column if not exists in_person_host_id text references public."user"(id) on delete set null;
