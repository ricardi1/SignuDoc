-- Security and evidence package: WhatsApp OTP verification and optional GPS geolocation.

alter table public.envelopes
  add column if not exists require_whatsapp_otp boolean not null default false,
  add column if not exists request_geolocation boolean not null default false;

alter table public.signers
  add column if not exists whatsapp_otp_hash text,
  add column if not exists whatsapp_otp_expires_at bigint,
  add column if not exists whatsapp_otp_sent_at bigint,
  add column if not exists whatsapp_otp_attempts integer not null default 0,
  add column if not exists geo_lat double precision,
  add column if not exists geo_lng double precision,
  add column if not exists geo_accuracy double precision,
  add column if not exists geo_status text
    check (geo_status is null or geo_status in ('granted', 'denied', 'unavailable', 'skipped'));
