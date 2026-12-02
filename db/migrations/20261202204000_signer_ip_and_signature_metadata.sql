-- Add signed_ip and signature typography metadata on signers (idempotent).

alter table public.signers
  add column if not exists signed_ip text,
  add column if not exists signature_mode text check (signature_mode is null or signature_mode in ('typed', 'drawn')),
  add column if not exists signature_font text,
  add column if not exists signature_text text;
