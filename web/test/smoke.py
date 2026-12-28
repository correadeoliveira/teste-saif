"""Smoke test the Vite preview and standalone web client with fixture network responses."""

import argparse
import os
import subprocess
import time
from contextlib import contextmanager
from pathlib import Path
from urllib.error import URLError
from urllib.parse import urlsplit
from urllib.request import urlopen

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ARTIFACT = {
    "meta": {"crime_type": "all", "period": "all"},
    "count": 1,
    "points": [[-23.55, -46.63, 0.8]],
}


@contextmanager
def server(command, base):
    with subprocess.Popen(command, cwd=ROOT) as process:
        try:
            for _ in range(70):
                if process.poll() is not None:
                    raise RuntimeError("Web server stopped before startup.")
                try:
                    with urlopen(base, timeout=1) as response:
                        if response.status == 200:
                            break
                except URLError:
                    time.sleep(0.1)
            else:
                raise RuntimeError("Web server did not become ready.")
            yield
        finally:
            process.terminate()
            process.wait(timeout=5)


def route_fixture(route, base, available, pending_summaries):
    url = urlsplit(route.request.url)
    if url.netloc == urlsplit(base).netloc:
        if url.path == "/shared/summary.json":
            # Keep the summary pending while checking that the map shows its source.
            pending_summaries.append(route)
            return
        if "/heatmap_points" in url.path:
            if available and url.path.endswith("/heatmap_points.json"):
                route.fulfill(json=ARTIFACT)
            elif available and url.path.endswith("/heatmap_points__furto__noite.json"):
                route.fulfill(
                    json={
                        **ARTIFACT,
                        "meta": {"crime_type": "furto", "period": "noite"},
                        "points": [[-23.55, -46.63, 0.9]],
                    }
                )
            elif available and url.path.endswith("/heatmap_points__roubo__noite.json"):
                route.fulfill(
                    json={
                        **ARTIFACT,
                        "meta": {"crime_type": "roubo", "period": "noite"},
                    }
                )
            else:
                route.fulfill(status=404)
        else:
            route.continue_()
    elif url.hostname == "unpkg.com" and "/leaflet@1.9.4/dist/" in url.path:
        filename = url.path.rsplit("/", 1)[-1]
        if filename in ("leaflet.js", "leaflet.css"):
            route.fulfill(path=ROOT / "node_modules/leaflet/dist" / filename)
        else:
            route.abort()
    elif url.hostname == "unpkg.com" and url.path.endswith("/leaflet-heat.js"):
        route.fulfill(path=ROOT / "node_modules/leaflet.heat/dist/leaflet-heat.js")
    elif route.request.resource_type == "image":
        route.fulfill(status=204)
    else:
        route.abort()


def smoke(browser, base):
    for available in (True, False):
        page = browser.new_page()
        pending_summaries = []

        def handle_route(route, _request, *, current=available, pending=pending_summaries):
            route_fixture(route, base, current, pending)

        page.route("**/*", handle_route)
        errors = []
        page.on("pageerror", lambda error, errors=errors: errors.append(error.stack or str(error)))
        page.goto(base)
        expected_source = "real" if available else ("mock" if urlsplit(base).path == "/web/" else "unavailable")
        indicator = page.locator(f'[data-heatmap-source="{expected_source}"]')
        expect(indicator).to_be_visible(timeout=15_000)
        for route in pending_summaries:
            route.fulfill(json={"total_incidents": 10})
        if available and urlsplit(base).path == "/web/":
            expect(indicator).to_contain_text("base total:")
            expect(page.locator("#risk-narrative")).to_contain_text(
                "Peso relativo 0,80"
            )
            page.locator("[data-filter=type][value=outros]").evaluate(
                "el => el.click()"
            )
            page.locator("#filter-period").select_option("noite")
            expect(indicator).to_contain_text("furto+roubo · noite")
            expect(page.locator("#risk-narrative")).to_contain_text(
                "Peso relativo 0,90"
            )
            page.locator("#filter-region").select_option("paulista")
            expect(page.locator("#risk-level-badge")).to_have_text("SEM DADOS")
            expect(page.locator("#risk-narrative")).to_contain_text("Sem amostra")
            page.locator("#filter-period").select_option("tarde")
            expect(indicator).to_contain_text("filtro indisponível")
        assert not errors, errors
        page.close()


