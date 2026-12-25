"""Exercise the actual offline Expo document with a fake native host and no network."""

import json
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]


def move_map(page, action):
    page.evaluate("""() => {
        window.zoomFinished = new Promise(resolve => {
            const timer = setTimeout(() => resolve(false), 5000);
            document.addEventListener("map:moved", () => {
                clearTimeout(timer);
                resolve(true);
            }, {once: true});
        });
    }""")
    action()
    assert page.evaluate("window.zoomFinished")


def exercise_heat_zoom(page):
    # A tela de 390 pt abre no zoom 11. Mantenha a câmera na mesma região
    # central e confira os pixels do mapa embarcado a cada aproximação.
    area = page.locator("#map")
    canvas = area.locator('canvas[data-heat="heat"]')
    coverage = {}
    opacity = {}
    for zoom in range(12, 17):
        move_map(page, lambda: area.press("NumpadAdd"))
        coverage[zoom], opacity[zoom] = canvas.evaluate("""canvas => {
            const {width, height} = canvas;
            const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
            let covered = 0, alpha = 0;
            for (let i = 3; i < pixels.length; i += 4) {
                if (pixels[i] > 50) covered++;
                alpha += pixels[i];
            }
            return [covered / (width * height), alpha / (width * height)];
        }""")
    assert min(coverage[z] for z in (12, 13, 14, 15)) > 0.75, coverage
    assert 0 < coverage[16] < 0.75, coverage
    assert opacity[16] < opacity[15] < opacity[14], opacity


