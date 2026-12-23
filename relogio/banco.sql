-- O relógio, no banco de São Paulo. O pg_cron toca na hora, grava um bilhete e chama a função relogio. O bilhete vale uma vez, por cinco minutos,
-- e só diz qual tarefa da lista é. Quem está fora não consegue criar bilhete nem ler esta tabela.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create table if not exists public.relogio (
  bilhete uuid primary key default gen_random_uuid(),
  quando timestamptz not null default now(),
  tarefa text not null,
  usado timestamptz,
  resultado jsonb
);
alter table public.relogio enable row level security;
revoke all on public.relogio from anon, authenticated;

create or replace function public.relogio_toca(tarefa_ text) returns uuid language plpgsql security definer set search_path = '' as $$
declare b uuid;
begin
  delete from public.relogio where quando < now() - interval '400 days';
  insert into public.relogio (tarefa) values (tarefa_) returning bilhete into b;
  perform net.http_post(url := 'https://ilkkcruizmtrihkhbbyy.supabase.co/functions/v1/relogio', body := jsonb_build_object('bilhete', b),
    headers := '{"content-type":"application/json"}'::jsonb, timeout_milliseconds := 90000);
  return b;
end $$;

create or replace function public.relogio_usa(bilhete_ uuid) returns text language sql security definer set search_path = '' as $$
  update public.relogio set usado = now() where bilhete = bilhete_ and usado is null and quando > now() - interval '5 minutes' returning tarefa;
$$;

create or replace function public.relogio_anota(bilhete_ uuid, resultado_ jsonb) returns void language sql security definer set search_path = '' as $$
  update public.relogio set resultado = resultado_ where bilhete = bilhete_ and resultado is null;
$$;

revoke all on function public.relogio_toca(text), public.relogio_usa(uuid), public.relogio_anota(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.relogio_usa(uuid), public.relogio_anota(uuid, jsonb) to service_role;

-- Horas em UTC (Brasília é três a menos). A leitura do dia sai às 3h10; o reforço, às 7h10 e às 13h10, só pega o que ficou para trás.
select cron.schedule('leitura', '10 6 * * *', $$select public.relogio_toca('leitura')$$);
select cron.schedule('reforco', '10 10,16 * * *', $$select public.relogio_toca('reforco')$$);
select cron.schedule('ambientais', '30 4 * * *', $$select public.relogio_toca('ambientais')$$);
select cron.schedule('consulta', '40 5,17 * * *', $$select public.relogio_toca('consulta')$$);
select cron.schedule('regioes', '35 6,10,16 * * *', $$select public.relogio_toca('regioes')$$);
select cron.schedule('portal', '30 7,11,17 * * *', $$select public.relogio_toca('portal')$$);
select cron.schedule('vigia', '0 12 * * *', $$select public.relogio_toca('vigia')$$);
