-- As credenciais do aplicativo permitem apenas consultar agregados e relatar eventos.
-- Preservamos a tabela de perfis legada sem acesso pelos clientes do app stateless.
drop policy if exists crimes_read_public on public.crimes;
drop policy if exists behavior_profiles_read_anon on public.behavior_profiles;
drop policy if exists behavior_profiles_insert_anon on public.behavior_profiles;
drop policy if exists behavior_profiles_update_anon on public.behavior_profiles;
revoke all on public.crimes, public.behavior_profiles, public.pipeline_runs
    from public, anon, authenticated;
revoke all on public.heatmap_grid from public, anon, authenticated;
grant select on public.heatmap_grid to anon, authenticated, service_role;
grant select on public.crimes to service_role;
revoke execute on function public.nearby_crimes(double precision, double precision, integer)
    from public, anon, authenticated;
grant execute on function public.nearby_crimes(double precision, double precision, integer)
    to service_role;
alter table public.crimes replica identity default;

-- O UUID do aparelho serve apenas ao limite de frequência e à deduplicação.
alter table public.crimes add column report_event_id uuid;
create unique index crimes_mobile_event_idx
    on public.crimes (reported_by_device, report_event_id)
    where source_file = 'mobile-panic' and report_event_id is not null;

-- Substituir a assinatura evita ambiguidade no PostgREST. Clientes de quatro argumentos continuam válidos.
drop function public.report_crime(double precision, double precision, text, uuid);
create function public.report_crime(
    p_lat double precision,
    p_lng double precision,
    p_crime_type text default 'outros',
    p_device_id uuid default null,
    p_event_id uuid default null,
    p_occurred_at timestamptz default null
)
returns json
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
    v_type   text;
    v_hour   integer;
    v_period text;
    v_bo     text;
    v_id     bigint;
    v_wait   integer;
    v_now    timestamptz;
    v_at     timestamptz;
    v_prior  record;
begin
    -- SECURITY DEFINER ignora RLS. GRANT anon é MVP sem login.
    if p_device_id is null then
        return json_build_object('ok', false, 'error', 'device_required');
    end if;

    if p_lat is null or p_lng is null
       or p_lat < -90 or p_lat > 90
       or p_lng < -180 or p_lng > 180 then
        return json_build_object('ok', false, 'error', 'invalid_coords');
    end if;

    v_type := lower(coalesce(p_crime_type, 'outros'));
    if v_type not in ('furto', 'roubo', 'outros') then
        v_type := 'outros';
    end if;

    -- Keep the rate-limit check and insert in the same per-device critical section.
    perform pg_advisory_xact_lock(hashtextextended(p_device_id::text, 20260621));
    v_now := clock_timestamp();
    -- A confirmação pode ter se perdido mesmo depois de um COMMIT bem-sucedido.
    if p_event_id is not null then
        select id, bo_number, crime_type, period into v_prior
        from public.crimes
        where source_file = 'mobile-panic' and reported_by_device = p_device_id
          and report_event_id = p_event_id;
        if found then
            return json_build_object(
                'ok', true, 'duplicate', true, 'id', v_prior.id,
                'bo_number', v_prior.bo_number, 'crime_type', v_prior.crime_type,
                'period', v_prior.period
            );
        end if;
    end if;

    if not isfinite(p_occurred_at) then
        return json_build_object('ok', false, 'error', 'invalid_occurred_at');
    end if;
    v_at := least(coalesce(p_occurred_at, v_now), v_now);

    select greatest(
        0,
        120 - floor(extract(epoch from (v_now - max(ingested_at))))::int
    )
    into v_wait
    from public.crimes
    where reported_by_device = p_device_id
      and source_file = 'mobile-panic'
      and ingested_at > v_now - interval '2 minutes';

    if coalesce(v_wait, 0) > 0 then
        return json_build_object(
            'ok', false,
            'error', 'rate_limited',
            'retry_after_sec', v_wait
        );
    end if;

    v_hour := extract(hour from timezone('America/Sao_Paulo', v_at))::int;
    v_period := case
        when v_hour between 6 and 11 then 'manha'
        when v_hour between 12 and 17 then 'tarde'
        when v_hour between 18 and 23 then 'noite'
        else 'madrugada'
    end;

    v_bo := 'PANIC-' || gen_random_uuid()::text;

    insert into public.crimes (
        bo_number, lat, lng, crime_type, period, occurred_at,
        source_file, reported_by_device, ingested_at, report_event_id
    ) values (
        v_bo, p_lat, p_lng, v_type, v_period, v_at,
        'mobile-panic', p_device_id, v_now, p_event_id
    )
    returning id into v_id;

    return json_build_object(
        'ok', true,
        'id', v_id,
        'bo_number', v_bo,
        'crime_type', v_type,
        'period', v_period
    );
