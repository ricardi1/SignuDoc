-- Expand signer geo_status to support captured/opted_out/timeout and record location_consent (idempotent).

alter table public.signers
  add column if not exists location_consent boolean;

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'signers'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%geo_status%'
  loop
    execute format('alter table public.signers drop constraint if exists %I', constraint_name);
  end loop;
end $$;

alter table public.signers
  add constraint signers_geo_status_check
  check (
    geo_status is null
    or geo_status in (
      'captured',
      'granted',
      'denied',
      'timeout',
      'unavailable',
      'opted_out',
      'skipped'
    )
  );
