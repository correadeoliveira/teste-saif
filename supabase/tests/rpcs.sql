-- Exercita as RPCs em Postgres com PostGIS, usando dados de fixture.
begin;

create or replace function tests_fail(msg text, got json default null)
returns void
language plpgsql
as $$
begin
    raise exception '% (got %)', msg, coalesce(got::text, 'null');
end;
$$;

-- ─── report_crime ──────────────────────────────────────────────────

do $$
declare
    r json;
    device uuid := '11111111-1111-4111-8111-111111111111';
begin
    r := public.report_crime(-23.55, -46.63, 'furto', null);
    if r->>'ok' is distinct from 'false' or r->>'error' is distinct from 'device_required' then
        perform tests_fail('report_crime sem device deve falhar', r);
    end if;

    r := public.report_crime(200, -46.63, 'furto', device);
    if r->>'error' is distinct from 'invalid_coords' then
        perform tests_fail('lat inválida', r);
    end if;

    r := public.report_crime(-23.55, -46.63, 'furto', device);
    if r->>'ok' is distinct from 'true' or r->>'crime_type' is distinct from 'furto' then
        perform tests_fail('primeiro relato deve passar', r);
    end if;

    r := public.report_crime(-23.55, -46.63, 'roubo', device);
    if r->>'error' is distinct from 'rate_limited' then
        perform tests_fail('segundo relato em 2 min deve ser rate_limited', r);
    end if;
end
$$;

-- ─── zone_risk: clamp de raio ──────────────────────────────────────

do $$
declare
    r json;
begin
    r := public.zone_risk(-24.5, -47.5, 99999);
    if (r->>'radius_meters')::int is distinct from 2000 then
        perform tests_fail('raio 99999 deve clampar em 2000', r);
    end if;

    r := public.zone_risk(-24.5, -47.5, 10);
    if (r->>'radius_meters')::int is distinct from 50 then
        perform tests_fail('raio 10 deve clampar em 50', r);
    end if;

    r := public.zone_risk(-24.5, -47.5, 250);
    if r->>'level' is distinct from 'unknown' then
        perform tests_fail('área sem cobertura deve ser unknown', r);
    end if;
end
$$;

-- ─── zone_risk: níveis por contagem (espelha zone.ts) ───────────────

do $$
declare
    r json;
    i int;
    lat float := -23.10;
    lng float := -46.10;
begin
    for i in 1..3 loop
        insert into public.crimes (bo_number, lat, lng, crime_type, period, city, source_file)
        values ('ZONE-M-' || i, lat, lng, 'furto', 'tarde', 'S.PAULO', 'test');
    end loop;
    r := public.zone_risk(lat, lng, 250);
    if r->>'level' is distinct from 'medium' or coalesce((r->>'nearby_count')::int, 0) < 3 then
        perform tests_fail('3 BOs → medium', r);
    end if;

    for i in 4..8 loop
        insert into public.crimes (bo_number, lat, lng, crime_type, period, city, source_file)
        values ('ZONE-H-' || i, lat, lng, 'furto', 'tarde', 'S.PAULO', 'test');
    end loop;
    r := public.zone_risk(lat, lng, 250);
    if r->>'level' is distinct from 'high' then
        perform tests_fail('8 BOs → high', r);
    end if;

    for i in 9..20 loop
        insert into public.crimes (bo_number, lat, lng, crime_type, period, city, source_file)
        values ('ZONE-C-' || i, lat, lng, 'furto', 'tarde', 'S.PAULO', 'test');
    end loop;
    r := public.zone_risk(lat, lng, 250);
    if r->>'level' is distinct from 'critical' then
        perform tests_fail('20 BOs → critical', r);
    end if;
end
$$;

-- ─── zone_risk: nível por densidade da grade ───────────────────────

do $$
declare
    r json;
    lat float := -23.20;
    lng float := -46.20;
begin
    insert into public.heatmap_grid (crime_type, density, cell) values (
        'all',
        0.75,
        st_geogfromtext(
            'POLYGON((-46.201 -23.201, -46.199 -23.201, -46.199 -23.199, -46.201 -23.199, -46.201 -23.201))'
        )
    );
    r := public.zone_risk(lat, lng, 250);
    if r->>'level' is distinct from 'critical' then
        perform tests_fail('density 0.75 → critical', r);
    end if;
