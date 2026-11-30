begin;

alter table public.personal_pix_payments add column renew_access_from timestamptz;

create or replace function public.reserve_personal_pix(p_personal uuid, p_plan text, p_cents integer, p_email text)
returns public.personal_pix_payments
language plpgsql security invoker set search_path = ''
as $$
declare
  charge public.personal_pix_payments;
  active_charge public.personal_pix_payments;
  renewal_base timestamptz;
  checked_at timestamptz;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_personal::text, 208));
  checked_at := clock_timestamp();

  select * into charge from public.personal_pix_payments
  where personal_id = p_personal and state in ('creating', 'pending');
  if found then return charge; end if;

  select * into active_charge from public.personal_pix_payments
  where personal_id = p_personal and state = 'approved' and access_until > checked_at
  order by access_until desc limit 1;
  if found then
    if p_plan = 'demo' or active_charge.plan <> p_plan
        or active_charge.access_until > checked_at + interval '168 hours' then
      return null;
    end if;
    renewal_base := active_charge.access_until;
  end if;

  insert into public.personal_pix_payments(personal_id, plan, amount_cents, payer_email, renew_access_from)
  values (p_personal, p_plan, p_cents, p_email, renewal_base)
  returning * into charge;
  return charge;
end;
$$;

create table shapeos_private.personal_billing_settings (
  singleton boolean primary key default true check (singleton),
  enforce_student_limit boolean not null default false
);
revoke all on shapeos_private.personal_billing_settings from public, anon, authenticated, service_role;
insert into shapeos_private.personal_billing_settings default values;

create function public.personal_student_limit(p_personal uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  checked_at timestamptz;
  paid_plan text;
  trial_started_at timestamptz;
begin
  if not exists (select 1 from shapeos_private.personal_billing_settings where enforce_student_limit) then
    return null;
  end if;

  checked_at := clock_timestamp();
  select plan into paid_plan from public.personal_pix_payments
  where personal_id = p_personal and state = 'approved' and plan in ('pro', 'performance')
    and access_until > checked_at
  order by access_until desc limit 1;
  select criado_em into trial_started_at from public.usuarios where id = p_personal;
  return case paid_plan
    when 'pro' then 20
    when 'performance' then 50
    else case when checked_at < trial_started_at + interval '240 hours' then 5 else 1 end
  end;
end;
$$;
revoke all on function public.personal_student_limit(uuid) from public, anon, authenticated;
grant execute on function public.personal_student_limit(uuid) to service_role;

create function shapeos_private.limit_personal_active_students()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  student_limit integer;
begin
  if new.status is distinct from 'ATIVO' then return new; end if;
  if tg_op = 'UPDATE' then
    if old.status = 'ATIVO' and old.personal_id = new.personal_id then return new; end if;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.personal_id::text, 209));
  student_limit := public.personal_student_limit(new.personal_id);
  if student_limit is null then return new; end if;
  if exists (select 1 from public.personal_alunos
    where personal_id = new.personal_id and aluno_id = new.aluno_id and status = 'ATIVO') then
    return new;
  end if;

  if (select count(*) from public.personal_alunos
    where personal_id = new.personal_id and status = 'ATIVO') >= student_limit then
    raise exception 'O personal atingiu o limite de alunos ativos do seu plano.' using errcode = 'P2001';
  end if;
  return new;
end;
$$;
revoke all on function shapeos_private.limit_personal_active_students() from public, anon, authenticated;
create trigger limit_personal_active_students
before insert or update of status, personal_id on public.personal_alunos
for each row execute function shapeos_private.limit_personal_active_students();

commit;
