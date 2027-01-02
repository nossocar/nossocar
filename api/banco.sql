-- Quanto a API entregou, por dia. São só somas: nenhuma linha fala de quem pediu.
create table if not exists public.uso_api (dia date primary key, pedidos bigint not null default 0, bytes bigint not null default 0);
alter table public.uso_api enable row level security;
revoke all on public.uso_api from anon, authenticated;

-- Soma um pedido (ou só pergunta, com zero) e devolve quanto já foi entregue no mês e hoje, no dia de Brasília.
create or replace function public.uso_da_api_v2(bytes_ bigint, pedidos_ integer) returns json language plpgsql security definer set search_path = '' as $$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if pedidos_ > 0 then
    insert into public.uso_api as u (dia, pedidos, bytes) values (hoje, pedidos_, bytes_)
    on conflict (dia) do update set pedidos = u.pedidos + excluded.pedidos, bytes = u.bytes + excluded.bytes;
  end if;
  return json_build_object('mes', coalesce((select sum(bytes) from public.uso_api where dia >= date_trunc('month', hoje)::date), 0),
                           'dia', coalesce((select bytes from public.uso_api where dia = hoje), 0));
end $$;
revoke execute on function public.uso_da_api_v2(bigint, integer) from public, anon, authenticated;
grant execute on function public.uso_da_api_v2(bigint, integer) to service_role;

-- A chave da marca de origem (ver web/formatos.js). Nasce aqui dentro e não está escrita em lugar nenhum. Não abre nada: só diz em que ponto cada contorno começa.
create table if not exists public.marca (unica boolean primary key default true check (unica), chave text not null check (length(chave) >= 32));
alter table public.marca enable row level security;
revoke all on public.marca from public, anon, authenticated, service_role;
insert into public.marca (chave) values (replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict do nothing;

create or replace function public.chave_da_marca() returns text language sql stable security definer set search_path = '' as $$ select chave from public.marca $$;
revoke execute on function public.chave_da_marca() from public, anon, authenticated;
grant execute on function public.chave_da_marca() to service_role;

-- Confere um arquivo sem mostrar a chave. Recebe [[código, número do contorno, pontos, posição], ...], como sai de "python -m nossocar origem ARQUIVO --medidas".
create or replace function public.confere_marca(contornos jsonb) returns json language sql stable security definer set search_path = '' as $$
  with c as (select (e->>0) as cod, (e->>1)::int as k, (e->>2)::int as n, (e->>3)::int as pos from jsonb_array_elements(contornos) e where (e->>2)::int >= 4)
  select json_build_object('contornos', count(*),
    'na_marca', count(*) filter (where pos = ('x' || left(encode(sha256(convert_to(m.chave || '|' || cod || '|' || k, 'UTF8')), 'hex'), 8))::bit(32)::bigint % n),
    'ao_acaso', round(coalesce(sum(1.0 / n), 0), 1)) from c, public.marca m
$$;
revoke execute on function public.confere_marca(jsonb) from public, anon, authenticated;
grant execute on function public.confere_marca(jsonb) to service_role;
