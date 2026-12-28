"""Exercita cadastro e sincronização usando exclusivamente emuladores de loopback."""

import json
import os
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

SITE = "http://127.0.0.1:18421"
AUTH = "http://127.0.0.1:19099"
DB = "http://127.0.0.1:18080/v1/projects/demo-saifen/databases/(default)/documents"
PROJECT = "/emulator/v1/projects/demo-saifen"
MOTION = """() => {
  for (let i = 0; i < 110; i++) {
    const ev = new Event('devicemotion');
    Object.defineProperties(ev, {
      accelerationIncludingGravity: {value: {x: 0, y: 0, z: 9.81}},
      timeStamp: {value: i * 20}
    });
    window.dispatchEvent(ev);
  }
}"""


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def image(page, name):
    if directory := os.getenv("SAIFEN_TEST_IMAGES"):
        page.screenshot(path=str(Path(directory) / (name + ".png")))


def run(p):
    admin = p.request.new_context(extra_http_headers={"Authorization": "Bearer owner"})
    email = f"test-{uuid.uuid4().hex}@example.invalid"
    password = uuid.uuid4().hex + "X8!"
    unexpected = []
    errors = []

    def restrict(route):
        url = urlsplit(route.request.url)
        if url.hostname != "127.0.0.1" or url.port not in (18421, 19099, 18080):
            unexpected.append("external")
            return route.abort()
        route.continue_()

    def device(browser, width, height):
        ctx = browser.new_context(
            viewport={"width": width, "height": height}, has_touch=True
        )
        ctx.route("**/*", restrict)
        ctx.add_init_script("""Object.defineProperty(window, 'DeviceMotionEvent',
          { value: class { static async requestPermission() { return 'granted' } } });""")
        page = ctx.new_page()
        page.on("pageerror", lambda _: errors.append("exception"))
        page.set_default_timeout(20000)
        start = time.monotonic()
        response = page.goto(SITE)
        assert (
            response.status == 200
            and "geolocation=()" in response.headers["permissions-policy"]
        )
        expect(page.get_by_role("heading", name="Pontos de apoio")).to_be_visible()
        print(
            json.dumps(
                {"map_ms": round(1000 * (time.monotonic() - start)), "width": width}
            ),
            flush=True,
        )
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        return page

    webkit = p.webkit.launch()
    chromium = p.chromium.launch()
    try:
        first = device(webkit, 390, 844)
        image(first, "apoio")
        button(first, "Delegacias").click()
        first.get_by_label("Distrito", exact=True).select_option("PINHEIROS")
        expect(first.locator(".ps-pin").first).to_be_visible()
        button(first, "Perfil").click()
        image(first, "login")
        button(first, "Criar conta").click()
        first.get_by_label("E-mail", exact=True).fill(email)
        first.get_by_label("Senha", exact=True).fill(password)
        button(first, "Criar conta com e-mail").click()
        expect(first.get_by_text("Confirme seu e-mail", exact=True)).to_be_visible()
        expect(first.get_by_text("Link de confirmação solicitado.")).to_be_visible()
        codes = admin.get(AUTH + PROJECT + "/oobCodes").json()["oobCodes"]
        code = next(row["oobCode"] for row in codes if row.get("email") == email)
        verified = first.request.post(
            AUTH + "/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-saifen",
            data={"oobCode": code},
        )
        assert verified.ok, "Falha ao verificar a conta do emulador"
        uid = verified.json()["localId"]
        button(first, "Já confirmei").click()
        expect(first.get_by_text("Perfil indisponível", exact=False)).to_be_visible()
        # Simulate the operator granting this one UID, never part of the shipped browser app.
        until = datetime.now(timezone.utc) + timedelta(hours=2)
        grant = admin.patch(
            DB + "/members/" + uid,
            data={
                "fields": {
                    "enabled": {"booleanValue": True},
                    "until": {"timestampValue": until.isoformat()},
                }
            },
        )
        assert grant.ok
        with first.expect_response(
            lambda res: res.url.startswith(DB) and res.request.method == "POST"
        ) as check:
            button(first, "Verificar convite").click()
        assert check.value.status == 200, (
            "O resumo deve ser legível depois da autorização"
        )
        code = first.get_by_label("Chave pessoal", exact=True).input_value()
        assert len(code) == 44
        first.get_by_role("checkbox").check()
        button(first, "Ativar sincronização").click()
        expect(first.get_by_text("Sincronizado", exact=True)).to_be_visible()
        button(first, "Iniciar leitura").click()
        expect(button(first, "Parar leitura")).to_be_visible()
        first.evaluate(MOTION)
        expect(first.get_by_text("1 / 15", exact=True)).to_be_visible()
        button(first, "Parar leitura").click()
        assert button(first, "Iniciar leitura").evaluate(
            "el => getComputedStyle(el).color !== getComputedStyle(el).backgroundColor"
        ), "O botão de movimento precisa permanecer legível após o toque"
        image(first, "movimento")
        first.get_by_label("Texto ampliado").check()
        button(first, "Apoio").click()
        button(first, "Urgências").click()
        button(first, "Perfil").click()
        expect(first.get_by_text("Sincronizado", exact=True)).to_be_visible(
            timeout=85000
        )
        stored = admin.get(DB + "/profiles/" + uid).json()["fields"]
        assert set(stored) == {"cipher", "revision", "writes", "updated", "day"}
        assert len(stored["cipher"]["stringValue"]) == 308 and code not in str(stored)

        second = device(chromium, 1152, 860)
        button(second, "Perfil").click()
        second.get_by_label("E-mail", exact=True).fill(email)
        second.get_by_label("Senha", exact=True).fill(password)
        button(second, "Entrar com e-mail").click()
        second.get_by_label("Chave pessoal", exact=True).fill("chave incorreta")
        second.get_by_role("checkbox").check()
        button(second, "Abrir perfil").click()
        expect(
            second.get_by_text("Não foi possível abrir", exact=False)
        ).to_be_visible()
        second.get_by_label("Chave pessoal", exact=True).fill(code)
        button(second, "Abrir perfil").click()
        expect(second.get_by_text("1 / 15", exact=True)).to_be_visible()
        expect(second.get_by_label("Texto ampliado")).to_be_checked()
        button(second, "Apoio").click()
        expect(button(second, "Urgências")).to_have_attribute("aria-pressed", "true")
        image(second, "desktop")
        button(second, "Perfil").click()
        with second.expect_download() as exported:
            button(second, "Exportar cópia cifrada").click()
        backup = exported.value.path()
        assert set(json.loads(backup.read_text())) == {"cipher", "revision"}
        second.once("dialog", lambda dialog: dialog.accept())
        second.locator("input[type=file]").set_input_files(str(backup))
        expect(second.get_by_text("Cópia carregada", exact=False)).to_be_visible()
        second.once("dialog", lambda dialog: dialog.accept())
        button(second, "Excluir conta").click()
        expect(button(second, "Entrar com e-mail")).to_be_visible()
        assert admin.get(DB + "/profiles/" + uid).status == 404
        assert admin.get(DB + "/members/" + uid).status == 404
        button(first, "Sincronizar agora").click()
        expect(
            first.get_by_text("Sincronização interrompida", exact=False)
        ).to_be_visible()
        expect(button(first, "Iniciar leitura")).to_be_disabled()
        button(first, "Sair").click()
        expect(button(first, "Entrar com e-mail")).to_be_visible()
        assert not errors and not unexpected
        print(json.dumps({"journey": "ok", "external": 0, "devices": 2}))
    finally:
        webkit.close()
        chromium.close()
        admin.dispose()


if __name__ == "__main__":
    with sync_playwright() as playwright:
        run(playwright)
