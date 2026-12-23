-- Roles usadas pelos GRANT das migrations (existem no Supabase; no PostGIS docker não).
do $$
begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then
        create role anon nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then
        create role authenticated nologin;
    end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then
        create role service_role nologin bypassrls;
    end if;
end
$$;
-- Aproxima os grants automáticos do Supabase para testar as revogações.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
