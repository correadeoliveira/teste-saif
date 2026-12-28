"""Check the Hosting aliases and release-only flags without contacting any Firebase project."""

import json
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def verify(browser, release, project):
    headers = {
        entry["key"]: entry["value"]
        for entry in json.loads((release / "firebase.json").read_text())["hosting"][
            "headers"
        ][0]["headers"]
    }
    assert "geolocation=()" in headers["Permissions-Policy"]
    assert "apple.com" not in (release / "firestore.rules").read_text()
    canonical = project + ".firebaseapp.com"
    alias = project + ".web.app"
    public = (release / "public").resolve()
    errors = []
    for host in (canonical, alias):
        context = browser.new_context(
            viewport={"width": 390, "height": 844}, service_workers="block"
        )

        def respond(route):
            url = urlsplit(route.request.url)
            path = (public / (url.path.lstrip("/") or "index.html")).resolve()
            if (
                url.hostname not in (canonical, alias)
                or not path.is_relative_to(public)
                or not path.is_file()
            ):
                errors.append("unexpected request")
                return route.abort()
            route.fulfill(path=path, headers=headers)

        context.route("**/*", respond)
        context.route_web_socket("**/*", lambda socket: socket.close())
        page = context.new_page()
        page.on("pageerror", lambda _: errors.append("browser error"))
        page.goto("https://" + host + "/", wait_until="commit")
        district = page.get_by_role("combobox", name="Distrito")
        district.select_option(label="Pinheiros", timeout=15000)
        expect(
            page.get_by_role(
                "group", name="Mapa de apoio · Pinheiros · 1 local", exact=True
            )
        ).to_be_visible()
        page.get_by_role("button", name="Urgências", exact=True).click()
        expect(
            page.get_by_role(
                "group", name="Mapa de apoio · Pinheiros · 0 locais", exact=True
            )
        ).to_be_visible()
        expect(
            page.get_by_text("Nenhum cadastro encontrado.", exact=False)
        ).to_be_visible()
        page.get_by_role("button", name="Perfil", exact=True).click(timeout=15000)
        assert urlsplit(page.url).hostname == canonical
        expect(page.get_by_role("button", name="Continuar com Google")).to_be_enabled()
        expect(page.get_by_role("button", name="Entrar com e-mail")).to_be_enabled()
        expect(page.get_by_role("button", name="Continuar com Apple")).to_have_count(0)
        assert not errors, errors
        context.close()


def main():
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)
        config = folder / "fixture.json"
        release = folder / "release"
        fixture = {
            "projectId": "saifen-local-validation",
            "apiKey": "AIza" + "0" * 35,
            "appId": "1:0000000000:web:0000000000000000",
            "google": True,
            "apple": True,
        }
        command = [
            "node",
            "tools/pilot/build.mjs",
            "candidate",
            str(release),
            str(config),
        ]
        config.write_text(json.dumps(fixture))
        refused = subprocess.run(command, capture_output=True, text=True, check=False)
        assert refused.returncode and "Configuração pública inválida" in refused.stderr
        assert not release.exists()
        config.write_text(json.dumps({**fixture, "apple": False}))
        subprocess.run(command, check=True)
        with sync_playwright() as playwright:
            for engine in [playwright.webkit, playwright.chromium]:
                browser = engine.launch()
                try:
                    verify(browser, release, fixture["projectId"])
                    print(
                        engine.name,
                        "· domínios simulados, Google e e-mail, Apple bloqueada",
                    )
                finally:
                    browser.close()


if __name__ == "__main__":
    main()
