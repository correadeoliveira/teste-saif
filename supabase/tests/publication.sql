-- PostgreSQL + PostGIS, depois das migrations. Todos os dados são revertidos.
begin;
do $$
declare
    principal text;
    signature text;
begin
    foreach principal in array array['anon', 'authenticated'] loop
        foreach signature in array array[
            'public.begin_ssp_publication(text,integer,integer)',
            'public.stage_ssp_batch(uuid,text,integer,jsonb)',
            'public.publish_ssp(uuid)'
        ] loop
            if has_function_privilege(principal, signature, 'execute') then
                raise exception 'Acesso indevido de % a %', principal, signature;
            end if;
        end loop;
        if has_schema_privilege(principal, 'ssp_private', 'usage') then
            raise exception 'Staging visível para %', principal;
        end if;
    end loop;
end
$$;

insert into public.crimes (bo_number, lat, lng, crime_type, source_file, reported_by_device)
values ('PUB-PANIC', -23.55, -46.63, 'furto', 'mobile-panic', gen_random_uuid()),
       ('PUB-OLD', -23.54, -46.63, 'furto', 'CelularesSubtraidos_2026.xlsx', null);

set local role service_role;
do $$
declare
    batch jsonb := '[{"bo_number":"PUB-NEW","crime_type":"furto","lat":-23.55,"lng":-46.63,
                     "source_file":"CelularesSubtraidos_2026.xlsx"}]';
    grid jsonb := '[{"density":0.7,"cell":"SRID=4326;POLYGON((-46.65 -23.56,-46.62 -23.56,-46.62 -23.54,-46.65 -23.54,-46.65 -23.56))"}]';
    job uuid;
    stale uuid;
    result jsonb;
begin
    stale := public.begin_ssp_publication('stale', 1, null);
    perform public.stage_ssp_batch(stale, 'crimes', 0, batch);
    job := public.begin_ssp_publication('good', 1, 1);
    perform public.stage_ssp_batch(job, 'crimes', 0, batch);
    perform public.stage_ssp_batch(job, 'crimes', 0, batch);
    begin
        perform public.publish_ssp(job);
        raise exception 'Aceitou publicação incompleta';
    exception when raise_exception then
        if sqlerrm <> 'Publicação SSP incompleta' then raise; end if;
    end;
    perform public.stage_ssp_batch(job, 'grid', 0, grid);
    result := public.publish_ssp(job);
    if result is distinct from '{"run_id":"good","crimes":1,"cells":1}'::jsonb
       or result is distinct from public.publish_ssp(job) then
        raise exception 'Repetição não idempotente';
    end if;
    begin
        perform public.publish_ssp(stale);
        raise exception 'Aceitou envio obsoleto';
    exception when raise_exception then
        if sqlerrm <> 'Envio SSP superado por publicação mais recente' then raise; end if;
    end;

    job := public.begin_ssp_publication('duplicate', 2, null);
    perform public.stage_ssp_batch(job, 'crimes', 0, batch);
    perform public.stage_ssp_batch(job, 'crimes', 1, batch);
    begin
        perform public.publish_ssp(job);
        raise exception 'Aceitou BO duplicado';
    exception when unique_violation then null;
    end;

    job := public.begin_ssp_publication('bad-grid', 1, 1);
    perform public.stage_ssp_batch(job, 'crimes', 0, jsonb_set(batch, '{0,bo_number}', '"PUB-BAD"'));
    perform public.stage_ssp_batch(job, 'grid', 0, jsonb_set(grid, '{0,density}', '2'));
    begin
        perform public.publish_ssp(job);
        raise exception 'Aceitou densidade inválida';
    exception when check_violation then null;
    end;
end
$$;
reset role;
do $$
begin
    if (select count(*) from public.crimes where bo_number in ('PUB-NEW', 'PUB-PANIC')) <> 2
       or exists (select from public.crimes where bo_number in ('PUB-BAD', 'PUB-OLD'))
       or (select count(*) from public.heatmap_grid where crime_type = 'all') <> 1
       or not exists (select from public.heatmap_grid where crime_type = 'all' and density = 0.7::real)
       or exists (select from ssp_private.batches b join ssp_private.publications p
                  on p.id = b.publication_id where p.published_at is not null) then
        raise exception 'Troca incompleta, perda de alerta ou publicação parcial';
    end if;
end
$$;
rollback;
