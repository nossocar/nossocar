-- Quantas visitas e consultas por hora. São só somas: nenhuma linha fala de uma pessoa, e não há endereço de internet nem imóvel.
create table if not exists public.visitas (
  dia date not null, hora smallint not null, pagina text not null, origem text not null, pais text not null, aparelho text not null,
  vezes integer not null default 0, novos integer not null default 0,
  primary key (dia, hora, pagina, origem, pais, aparelho));
alter table public.visitas enable row level security;
revoke all on public.visitas from anon, authenticated;

-- Soma uma visita na hora de Brasília. Passou de 5 mil em uma hora, para de contar: assim ninguém enche o banco.
create or replace function public.visita_conta(pagina_ text, origem_ text, pais_ text, aparelho_ text, novo_ boolean) returns void language plpgsql security definer set search_path = '' as $$
declare a timestamp := now() at time zone 'America/Sao_Paulo';
begin
  if coalesce((select sum(vezes) from public.visitas where dia = a::date and hora = extract(hour from a)), 0) >= 5000 then return; end if;
  delete from public.visitas where dia < a::date - 400;
  insert into public.visitas as v (dia, hora, pagina, origem, pais, aparelho, vezes, novos)
  values (a::date, extract(hour from a), left(pagina_, 20), left(origem_, 12), left(pais_, 2), left(aparelho_, 12), 1, novo_::int)
  on conflict (dia, hora, pagina, origem, pais, aparelho) do update set vezes = v.vezes + 1, novos = v.novos + excluded.novos;
end $$;
revoke execute on function public.visita_conta(text, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.visita_conta(text, text, text, text, boolean) to service_role;
