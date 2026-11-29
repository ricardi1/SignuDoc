-- Optional Brazilian tax ID (CPF or CNPJ) for signers.
alter table public.signers
  add column if not exists tax_id text;