end
$$;

-- As mesmas chamadas devem funcionar com as credenciais públicas, sem leitura de linhas.
do $$
declare
    principal text;
begin
    foreach principal in array array['anon', 'authenticated'] loop
        if has_table_privilege(principal, 'public.crimes', 'select,insert,update,delete,truncate')
            or has_table_privilege(principal, 'public.behavior_profiles', 'select,insert,update,delete,truncate')
            or has_table_privilege(principal, 'public.heatmap_grid', 'insert,update,delete,truncate')
            or has_function_privilege(principal, 'public.nearby_crimes(float8,float8,integer)', 'execute') then
            raise exception 'Permissões excessivas para %', principal;
        end if;
    end loop;
end
$$;

set local role anon;
do $$
declare
    d uuid := gen_random_uuid();
    e uuid := gen_random_uuid();
    r json;
    duplicate json;
    snapshot jsonb := public.get_summary()::jsonb;
begin
    perform public.get_heatmap_grid();
    r := public.report_crime(-23.55, -46.63, 'roubo', d, e, 'infinity');
    if r->>'error' is distinct from 'invalid_occurred_at' then
        perform tests_fail('Data não finita', r);
    end if;
    r := public.report_crime(-23.55, -46.63, 'roubo', d, e, '2026-01-05T01:45:00Z');
    if r->>'ok' is distinct from 'true' or r->>'period' is distinct from 'noite' then
        perform tests_fail('Respeitar a hora local original', r);
    end if;
    duplicate := public.report_crime(-23.55, -46.63, 'furto', d, e);
    if duplicate->>'duplicate' is distinct from 'true' or r->>'id' is distinct from duplicate->>'id'
        or duplicate->>'crime_type' is distinct from 'roubo' then
        perform tests_fail('Reenvio deve retornar o mesmo recibo', duplicate);
    end if;
    if public.report_crime(-23.55, -46.63, 'roubo', d, gen_random_uuid())->>'error'
        is distinct from 'rate_limited' then
        perform tests_fail('O limite conta o tempo da ingestão');
    end if;
    if snapshot is distinct from public.get_summary()::jsonb
        or public.zone_risk(-23.55, -46.63)->>'level' is distinct from 'unknown' then
        perform tests_fail('Relato privado apareceu nas estatísticas');
    end if;
end
$$;
reset role;

do $$
begin
    if (select count(*) from public.crimes where report_event_id is not null
        and occurred_at = '2026-01-05T01:45:00Z' and source_file = 'mobile-panic') <> 1 then
        perform tests_fail('Perdeu ou duplicou o evento offline');
    end if;
end
$$;
-- Uma confirmação perdida também deve ser deduplicada fora da janela de dois minutos.
do $$
declare
    d uuid := gen_random_uuid();
    e uuid := gen_random_uuid();
    r json;
    original json;
begin
    original := public.report_crime(-23.55, -46.63, 'furto', d, e, now() + interval '1 day');
    if not exists (select from public.crimes where report_event_id = e and occurred_at = ingested_at) then
        perform tests_fail('Relógio adiantado deve usar o instante da ingestão', original);
    end if;
    update public.crimes set ingested_at = clock_timestamp() - interval '3 minutes'
    where report_event_id = e;
    r := public.report_crime(-23.55, -46.63, 'furto', d, e);
    if r->>'id' is distinct from original->>'id' or r->>'duplicate' is distinct from 'true' then
        perform tests_fail('Reenvio tardio perdeu a idempotência', r);
    end if;
    r := public.report_crime(-23.55, -46.63, 'furto', d, gen_random_uuid());
    if r->>'ok' is distinct from 'true' then
        perform tests_fail('Um evento novo deveria ser aceito após dois minutos', r);
    end if;
end
$$;

set local role authenticated;
do $$
begin
    perform public.get_heatmap_grid();
    perform public.get_summary();
    if public.zone_risk(-23.10, -46.10)->>'level' is distinct from 'critical' then
        perform tests_fail('A função autenticada perdeu acesso ao agregado');
    end if;
end
$$;
reset role;

rollback;
