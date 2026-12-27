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