def smoke_mobile_drawer(browser, base):
    page = browser.new_page(
        viewport={"width": 375, "height": 667}, is_mobile=True, has_touch=True
    )
    summaries = []
    page.route("**/*", lambda route: route_fixture(route, base, True, summaries))
    page.goto(base)
    expect(page.locator('[data-heatmap-source="real"]')).to_be_attached(timeout=15_000)
    for route in summaries:
        route.fulfill(json={"total_incidents": 10})
    drawer = page.locator("#side-panel")
    toggle = page.locator("#mobile-panel-fab")
    toggle.tap()
    expect(drawer).to_have_class("side-panel open-mobile")
    page.wait_for_function("""() =>
        document.querySelector('#side-panel').getBoundingClientRect().bottom <= innerHeight
    """)
    page.locator("#map").tap(position={"x": 180, "y": 120})
    expect(drawer).to_have_class("side-panel collapsed")
    toggle.tap()
    expect(drawer).to_have_class("side-panel open-mobile")
    page.close()


def smoke_recovered_map_controls(browser, base):
    page = browser.new_page(
        viewport={"width": 375, "height": 667}, is_mobile=True, has_touch=True
    )
    page.add_init_script("""
        const start = window.setInterval, stop = window.clearInterval;
        const active = new Set();
        window.contactCount = () => active.size;
        window.setInterval = (fn, ms, ...args) => {
            const id = start(fn, ms, ...args);
            if (ms === 3000) active.add(id);
            return id;
        };
        window.clearInterval = id => { active.delete(id); stop(id); };
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function(type, ...options) {
            return type.includes('webgl') ? null : getContext.call(this, type, ...options);
        };
    """)
    summaries = []
    page.route("**/*", lambda route: route_fixture(route, base, True, summaries))
    errors = []
    page.on("pageerror", lambda error: errors.append(error.stack or str(error)))
    posts = []
    page.on(
        "request",
        lambda request: posts.append(request.url) if request.method == "POST" else None,
    )
    page.goto(base)
    expect(page.locator('[data-heatmap-source="real"]')).to_be_visible(timeout=15_000)

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    expect(page.get_by_text("SAIFEN", exact=True)).to_be_visible()
    expect(button("Mapa")).to_have_attribute("aria-current", "page")
    expect(button("Pular")).to_be_hidden()
    assert page.evaluate("localStorage.getItem('saifen.behavior_profile.v1')") is None
    assert not posts, posts
    expect(page.locator("header time")).to_be_visible()
    expect(page.locator(".district-picker .truncate")).to_have_text("São Paulo")
    heat = button("Risco")
    expect(heat).to_have_attribute("aria-pressed", "true")
    expect(button("Risco · Todos")).to_be_visible()
    layer_box = heat.bounding_box()
    nav_box = page.locator("[data-bottom-nav]").bounding_box()
    map_box = page.locator("#map").bounding_box()
    header_box = page.locator("header").bounding_box()
    assert abs(map_box["y"] - (header_box["y"] + header_box["height"])) <= 1
    panel = page.locator(".map-panel").bounding_box()
    assert panel["y"] < map_box["y"] + map_box["height"] < nav_box["y"]
    assert abs(panel["y"] + panel["height"] - nav_box["y"]) <= 1
    assert layer_box["width"] >= 44 and layer_box["height"] >= 44
    assert layer_box["y"] + layer_box["height"] < nav_box["y"]
    heat.tap()
    expect(heat).to_have_attribute("aria-pressed", "false")
    expect(page.locator("canvas[data-heat='heat']")).to_have_count(0)
    heat.tap()
    expect(heat).to_have_attribute("aria-pressed", "true")
    filters = button("Filtros")
    dialog = page.get_by_role("dialog", name="Filtros do mapa")
    filters.tap()
    expect(dialog).to_be_visible()
    for name in ("Furto", "Outros", "Manhã", "Tarde", "Madrugada"):
        dialog.get_by_role("button", name=name, exact=True, pressed=True).tap()
    for name in ("Roubo", "Noite"):
        expect(dialog.get_by_role("button", name=name, exact=True, pressed=True)).to_be_disabled()
    dialog.get_by_role("button", name="Salvar filtros").tap()
    expect(dialog.get_by_role("status")).to_have_text("Filtros salvos")
    dialog.get_by_role("button", name="Fechar", exact=True).tap()
    expect(dialog).to_be_hidden()

    expect(button("Risco · Roubo · Noite")).to_be_visible()
    canvas = page.locator("canvas.leaflet-heatmap-layer")
    expect(canvas).to_have_count(1)
    page.wait_for_function("""() => {
        const canvas = document.querySelector('canvas.leaflet-heatmap-layer');
        if (!canvas?.width || !canvas.height) return false;
        const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        return pixels.some((value, index) => index % 4 === 3 && value > 0);
    }""")
    page.locator("#map").tap()
    popup = page.locator(".leaflet-popup-content")
    expect(popup).to_contain_text("Fatia SSP-SP · roubo · noite")
    expect(popup).to_contain_text("Peso relativo 0,8")
    page.locator(".leaflet-popup-close-button").tap()

    flow = button("Fluxo de pedestres")
    flow.tap()
    expect(page.locator('[data-info="flow"]')).to_contain_text("OD 2023/24")
    expect(heat).to_have_attribute("aria-pressed", "false")
    heat.tap()
    expect(flow).to_have_attribute("aria-pressed", "false")
    expect(page.locator('[data-info="flow"]')).to_have_count(0)
    button("Traçar rota").tap()
    expect(page.get_by_text("Toque no mapa para marcar", exact=False)).to_be_visible()
    expect(page.locator(".walking-route")).to_have_count(0)
    page.locator("#map").tap()
    expect(page.locator(".walk-point")).to_have_count(1)
    button("Apoio").tap()
    expect(page.locator("#map")).to_be_hidden()
    button("Mapa").tap()
    expect(page.locator(".walk-point")).to_be_visible()
    button("Fechar rota").tap()
    expect(page.locator(".walk-point")).to_have_count(0)
    expect(canvas).to_have_count(1)
    filters.tap()
    dialog.get_by_role("button", name="Furto", exact=True).tap()
    dialog.get_by_role("button", name="Fechar", exact=True).tap()
    legend = button("Risco · Furto + Roubo · Noite")
    expect(legend).to_be_visible()
    legend.tap()
    expect(page.get_by_text("Máximo das fatias por posição")).to_be_visible()
    page.route(
        "**/shared/summary.json",
        lambda route: route.fulfill(
            json={"total_incidents": 1234, "date_range": {"max": "2026-04-30"}}
        ),
    )
    for tab in ("Apoio", "Dados", "Apoio"):
        assert page.evaluate("contactCount()") == 0
        button(tab).tap()
        expect(button(tab)).to_have_attribute("aria-current", "page")
        page.wait_for_function("() => contactCount() === 0")
        if tab == "Dados":
            expect(page.get_by_role("heading", name="Ocorrências em São Paulo")).to_be_visible()
            expect(page.get_by_text("1.234", exact=True)).to_be_visible()
            expect(page.get_by_text("30/04/2026", exact=False)).to_be_visible()
            button("Questionário opcional").tap()
            page.get_by_text("Transporte público", exact=True).first.tap()
            button("Pular").tap()
            button("Sim, pular").tap()
            expect(button("Pular")).to_be_hidden()
            assert page.evaluate("localStorage.getItem('saifen.behavior_profile.v1')") is None
            assert not posts, posts
        button("Mapa").tap()
        expect(page.locator('[data-heatmap-source="real"]')).to_be_visible()
        expect(legend).to_be_visible()
    expect(page.locator(".contact-label")).to_have_count(0)
    page.set_viewport_size({"width": 320, "height": 568})
    button("Apoio").tap()
    expect(page.get_by_role("heading", name="Pontos de apoio")).to_be_visible()
    button("Urgências").tap()
    places = page.get_by_role("list", name="Locais por distância").get_by_role("listitem")
    expect(places.first).to_be_visible()
    expect(places.filter(has_not_text="Urgência")).to_have_count(0)
    first = places.first.get_by_role("heading").inner_text()
    search = page.get_by_label("Buscar por nome ou endereço")
    search.fill("lugar inexistente para teste")
    expect(places).to_have_count(0)
    expect(page.get_by_text("Nenhum local encontrado.")).to_be_visible()
    search.fill(first.lower())
    expect(places.first.get_by_role("heading")).to_have_text(first)
    places.first.get_by_role("button", name="Ocultar no mapa").tap()
    places.first.get_by_role("button", name="Mostrar no mapa").tap()
    expect(places.first.get_by_role("button", name="Ocultar no mapa")).to_be_visible()
    button("Limpar busca").tap()
    button("Todos").tap()
    expect(page.get_by_text("Distâncias do centro de SP")).to_be_visible()
    page.context.grant_permissions(["geolocation"])
    page.context.set_geolocation({"latitude": -23.55, "longitude": -46.63})
    button("Usar localização").tap()
    expect(page.get_by_text("Distâncias da última posição")).to_be_visible()
    button("Mapa").tap()
    button("Centralizar na minha posição").tap()
    expect(page.locator(".saifen-position")).to_be_visible()
    button("Apoio").tap()
    page.get_by_placeholder("Nome", exact=True).fill("Teste <loja>")
    page.get_by_placeholder("Lat", exact=True).first.fill("")
    button("Cadastrar ponto seguro").tap()
    expect(page.get_by_text("Informe nome e coordenadas", exact=False)).to_be_visible()
    page.get_by_placeholder("Lat", exact=True).first.fill("-23,55")
    button("Cadastrar ponto seguro").tap()
    expect(page.get_by_text("Adicionado nesta sessão.")).to_be_visible()
    page.get_by_placeholder("Lng", exact=True).last.fill("181")
    page.get_by_placeholder("Descrição", exact=False).fill("Lugar")
    button("Cadastrar área de risco").tap()
    expect(page.get_by_text("Informe nome e coordenadas", exact=False)).to_be_visible()
    button("Mapa").tap()
    button("Pontos de apoio").tap()
    button("Só meus pontos").tap()
    local = page.locator('.support-pin[data-kind="local"]')
    expect(local).to_have_count(1)
    expect(local).to_have_text("Teste <loja>")
    local.tap()
    details = page.get_by_role("region", name="Detalhes do local")
    expect(details.locator("h3")).to_have_text("Teste <loja>")
    expect(details).to_contain_text("Adicionado por você nesta sessão")
    expect(details).not_to_contain_text("GeoSampa")
    button("Fechar detalhes").tap()
    expect(button("Só meus pontos")).to_have_attribute("aria-pressed", "true")
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    assert not errors, errors
    page.close()


