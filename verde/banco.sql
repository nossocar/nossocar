-- Reserva legal e APP: a cópia dos imóveis que alguém já abriu. Guarda o imóvel e o dia da recarga do Sicar. Não guarda quem abriu nem a que horas.
create table if not exists public.verde (cod text primary key, carga date not null, dados jsonb not null, bytes integer not null);
create table if not exists public.verde_fila (um boolean primary key default true check (um), proxima timestamptz not null default now());
insert into public.verde_fila default values on conflict do nothing;
create table if not exists public.uso_verde (dia date primary key, pedidos bigint not null default 0, bytes bigint not null default 0);
alter table public.verde enable row level security;
alter table public.verde_fila enable row level security;
alter table public.uso_verde enable row level security;
revoke all on public.verde, public.verde_fila, public.uso_verde from anon, authenticated;

-- Uma pergunta por vez ao Sicar, com pausa, venha de quem vier. Devolve quantos milissegundos esperar; quem esperaria demais não entra na fila.
create or replace function public.verde_vez(pausa_ integer) returns integer language plpgsql security definer set search_path = '' as $$
declare p timestamptz;
begin
  select proxima into p from public.verde_fila for update;
  p := greatest(p, clock_timestamp());
  if p <= clock_timestamp() + interval '9 seconds' then update public.verde_fila set proxima = p + make_interval(secs => pausa_ / 1000.0) where um; end if;
  return ceil(extract(epoch from p - clock_timestamp()) * 1000);
end $$;

create or replace function public.verde_guardado(cod_ text) returns json language sql stable security definer set search_path = '' as $$
  select json_build_object('carga', carga, 'dados', dados) from public.verde where cod = cod_;
$$;

-- Cabe até 300 MB. Cheio, saem primeiro as cópias de recargas antigas; se não houver, o imóvel novo só não é guardado.
create or replace function public.verde_guarda(cod_ text, carga_ date, dados_ jsonb, bytes_ integer) returns void language plpgsql security definer set search_path = '' as $$
begin
  if pg_catalog.pg_total_relation_size('public.verde') > 300 * 1024 * 1024 then delete from public.verde where carga < carga_; return; end if;
  insert into public.verde (cod, carga, dados, bytes) values (cod_, carga_, dados_, bytes_) on conflict (cod) do update set carga = excluded.carga, dados = excluded.dados, bytes = excluded.bytes;
end $$;

create or replace function public.verde_situacao() returns json language sql stable security definer set search_path = '' as $$
  select json_build_object('recusa', (select max(quando) from public.consultas where pedido = 'verde' and http in (401, 403, 429) and quando > now() - interval '24 hours'));
$$;

-- O que saiu no mês: só as visitas, e o projeto inteiro (leitor, API e este serviço), porque a franquia gratuita é uma só.
create or replace function public.uso_do_verde(bytes_ bigint, pedidos_ integer) returns json language plpgsql security definer set search_path = '' as $$
declare v bigint; mes date := date_trunc('month', now() at time zone 'America/Sao_Paulo')::date;
begin
  if pedidos_ > 0 then
    insert into public.uso_verde as u (dia, pedidos, bytes) values ((now() at time zone 'America/Sao_Paulo')::date, pedidos_, bytes_)
    on conflict (dia) do update set pedidos = u.pedidos + excluded.pedidos, bytes = u.bytes + excluded.bytes;
  end if;
  select coalesce(sum(bytes), 0) into v from public.uso_verde where dia >= mes;
  return json_build_object('visitas', v, 'projeto', v + coalesce((select sum(bytes) from public.uso_api where dia >= mes), 0)
    + coalesce((select sum(enviados) from public.consultas where quando >= date_trunc('month', now())), 0));
end $$;

-- O leitor diário tem conta própria: uma recusa ou um gasto deste serviço não pode parar a leitura do dia, e vice-versa.
create or replace function public.situacao_do_leitor() returns json language sql stable set search_path = '' as $$
  select json_build_object(
    'enviados_mes', coalesce((select sum(enviados) from public.consultas where quando >= date_trunc('month', now()) and pedido <> 'verde'), 0),
    'recusa', (select max(quando) from public.consultas where http in (401, 403, 429) and quando > now() - interval '24 hours' and pedido <> 'verde'),
    'ha_ms', (select (extract(epoch from now() - max(quando)) * 1000)::bigint from public.consultas where quando > now() - interval '1 minute' and pedido <> 'verde'))
$$;

do $$ declare f text; begin
  foreach f in array array['verde_vez(integer)', 'verde_guardado(text)', 'verde_guarda(text, date, jsonb, integer)', 'verde_situacao()', 'uso_do_verde(bigint, integer)'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f); execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