def exercise(browser):
    page = browser.new_page(viewport={"width": 390, "height": 650}, has_touch=True, is_mobile=True)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    html = json.loads((ROOT / "mobile/.generated/map.json").read_text())["html"]
    summary = json.loads((ROOT / "shared/summary.json").read_text())
    page.route("**/*", lambda route: route.fulfill(content_type="text/html", body=html)
               if route.request.is_navigation_request() else route.abort())
    requests = []

    def replay(route):
        requests.append(route.request.url)
        if len(requests) <= 2:
            name = 'se-republica.json' if len(requests) == 1 else 'se-republica-via.json'
            route.fulfill(path=ROOT / "web/test/fixtures" / name,
                          headers={"Access-Control-Allow-Origin": "*"}, content_type="application/json")
        else:
            route.abort()

    page.route("https://routing.openstreetmap.de/**", replay)
    page.add_init_script("""
        window.nativeMessages = [];
        window.ReactNativeWebView = { postMessage(data) {
            const {type} = JSON.parse(data);
            nativeMessages.push(type);
            if (type === 'mapPosition') {
                setTimeout(() => window.dispatchEvent(new CustomEvent('saifen:fix', {
                    detail: {lat: -23.552, lng: -46.638, at: Date.now(), accuracy: 20, center: true}
                })), 20);
            }
            if (type === 'locate') {
                setTimeout(() => window.dispatchEvent(new CustomEvent('saifen:position',
                    {detail: [-23.55, -46.63]})), 20);
            }
        }};
    """)
    page.goto("https://saifen.invalid/")
    page.set_default_timeout(5000)

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    expect(page.locator('[data-heatmap-source="real"]')).to_be_visible()
    assert page.evaluate("nativeMessages") == ["ready"]
    def section(name):
        page.evaluate("(name) => window.dispatchEvent(new CustomEvent('saifen:tab', {detail:name}))", name)

    expect(page.locator("[data-bottom-nav]")).to_have_count(0)
    expect(page.locator(".contact-label")).to_have_count(0)
    expect(button("Pular")).to_be_hidden()
    expect(button("Risco · Todos")).to_be_visible()
    area = page.locator("#map")
    box = area.bounding_box()
    sheet = page.locator(".map-panel").bounding_box()
    assert (box["x"], box["y"], box["width"]) == (0, 0, 390)
    assert 390 < sheet["y"] < box["height"] <= 650
    assert sheet["y"] + sheet["height"] == 650
    exercise_heat_zoom(page)
    district = page.get_by_label("Ir para distrito", exact=True)
    expect(district.locator("option")).to_have_count(98)
    for name in ("PIRITUBA", "ITAQUERA", "PARELHEIROS"):
        district.select_option(name)
        expect(page.locator(".district-picker .truncate")).to_have_text(name)
        assert page.evaluate("""() => {
            const canvas = document.querySelector('.leaflet-heatmap-layer');
            const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
            return pixels.some((v,i) => i % 4 === 3 && v > 50);
        }"""), name
    button("Centralizar na minha posição").tap()
    expect(page.locator(".saifen-position")).to_be_visible()
    page.evaluate("window.dispatchEvent(new CustomEvent('saifen:zone',{detail:{level:'medium',mode:'foreground'}}))")
    expect(page.get_by_text("Zona · Média")).to_be_visible()
    page.evaluate("window.dispatchEvent(new CustomEvent('saifen:fix',{detail:null}))")
    expect(page.locator(".saifen-position")).to_have_count(0)
    expect(button("Risco")).to_have_attribute("aria-pressed", "true")
    for name, layer, text in (
        ("Risco", None, None),
        ("Pontos de apoio", "safe", "Polícia Civil"),
        ("Iluminação", "luz", "ILUME"),
        ("Paradas de ônibus", "bus", "paradas"),
        ("Fluxo de pedestres", "flow", "OD 2023/24"),
    ):
        control = button(name)
        before = control.get_attribute("aria-pressed")
        control.tap()
        expect(control).to_have_attribute("aria-pressed", "true" if before == "false" else "false")
        if layer:
            expect(page.locator(f'[data-info="{layer}"]')).to_contain_text(text)
        if layer in ("flow", "luz"):
            expect(button("Risco")).to_have_attribute("aria-pressed", "false")
            expect(page.locator("canvas.leaflet-heatmap-layer")).to_have_count(1)
            assert page.locator(f'canvas[data-heat="{layer}"]').evaluate("""canvas => {
                const p = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
                for (let i=0; i<p.length; i+=4) {
                    if (p[i+3] < 15) continue;
                    if (canvas.dataset.heat === 'flow' ? p[i+1] > p[i+2] : p[i+2] > p[i+1]) return true;
                }
                return false;
            }""")
        if layer == "flow":
            info = page.locator('[data-info="flow"]')
            expect(info).to_contain_text("PEDESTRES")
            expect(info).to_contain_text("330/343 zonas")
            period = page.get_by_label("Período do fluxo")
            period.select_option("1")
            expect(info).to_contain_text("2/343 zonas")
            page.locator("#map").tap(position={"x": 150, "y": 208})
            popup = page.locator(".leaflet-popup-content")
            expect(popup).to_contain_text("Amostra insuficiente")
            period.select_option("2")
            expect(popup).to_have_count(0)
            expect(info).to_contain_text("308/343 zonas")
            button("Pontes").tap()
            expect(info).to_contain_text("PEDESTRES")
            expect(info).to_contain_text("Ciclocidade")
            sites = page.get_by_label("Consultar local do fluxo")
            expect(sites.locator("option")).to_have_count(18)
            period.select_option("1")
            sites.select_option("0")
            expect(popup).to_contain_text("Viaduto 25 de Março")
            expect(popup).to_contain_text("219 passagens")
            expect(popup).to_contain_text("222 passagens")
            button("Estações").tap()
            expect(info).to_contain_text("PASSAGEIROS")
            expect(period).to_have_count(0)
            expect(sites.locator("option")).to_have_count(81)
            sites.select_option("0")
            expect(popup).to_contain_text("Jabaquara")
            expect(popup).to_contain_text("59.170 entradas/dia")
            page.set_viewport_size({"width": 320, "height": 458})
            expect(info).to_be_hidden()
            page.locator(".leaflet-popup-close-button").tap()
            expect(info).to_be_visible()
            # A visible location button can still be behind the expanded flow panel.
            assert button("Centralizar na minha posição").evaluate("""el => {
                const r = el.getBoundingClientRect();
                return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
            }""")
            control.tap()
            control.tap()
            expect(info).to_contain_text("PEDESTRES")
            expect(button("Zonas")).to_have_attribute("aria-pressed", "true")
            period.select_option("1")
            button("Ver áreas").tap()
            expect(info).to_contain_text("2/343 zonas")
            assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
            page.set_viewport_size({"width": 390, "height": 650})
        if layer == "luz":
            button("Aproximar").tap()
            expect(button("Aproximar")).to_have_count(0)
            page.locator("#map").tap(position={"x": 162, "y": 220})
            expect(page.locator(".leaflet-popup-content")).to_contain_text("Iluminação · até 100 m")
        control.tap()
    button("Risco").tap()
    expect(page.locator("canvas[data-heat='heat']")).to_have_count(1)
    button("Ver município de São Paulo").tap()
    button("Traçar rota").tap()
    assert not requests
    # Centro entre a Sé e a República. Um ponto de GPS não vira origem sem toque.
    page.evaluate("""window.dispatchEvent(new CustomEvent('saifen:fix', {detail:{
        lat:-23.54675, lng:-46.63765, at:Date.now(), center:true
    }}))""")
    expect(button("Usar GPS como saída")).to_be_visible()
    size = area.bounding_box()
    for dx, dy in ((101, 95), (-101, -95)):
        area.tap(position={"x": round(size["width"]/2) + dx, "y": round(size["height"]/2) + dy})
    expect(page.locator(".walk-point")).to_have_count(2)
    assert not requests
    page.get_by_label("Hora de saída em São Paulo").fill("08:00")
    assert not requests
    button("Calcular a pé").tap()
    expect(page.locator(".walking-route")).to_have_count(1)
    expect(page.locator(".walking-alternative")).to_have_count(1)
    options = page.get_by_role("group", name="Comparar caminhos").get_by_role("button")
    expect(options).to_have_count(2)
    expect(options.first).to_have_attribute("aria-pressed", "true")
    expect(options.first).to_contain_text("1.351 m")
    assert len(requests) == 2 and "/routed-foot/route/v1/foot/" in requests[0]
    assert "alternatives=2" in requests[0] and "continue_straight=true" in requests[1]
    assert "08:00" not in requests[0] + requests[1]
    path = page.locator(".walking-route").get_attribute("d")
    options.last.tap()
    expect(options.last).to_have_attribute("aria-pressed", "true")
    assert page.locator(".walking-route").get_attribute("d") != path
    expect(page.locator(".walk-metrics")).to_contain_text("Luz cadastrada")
    expect(page.locator(".walk-metrics")).to_contain_text("Pedestres em pontes · 2026")
    page.get_by_text("Trajeto e critérios · 08:00").tap()
    expect(page.get_by_text("BOs de celulares ·", exact=False)).to_be_visible()
    assert len(requests) == 2
    page.get_by_text("Trajeto e critérios · 08:00").tap()
    for width, height in [(390, 650), (320, 458), (390, 650)]:
        page.set_viewport_size({"width": width, "height": height})
        page.wait_for_function("""() => {
            const top = document.querySelector('.map-sheet').getBoundingClientRect().top;
            const pins = Array.from(document.querySelectorAll('.walk-point'));
            return pins.length === 2 && pins.every(pin => {
                const box = pin.getBoundingClientRect();
                return box.top >= 100 && box.bottom < top;
            });
        }""")
    button("Nova rota").tap()
    button("Usar GPS como saída").tap()
    area.tap(position={"x": 55, "y": 225})
    button("Calcular a pé").tap()
    expect(page.get_by_role("alert")).to_contain_text("conexão")
    expect(page.locator(".walking-route")).to_have_count(0)
    button("Fechar rota").tap()
    expect(page.locator(".walk-point")).to_have_count(0)
    button("Filtros").tap()
    dialog = page.get_by_role("dialog", name="Filtros do mapa")
    for name in ("Furto", "Outros", "Manhã", "Tarde", "Madrugada"):
        dialog.get_by_role("button", name=name, exact=True, pressed=True).tap()
    dialog.get_by_role("button", name="Fechar", exact=True).tap()
    expect(button("Risco · Roubo · Noite")).to_be_visible()
    section("pontos")
    expect(page.get_by_role("heading", name="Pontos de apoio")).to_be_visible()
    assert button("Ocultar no mapa").first.bounding_box()["height"] >= 44
    button("Usar localização").tap()
    expect(page.get_by_text("Distâncias da última posição")).to_be_visible()
    assert page.evaluate("nativeMessages") == ["ready", "mapPosition", "locate"]
    section("stats")
    total = f"{summary['total_incidents']:,}".replace(",", ".")
    expect(page.get_by_text(total, exact=True)).to_be_visible()
    for title in ("Ocorrências em São Paulo", "Por período", "Por tipo de crime"):
        expect(page.get_by_role("heading", name=title, exact=True)).to_be_visible()
    button("Questionário opcional").tap()
    expect(button("Pular")).to_be_visible()
    section("mapa")
    expect(button("Pular")).to_be_hidden()
    expect(page.get_by_text("Zona · Média")).to_be_visible()
    section("stats")
    button("Pular").tap()
    button("Sim, pular").tap()
    section("mapa")
    expect(page.locator('[data-heatmap-source="real"]')).to_be_visible()
    page.set_viewport_size({"width": 320, "height": 458})
    expect(button("Risco · Roubo · Noite")).to_be_visible()
    layers = button("Risco").bounding_box()
    assert layers["width"] >= 44 and layers["height"] >= 44
    assert button("Centralizar na minha posição").bounding_box()["height"] >= 44
    legend = page.locator("[data-risk-legend] > button")
    legend.tap()
    expect(legend).to_have_attribute("aria-expanded", "true")
    layers = button("Risco").bounding_box()
    key = legend.bounding_box()
    assert 0 <= layers["y"] and layers["y"] + layers["height"] <= key["y"]
    assert key["y"] + key["height"] <= 458
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
    expect(page.locator(".leaflet-popup-content")).to_have_count(0)
    exercise_bus_stops(page)
    exercise_support(page)
    assert not errors, errors
    page.close()


