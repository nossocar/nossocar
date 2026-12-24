-- A segunda cópia dos selos. Só cresce: nem a própria função consegue mudar ou apagar um elo já guardado.
create table if not exists public.selos (
  uf text not null check (uf ~ '^[a-z]{2}$'),
  seq integer not null check (seq > 0),
  linha text not null check (length(linha) < 4000),
  tsr text check (length(tsr) < 60000),
  guardado_em timestamptz not null default now(),
  primary key (uf, seq)
);
alter table public.selos enable row level security;
revoke all on public.selos from anon, authenticated;

create or replace function public.selos_nao_muda() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'um selo guardado não muda'; end $$;
drop trigger if exists selos_nao_muda on public.selos;
create trigger selos_nao_muda before update or delete on public.selos for each row execute function public.selos_nao_muda();
drop trigger if exists selos_nao_esvazia on public.selos;
create trigger selos_nao_esvazia before truncate on public.selos for each statement execute function public.selos_nao_muda();

create or replace function public.selos_ultimos() returns table (uf text, seq integer, linha text) language sql stable security definer set search_path = '' as $$
  select distinct on (s.uf) s.uf, s.seq, s.linha from public.selos s order by s.uf, s.seq desc;
$$;
create or replace function public.selos_guarda(uf_ text, seq_ integer, linha_ text, tsr_ text) returns void language sql security definer set search_path = '' as $$
  insert into public.selos (uf, seq, linha, tsr) values (uf_, seq_, linha_, tsr_) on conflict do nothing;
$$;
revoke all on function public.selos_nao_muda(), public.selos_ultimos(), public.selos_guarda(text, integer, text, text) from public, anon, authenticated;
grant execute on function public.selos_ultimos(), public.selos_guarda(text, integer, text, text) to service_role;

-- O mesmo bilhete do relógio (relogio/banco.sql), entregue a esta função. Duas vezes por dia, depois que as regiões publicam.
create or replace function public.testemunha_toca() returns uuid language plpgsql security definer set search_path = '' as $$
declare b uuid;
begin
  insert into public.relogio (tarefa) values ('testemunha') returning bilhete into b;
  perform net.http_post(url := 'https://ilkkcruizmtrihkhbbyy.supabase.co/functions/v1/testemunha', body := jsonb_build_object('bilhete', b),
    headers := '{"content-type":"application/json"}'::jsonb, timeout_milliseconds := 120000);
  return b;
end $$;
revoke all on function public.testemunha_toca() from public, anon, authenticated;
select cron.schedule('testemunha', '15 12,19 * * *', $$select public.testemunha_toca()$$);
