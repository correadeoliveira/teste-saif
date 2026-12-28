// This fixture is never imported into the web app. Run only with npm run pilot.
import { createInterface } from "node:readline/promises";
const prompt = createInterface({ input: process.stdin, output: process.stdout });
const email = (await prompt.question("E-mail fictício do emulador (@example.invalid) ")).trim().toLowerCase();
prompt.close();
if (!/^[a-z0-9._+-]{1,64}@example\.invalid$/.test(email)) throw Error("Use uma conta fictícia");
const auth = "http://127.0.0.1:19099";
const api = auth + "/identitytoolkit.googleapis.com/v1/";
const db = "http://127.0.0.1:18080/v1/projects/demo-saifen/databases/(default)/documents";
async function request(url, method = "GET", data, admin = false) {
  const response = await fetch(url, {
    method, redirect: "error", signal: AbortSignal.timeout(5000),
    headers: { "Content-Type": "application/json", ...(admin ? { Authorization: "Bearer owner" } : {}) },
    body: JSON.stringify(data),
  });
  if (!response.ok) throw Error("Confira se o emulador do SAIFEN está ativo.");
  return response.json();
}
const lookup = await request(api + "projects/demo-saifen/accounts:lookup", "POST", { email: [email] }, true);
const user = lookup.users?.find(account => account.email === email);
if (!user) throw Error("Cadastre a conta fictícia antes de testar o convite.");
if (!user.emailVerified) {
  const links = await request(auth + "/emulator/v1/projects/demo-saifen/oobCodes");
  const code = links.oobCodes.findLast(row => row.email === email && row.requestType === "VERIFY_EMAIL");
  if (!code) throw Error("Reenvie o link de confirmação na interface de teste.");
  await request(api + "accounts:update?key=demo-saifen", "POST", { oobCode: code.oobCode });
}
await request(db + "/members/" + encodeURIComponent(user.localId), "PATCH", {
  fields: { enabled: { booleanValue: true }, until: { timestampValue: new Date(Date.now() + 7_200_000).toISOString() } },
}, true);
console.log("Convite local válido por duas horas. Toque em Já confirmei ou Verificar convite.");