end;
$$;

-- Os relatos privados nunca entram nas contagens ou no intervalo público da SSP.
create or replace function public.get_summary()
returns json
language sql stable security definer
set search_path = pg_catalog, pg_temp
as $$
    with incidents as (
        select crime_type, period, occurred_at from public.crimes
        where reported_by_device is null and source_file is distinct from 'mobile-panic'
    )
    select json_build_object(
        'total_incidents', count(*),
        'by_crime_type', (select json_object_agg(crime_type, n)
            from (select crime_type, count(*) n from incidents group by 1) types),
        'by_period', (select json_object_agg(coalesce(period, 'null'), n)
            from (select period, count(*) n from incidents group by 1) periods),
        'date_range', json_build_object('min', min(occurred_at), 'max', max(occurred_at))
    )
    from incidents;
$$;

create or replace function public.zone_risk(
    p_lat double precision,
    p_lng double precision,
    p_radius_meters integer default 250
)
returns json
language sql
stable security definer
set search_path = pg_catalog, extensions, public, pg_temp
as $$
    with params as (
        select least(greatest(coalesce(p_radius_meters, 250), 50), 2000) as radius
    ),
    pt as (
        select case when p_lat between -90 and 90 and p_lng between -180 and 180
            then st_setsrid(st_makepoint(p_lng, p_lat), 4326)::geography end as g
    ),
    nearby as (
        select count(*)::int as n
        from public.crimes c, pt, params
        where c.reported_by_device is null and c.source_file is distinct from 'mobile-panic'
          and st_dwithin(c.geom, pt.g, params.radius)
    ),
    dens as (
        select max(h.density) as d
        from public.heatmap_grid h, pt
        where h.crime_type = 'all'
          and st_dwithin(h.cell, pt.g, 80)
    )
    select json_build_object(
        'nearby_count', nearby.n,
        'max_density', coalesce(dens.d, 0),
        'radius_meters', params.radius,
        'level', case
            when dens.d is null and nearby.n = 0 then 'unknown'
            when dens.d >= 0.75 or nearby.n >= 20 then 'critical'
            when dens.d >= 0.40 or nearby.n >= 8 then 'high'
            when dens.d >= 0.20 or nearby.n >= 3 then 'medium'
            else 'low'
        end
    )
    from nearby, dens, params;
$$;

-- PostGIS pode estar em public (PostgreSQL local) ou extensions (Supabase).
-- Limita o caminho do definer ao schema da extensão instalada.
do $$
declare
    postgis_schema regnamespace;
begin
    select extnamespace into strict postgis_schema from pg_extension where extname = 'postgis';
    execute format(
        'alter function public.zone_risk(double precision, double precision, integer)
         set search_path = pg_catalog, %s, pg_temp', postgis_schema
    );
end
$$;

revoke execute on function
    public.report_crime(double precision, double precision, text, uuid, uuid, timestamptz),
    public.zone_risk(double precision, double precision, integer),
    public.get_heatmap_grid(text), public.get_summary() from public;
grant execute on function
    public.report_crime(double precision, double precision, text, uuid, uuid, timestamptz),
    public.zone_risk(double precision, double precision, integer),
    public.get_heatmap_grid(text), public.get_summary() to anon, authenticated, service_role;
comment on function public.zone_risk(double precision, double precision, integer) is
    'Histórico sem relatos privados. Sem cobertura, retorna unknown.';
