begin;

-- Hosted ShapeOS has a legacy trigger that automatically confirms new users.
-- Keep its behavior for other profiles and have invited students confirm their
-- email through Supabase Auth's invitation link.
do $$
begin
  if to_regprocedure('public.auto_confirm_new_auth_user()') is not null then
    execute $sql$
      create or replace function public.auto_confirm_new_auth_user()
      returns trigger
      language plpgsql
      set search_path = ''
      as $function$
      begin
        if (new.raw_user_meta_data ->> 'tipo') is distinct from 'ALUNO' then
          new.email_confirmed_at := coalesce(new.email_confirmed_at, now());
        end if;
        return new;
      end;
      $function$
    $sql$;
  end if;
end;
$$;

create function shapeos_private.exigir_convite_para_novo_aluno()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Supabase Auth sets invited_at after inserting the user, in the same
  -- transaction. Read the final row rather than the INSERT event's snapshot.
  if not exists (
    select 1
    from auth.users
    where id = new.id and invited_at is not null
  ) or not exists (
    select 1
    from public.convites_aluno c
    join public.usuarios p on p.id = c.personal_id
    where c.email = lower(trim(new.email))
      and c.estado = 'PENDENTE'
      and c.expira_em > clock_timestamp()
      and p.tipo = 'PERSONAL'
      and p.status_conta = 'ATIVO'
  ) then
    raise exception 'O primeiro acesso de aluno exige um convite válido do personal.'
      using errcode = '42501';
  end if;
  return null;
end;
$$;

revoke all on function shapeos_private.exigir_convite_para_novo_aluno() from public, anon, authenticated;

create constraint trigger exigir_convite_para_novo_aluno
after insert on auth.users
deferrable initially deferred
for each row
when (new.raw_user_meta_data ->> 'tipo' = 'ALUNO')
execute function shapeos_private.exigir_convite_para_novo_aluno();

commit;
