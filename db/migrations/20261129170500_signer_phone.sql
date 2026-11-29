-- Optional WhatsApp phone number for signers (normalized with DDI 55).
alter table public.signers
  add column if not exists phone text;