def accessible_pin(pins, *, min_count=1, max_count=None):
    # Os controles cobrem parte do mapa. Procure um alvo com o centro livre para toque.
    expect(pins.first).to_be_attached()
    index = pins.evaluate_all("""(pins, [min, max]) => pins.findIndex(pin => {
        const count = Number(pin.dataset.count || 1);
        if (count < min || (max !== null && count > max)) return false;
        const box = pin.getBoundingClientRect();
        return pin.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
    })""", [min_count, max_count])
    assert index >= 0, f"Nenhum marcador acessível para {pins}"
    return pins.nth(index)


def exercise_bus_stops(page):
    page.set_viewport_size({"width": 390, "height": 650})
    page.reload()
    expect(page.locator('[data-heatmap-source="real"]')).to_be_visible()
    toggle = page.get_by_role("button", name="Paradas de ônibus", exact=True)
    toggle.tap()
    pins = page.locator('.support-pin[data-kind="bus"]')
    group = accessible_pin(pins, min_count=9)
    expect(group.locator("svg").first).to_be_visible()
    expect(group.locator("svg use")).to_have_attribute("href", "#saifen-bus-front")
    box = group.bounding_box()
    assert box["width"] >= 44 and box["height"] >= 44
    move_map(page, group.tap)
    card = page.locator(".support-card")
    expect(card).to_be_hidden()
    expect(page.locator(".leaflet-popup-content")).to_have_count(0)

    # Volte à mesma posição de teste independentemente do grupo escolhido.
    page.get_by_role("button", name="Centralizar na minha posição").tap()
    expect(page.locator(".saifen-position")).to_be_visible()
    move_map(page, lambda: page.locator("#map").press("NumpadAdd"))
    stop = accessible_pin(pins, max_count=8)
    count = int(stop.get_attribute("data-count") or 1)
    stop.tap()
    if count > 1:
        choices = card.locator(".support-choice")
        expect(choices).to_have_count(count)
        choices.first.tap()
    expect(card).to_contain_text("Parada de ônibus")
    assert card.locator("h3").inner_text().strip()
    expect(card).to_contain_text("Código")
    expect(card).to_contain_text("GeoSampa")
    expect(page.locator(".leaflet-popup-content")).to_have_count(0)
    expect(card.get_by_role("button", name="Traçar rota até aqui")).to_be_visible()
    card.get_by_role("button", name="Fechar detalhes").tap()
    expect(card).to_be_hidden()
    toggle.tap()
    expect(pins).to_have_count(0)


