-- Internal management: folders, tags, and envelope organization.

create table if not exists public.folders (
  id text primary key,
  name text not null,
  color text not null default '#4f46e5',
  created_at bigint not null default (extract(epoch from now())::bigint)
);

create index if not exists idx_folders_name
  on public.folders (lower(name));

alter table public.envelopes
  add column if not exists folder_id text references public.folders(id) on delete set null;

create index if not exists idx_envelopes_folder_id
  on public.envelopes (folder_id)
  where folder_id is not null;

create table if not exists public.tags (
  id text primary key,
  name text not null,
  color text not null default '#0ea5e9',
  created_at bigint not null default (extract(epoch from now())::bigint)
);

create index if not exists idx_tags_name
  on public.tags (lower(name));

create table if not exists public.envelope_tags (
  envelope_id text not null references public.envelopes(id) on delete cascade,
  tag_id text not null references public.tags(id) on delete cascade,
  primary key (envelope_id, tag_id)
);

create index if not exists idx_envelope_tags_tag_id
  on public.envelope_tags (tag_id);