def main(develop=None):
    apps = (
        (["node", "tools/serve-web.mjs", "8031"], "http://127.0.0.1:8031/web/"),
        # Development uses a separate allowlist for the mobility JSON modules.
        (["node", "node_modules/vite/bin/vite.js", "--host", "127.0.0.1",
          "--port", "8033", "--strictPort"], "http://127.0.0.1:8033/"),
        (
            [
                "node",
                "node_modules/vite/bin/vite.js",
                "preview",
                "--host",
                "127.0.0.1",
                "--port",
                "8032",
            ],
            "http://127.0.0.1:8032/",
        ),
    )
    executable_path = os.getenv("SAIFEN_CHROMIUM")
    with sync_playwright() as pw:
        if develop:
            browser = pw.chromium.launch(executable_path=executable_path)
            try:
                smoke(browser, develop)
                smoke_recovered_map_controls(browser, develop)
                print(f"Web smoke OK: {develop}")
            finally:
                browser.close()
            return
        browser = pw.chromium.launch(
            executable_path=executable_path, args=["--enable-unsafe-swiftshader"]
        )
        for command, base in apps:
            with server(command, base):
                smoke(browser, base)
                if urlsplit(base).path == "/web/":
                    smoke_mobile_drawer(browser, base)
                else:
                    smoke_recovered_map_controls(browser, base)
                print(f"Web smoke OK: {base}")
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--develop", choices=["http://127.0.0.1:5174/"])
    main(parser.parse_args().develop)
