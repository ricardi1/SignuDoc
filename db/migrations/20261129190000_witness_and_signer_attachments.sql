-- Stage 7: Witness role and signer attachments.

alter table public.signers
  add column if not exists role text not null default 'signer';

alter table public.signers
  drop constraint if exists signers_role_check;

alter table public.signers
  add constraint signers_role_check
    check (role in ('signer', 'approver', 'witness', 'cc'));

alter table public.signers
  drop constraint if exists signers_copy_recipient_has_no_step;

alter table public.signers
  add constraint signers_copy_recipient_has_no_step
    check (role in ('signer', 'approver', 'witness') or signing_step is null);

alter table public.signers
  drop constraint if exists signers_copy_recipient_never_signs;

alter table public.signers
  add constraint signers_copy_recipient_never_signs
    check (
      role in ('signer', 'approver', 'witness')
      or (status = 'pending' and signing_token_hash is null)
    );

create table if not exists public.signer_attachments (
  id text primary key,
  envelope_id text not null references public.envelopes(id) on delete cascade,
  signer_id text not null references public.signers(id) on delete cascade,
  label text not null,
  required boolean not null default true,
  file_name text,
  mime_type text,
  file_size bigint,
  blob_url text,
  sha256_hash text,
  uploaded_at bigint,
  created_at bigint not null default (extract(epoch from now())::bigint)
);

create index if not exists idx_signer_attachments_envelope_id
  on public.signer_attachments (envelope_id);

create index if not exists idx_signer_attachments_signer_id
  on public.signer_attachments (signer_id);
