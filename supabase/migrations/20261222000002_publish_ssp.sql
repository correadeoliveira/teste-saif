-- Lotes privados. A troca da base e da grade ocorre em uma única transação.
create schema if not exists ssp_private;
revoke all on schema ssp_private from public, anon, authenticated, service_role;

create table ssp_private.publications (
    id uuid primary key default gen_random_uuid(),
    generation bigint generated always as identity unique,
    run_id text not null check (length(btrim(run_id)) between 1 and 128),
    crime_count integer check (crime_count > 0),
    cell_count integer check (cell_count > 0),
    created_at timestamptz not null default clock_timestamp(),
    published_at timestamptz,
    check (crime_count is not null or cell_count is not null)
);

create table ssp_private.batches (
    publication_id uuid references ssp_private.publications on delete cascade,
    kind text check (kind in ('crimes', 'grid')),
    start_index integer check (start_index >= 0),
    records jsonb not null check (jsonb_array_length(records) between 1 and 1000),
    primary key (publication_id, kind, start_index)
);

revoke all on all tables in schema ssp_private from public, anon, authenticated, service_role;

create function public.begin_ssp_publication(
    p_run_id text, p_crime_count integer, p_cell_count integer
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
    publication_id uuid;
begin
    -- Um envio abandonado nunca deve alterar a última versão publicada.
    delete from ssp_private.publications
    where published_at is null and created_at < now() - interval '1 day';
    insert into ssp_private.publications (run_id, crime_count, cell_count)
    values (p_run_id, p_crime_count, p_cell_count)
    returning id into publication_id;
    return publication_id;
end
$$;

create function public.stage_ssp_batch(
    p_publication_id uuid, p_kind text, p_offset integer, p_rows jsonb
) returns void
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
    expected integer;
    previous jsonb;
    next_offset integer;
begin
    select case p_kind when 'crimes' then crime_count when 'grid' then cell_count end
    into expected from ssp_private.publications
    where id = p_publication_id and published_at is null for update;
    if expected is null or jsonb_typeof(p_rows) is distinct from 'array'
       or p_offset is null or p_offset < 0 then
        raise exception 'Lote SSP inválido ou publicação encerrada';
    end if;
    select records into previous from ssp_private.batches
    where publication_id = p_publication_id and kind = p_kind and start_index = p_offset;
    if found then
        if previous = p_rows then return; end if;
        raise exception 'Reenvio divergente do lote SSP';
    end if;
    select coalesce(max(start_index + jsonb_array_length(records)), 0)
    into next_offset from ssp_private.batches
    where publication_id = p_publication_id and kind = p_kind;
    if next_offset <> p_offset or p_offset + jsonb_array_length(p_rows) > expected then
        raise exception 'Lote SSP fora da sequência';
    end if;
    insert into ssp_private.batches values (p_publication_id, p_kind, p_offset, p_rows);
end
$$;

create function public.publish_ssp(p_publication_id uuid)
returns jsonb
language plpgsql security definer
set search_path = pg_catalog, pg_temp
as $$
declare
    job ssp_private.publications%rowtype;
    crimes_loaded integer;
    cells_loaded integer;
    result jsonb;
begin
    perform pg_advisory_xact_lock(20261222, 2);
    select * into strict job from ssp_private.publications
    where id = p_publication_id for update;
    result := jsonb_build_object('run_id', job.run_id, 'crimes', job.crime_count, 'cells', job.cell_count);
    if job.published_at is not null then return result; end if;
    if exists (
        select from ssp_private.publications p
        where p.published_at is not null and p.generation > job.generation
          and ((job.crime_count is not null and p.crime_count is not null)
            or (job.cell_count is not null and p.cell_count is not null))
    ) then
        raise exception 'Envio SSP superado por publicação mais recente';
    end if;
    select sum(jsonb_array_length(records)) filter (where kind = 'crimes'),
           sum(jsonb_array_length(records)) filter (where kind = 'grid')
    into crimes_loaded, cells_loaded
    from ssp_private.batches where publication_id = job.id;
    if crimes_loaded is distinct from job.crime_count or cells_loaded is distinct from job.cell_count then
        raise exception 'Publicação SSP incompleta';
    end if;

    if job.crime_count is not null then
        delete from public.crimes where reported_by_device is null
          and source_file ~ '^(CelularesSubtraidos|SPDadosCriminais)_[0-9]{4}[.]xlsx$';
        -- O índice único por BO rejeita duplicatas entre quaisquer lotes.
        insert into public.crimes (
            bo_number, lat, lng, crime_type, period, occurred_at, neighborhood,
            city, street, police_unit, phone_brand, source_file
        )
        select nullif(btrim(c.bo_number), ''), c.lat, c.lng, c.crime_type, c.period, c.occurred_at,
               c.neighborhood, c.city, c.street, c.police_unit, c.phone_brand, c.source_file
        from ssp_private.batches b
        cross join lateral jsonb_to_recordset(b.records) as c(
            bo_number text, lat double precision, lng double precision, crime_type text,
            period text, occurred_at timestamptz, neighborhood text, city text,
            street text, police_unit text, phone_brand text, source_file text
        )
        where b.publication_id = job.id and b.kind = 'crimes'
          and c.source_file ~ '^(CelularesSubtraidos|SPDadosCriminais)_[0-9]{4}[.]xlsx$'
          and c.lat between -90 and 90 and c.lng between -180 and 180
          and c.lat <> 0 and c.lng <> 0;
        get diagnostics crimes_loaded = row_count;
        if crimes_loaded <> job.crime_count then raise exception 'Ocorrência SSP inválida'; end if;
    end if;
    if job.cell_count is not null then
        delete from public.heatmap_grid where crime_type = 'all';
        insert into public.heatmap_grid (density, cell)
        select g.density, g.cell::geography
        from ssp_private.batches b
        cross join lateral jsonb_to_recordset(b.records) as g(density real, cell geometry)
        where b.publication_id = job.id and b.kind = 'grid'
          and st_srid(g.cell) = 4326 and st_geometrytype(g.cell) = 'ST_Polygon'
          and not st_isempty(g.cell) and st_isvalid(g.cell)
          and st_xmin(g.cell) >= -180 and st_xmax(g.cell) <= 180
          and st_ymin(g.cell) >= -90 and st_ymax(g.cell) <= 90;
        get diagnostics cells_loaded = row_count;
        if cells_loaded <> job.cell_count or exists (
            select from public.heatmap_grid where crime_type = 'all'
            group by st_asbinary(st_normalize(cell::geometry)) having count(*) > 1
        ) then raise exception 'Grade SSP inválida ou duplicada'; end if;
    end if;
    update ssp_private.publications set published_at = clock_timestamp() where id = job.id;
    delete from ssp_private.batches where publication_id = job.id;
    return result;
end
$$;

-- Em Supabase o PostGIS costuma estar em extensions. O PostGIS local usa public.
do $$
declare
    extension_schema name;
begin
    select n.nspname into strict extension_schema
    from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace
    where e.extname = 'postgis';
    execute format(
        'alter function public.publish_ssp(uuid) set search_path = pg_catalog, %I, pg_temp',
        extension_schema
    );
end
$$;

revoke execute on function public.begin_ssp_publication(text, integer, integer),
    public.stage_ssp_batch(uuid, text, integer, jsonb), public.publish_ssp(uuid)
    from public, anon, authenticated;
grant execute on function public.begin_ssp_publication(text, integer, integer),
    public.stage_ssp_batch(uuid, text, integer, jsonb), public.publish_ssp(uuid)
    to service_role;