def exercise_support(page):
    # Novo documento para voltar à visão panorâmica sem compartilhar a rota anterior.
    page.set_viewport_size({"width": 390, "height": 650})
    page.reload()
    expect(page.locator('[data-heatmap-source="real"]')).to_be_visible()
    outbound = []

    def observe(request):
        if request.resource_type in ("fetch", "xhr", "ping"):
            outbound.append(request.url)

    page.on("request", observe)

    def button(name):
        return page.get_by_role("button", name=name, exact=True)

    area = page.locator("#map")
    support = button("Pontos de apoio")
    support.tap()
    expect(support).to_have_attribute("aria-pressed", "true")
    group = accessible_pin(page.locator(".support-pin[data-count]"))
    size = int(group.get_attribute("data-count"))
    assert size > 1
    group.tap()
    choices = page.get_by_role("region", name="Locais agrupados").locator(".support-choice")
    expect(choices).to_have_count(size)
    choices.first.tap()
    details = page.get_by_role("region", name="Detalhes do local")
    expect(details).to_contain_text("GeoSampa")
    expect(details).to_contain_text("Horário não verificado")
    expect(area).to_be_visible()
    button("Fechar detalhes").tap()
    expect(details).to_be_hidden()
    expect(support).to_have_attribute("aria-pressed", "true")

    page.get_by_label("Ir para distrito", exact=True).select_option("SÉ")
    expect(page.locator(".district-picker .truncate")).to_have_text("SÉ")
    filters = page.locator('[data-info="safe"]')
    police = page.locator('.support-pin[data-kind="delegacia"]:not([data-count])')
    urgent = page.locator('.support-pin[data-kind="urgencia"]:not([data-count])')
    for label, shown, hidden in (("Só delegacias", police, urgent), ("Só urgências", urgent, police)):
        control = filters.get_by_role("button", name=label, exact=True)
        control.tap()
        expect(control).to_have_attribute("aria-pressed", "true")
        expect(shown.first).to_be_visible()
        expect(hidden).to_have_count(0)
    filters.get_by_role("button", name="Todos os pontos", exact=True).tap()

    def inspect_pin(pins, kind):
        pin = accessible_pin(pins)
        expect(pin).to_have_attribute("aria-pressed", "false")
        label = pin.get_attribute("aria-label")
        assert label.startswith(kind + " · ")
        pin.tap()
        expect(pin).to_have_attribute("aria-pressed", "true")
        expect(details).to_be_visible()
        return label.removeprefix(kind + " · ")

    inspect_pin(police, "Delegacia")
    button("Fechar detalhes").tap()
    expect(page.locator('.support-pin[aria-pressed="true"]')).to_have_count(0)
    destination = inspect_pin(urgent, "Urgência")

    # B já foi escolhido. Só uma ação explícita em "Calcular a pé" pode enviar coordenadas.
    button("Traçar rota até aqui").tap()
    expect(details).to_be_hidden()
    expect(page.locator(".walk-destination")).to_have_text("B · " + destination)
    pins = page.locator(".walk-point")
    expect(pins).to_have_text(["B"])
    expect(button("Calcular a pé")).to_be_hidden()
    area.tap(position={"x": 90, "y": 210})
    expect(pins).to_have_text(["A", "B"])
    expect(button("Calcular a pé")).to_be_visible()
    button("Desfazer").tap()
    expect(pins).to_have_text(["B"])
    expect(page.locator(".walk-destination")).to_have_text("B · " + destination)
    button("Fechar rota").tap()
    expect(pins).to_have_count(0)
    expect(area).to_be_visible()
    assert page.evaluate("nativeMessages") == ["ready"]
    assert not outbound, outbound


if __name__ == "__main__":
    with sync_playwright() as pw:
        for engine in (pw.webkit, pw.chromium):
            browser = engine.launch()
            exercise(browser)
            browser.close()
            print(f"Expo map OK: {engine.name}")
