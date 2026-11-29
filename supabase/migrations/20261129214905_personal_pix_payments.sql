begin;

create table public.personal_pix_payments (
  id uuid primary key default gen_random_uuid(),
  personal_id uuid not null references public.usuarios(id),
  plan text not null check (plan in ('pro', 'performance', 'demo')),
  amount_cents integer not null check (amount_cents > 0),
  payer_email text not null,
  state text not null default 'creating' check (state in ('creating', 'pending', 'approved', 'closed', 'reversed')),
  provider_id text unique,
  provider_updated_at timestamptz,
  access_until timestamptz,
  expires_at timestamptz not null default now() + interval '1 hour',
  qr_code text,
  qr_image text,
  created_at timestamptz not null default now()
);

create unique index personal_pix_one_open
  on public.personal_pix_payments (personal_id) where state in ('creating', 'pending');

create index personal_pix_active_access
  on public.personal_pix_payments (personal_id, access_until desc) where state = 'approved';

alter table public.personal_pix_payments enable row level security;
revoke all on public.personal_pix_payments from public, anon, authenticated;
grant select, insert, update on public.personal_pix_payments to service_role;

create function public.reserve_personal_pix(p_personal uuid, p_plan text, p_cents integer, p_email text)
returns public.personal_pix_payments
language plpgsql security invoker set search_path = ''
as $$
declare
  charge public.personal_pix_payments;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_personal::text, 208));
  select * into charge from public.personal_pix_payments
  where personal_id = p_personal
    and (state in ('creating', 'pending') or (state = 'approved' and access_until > now()))
  order by (state = 'approved') desc
  limit 1;
  if found then
    if charge.state = 'approved' then return null; end if;
    return charge;
  end if;

  insert into public.personal_pix_payments(personal_id, plan, amount_cents, payer_email)
  values (p_personal, p_plan, p_cents, p_email)
  returning * into charge;
  return charge;
end;
$$;
revoke all on function public.reserve_personal_pix(uuid,text,integer,text) from public, anon, authenticated;
grant execute on function public.reserve_personal_pix(uuid,text,integer,text) to service_role;

commit;
