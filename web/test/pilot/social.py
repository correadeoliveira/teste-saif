"""Smoke do popup Firebase nos emuladores. Nenhum login em provedor real."""

import re
from urllib.parse import parse_qs, urlsplit
from uuid import uuid4

from playwright.sync_api import Error, expect, sync_playwright

APP = "http://127.0.0.1:18421"
AUTH = "http://127.0.0.1:19099"
DB = "http://127.0.0.1:18080"
ACCOUNTS = AUTH + "/identitytoolkit.googleapis.com/v1/projects/demo-saifen/accounts:"
ERRORS = (Error, AssertionError, ValueError, KeyError, TypeError)


def asset_allowed(request):
    """Only the SDK's public iframe loader and its static module, never an OAuth URL."""
    url = urlsplit(request.url)
    if request.resource_type != "script" or request.method != "GET":
        return False
    if url.scheme != "https" or url.netloc != "apis.google.com":
        return False
    if url.path == "/js/api.js":
        return not url.query or re.fullmatch(r"onload=__iframefcb\d{1,6}", url.query)
    return (
        url.path.startswith("/_/scs/abc-static/_/js/k=gapi.")
        and "/m=gapi_iframes/" in url.path
        and url.query in ("", "le=scs")
    )


def route_request(playwright, route, failures):
    request = route.request
    url = urlsplit(request.url)
    if f"{url.scheme}://{url.netloc}" in (APP, AUTH, DB):
        return route.continue_()
    if not asset_allowed(request):
        # The emulator also requests optional third-party fonts and styles.
        return route.abort()

    # Start a clean, short-lived client for each static library. Never forward
    # browser headers, cookies, the referring URL or any response cookies.
    client = playwright.request.new_context()
    try:
        asset = client.get(request.url, max_redirects=0, timeout=12_000)
        mime = asset.headers.get("content-type", "")
        if asset.status == 200 and "javascript" in mime:
            return route.fulfill(content_type="text/javascript", body=asset.body())
        failures.append("asset GAPI indisponível")
    except Error:
        failures.append("falha na conexão HTTPS com GAPI")
    finally:
        client.dispose()
    route.abort()


def auth(client, action, data):
    result = client.post(
        ACCOUNTS + action,
        data=data,
        headers={"Authorization": "Bearer owner"},
        max_redirects=0,
        timeout=5_000,
    )
    assert result.status == 200, "Falha na operação local de Auth"
    return result.json()


def account(client, email, provider):
    users = auth(client, "lookup", {"email": [email]}).get("users", [])
    if not users:
        return None
    if len(users) != 1 or users[0]["email"] != email:
        raise ValueError("Conta inesperada")
    user = users[0]
    if [p["providerId"] for p in user["providerUserInfo"]] != [provider]:
        raise ValueError("Provedor inesperado")
    return user


def smoke(playwright, browser, device, provider):
    name = provider.split(".")[0].title()
    email = f"{uuid4().hex}@example.invalid"
    client = playwright.request.new_context()
    context = browser.new_context(**device, service_workers="block")
    context.set_default_timeout(20_000)
    failures = []
    context.route("**/*", lambda route: route_request(playwright, route, failures))
    context.route_web_socket("**/*", lambda socket: socket.close())
    page = context.new_page()
    db_status = []

    def observe(response):
        if response.url.startswith(DB + "/") and response.request.method != "OPTIONS":
            db_status.append(response.status)

    page.on("response", observe)
    step = "início do teste"
    creating = False
    try:
        if account(client, email, provider):
            raise ValueError("A conta de teste já existia")
        step = "abrir o perfil local"
        page.goto(APP + "/")
        page.get_by_text("Teste local").wait_for()
        page.get_by_role("button", name="Perfil", exact=True).click()
        uid = None
        login = page.get_by_role("button", name=f"Continuar com {name}")
        for attempt in (1, 2):
            db_status.clear()
            step = f"abrir o popup {attempt}"
            with page.expect_popup() as event:
                login.click()
            popup = event.value
            popup.wait_for_url(AUTH + "/emulator/auth/handler?**")
            query = parse_qs(urlsplit(popup.url).query)
            assert query.get("providerId") == [provider]
            assert query.get("apiKey") == ["demo-saifen"]
            step = f"selecionar a conta fictícia {attempt}"
            if attempt == 1:
                popup.locator("#add-account-button").click()
                popup.locator("#email-input").fill(email)
                creating = True
                popup.locator("#sign-in").click()
            else:
                popup.locator(".js-reuse-account").filter(has_text=email).click()
            step = f"validar a resposta do emulador {attempt}"
            signed_in = page.get_by_text("Você entrou na conta")
            verify = page.get_by_text("Confirme seu e-mail")
            signed_in.or_(verify).wait_for()
            user = account(client, email, provider)
            assert user
            if uid is not None:
                assert uid == user["localId"], "A identidade mudou após sair"
            uid = user["localId"]
            step = "validar a restrição de acesso"
            if user.get("emailVerified"):
                expect(signed_in).to_be_visible()
                page.get_by_text("Perfil indisponível").wait_for()
                assert db_status == [403], "O banco deve negar a leitura sem convite"
            else:
                expect(verify).to_be_visible()
                assert not db_status
                print(f"{name} · Auth Emulator sem emailVerified verdadeiro")
            expect(page.get_by_label("Chave pessoal")).to_have_count(0)
            step = "encerrar a sessão"
            page.get_by_role("button", name="Sair", exact=True).click()
            expect(login).to_be_visible()
        assert not failures
    except ERRORS:
        # Never log Playwright errors. Its call history may include test emails,
        # authentication events, URL parameters and local session identifiers.
        raise RuntimeError(failures[0] if failures else step) from None
    finally:
        context.close()
        try:
            user = account(client, email, provider) if creating else None
            if user:
                auth(client, "delete", {"localId": user["localId"]})
                assert account(client, email, provider) is None
        finally:
            client.dispose()


def main():
    failed = False
    with sync_playwright() as pw:
        for engine, device in [(pw.chromium, {}), (pw.webkit, pw.devices["iPhone 12"])]:
            browser = engine.launch()
            try:
                for provider in ("google.com", "apple.com"):
                    label = f"{engine.name} · {provider}"
                    try:
                        smoke(pw, browser, device, provider)
                        print(f"{label} · login, reentrada e limpeza OK")
                    except RuntimeError as error:
                        print(f"{label} · falha em {error}")
                        failed = True
                    except ERRORS:
                        print(f"{label} · falha na preparação ou limpeza local")
                        failed = True
            finally:
                browser.close()
    raise SystemExit(1 if failed else 0)


if __name__ == "__main__":
    main()
