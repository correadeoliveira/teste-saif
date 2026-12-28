import { useState, type FormEvent } from "react";
import {
  createUserWithEmailAndPassword, deleteUser, sendEmailVerification, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut, type User,
} from "firebase/auth";
import { auth, pilot, social } from "./service";

export default function Login({ active }: { active: User | null }) {
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  async function run(task: () => Promise<unknown>) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try { await task(); }
    catch (error) {
      const code = (error as { code?: string }).code;
      setNotice(code === "auth/popup-blocked" ? "Permita a abertura da janela de login e tente de novo."
        : code === "auth/too-many-requests" ? "Limite de tentativas atingido. Aguarde antes de tentar de novo."
        : code === "auth/popup-closed-by-user" ? "Login cancelado."
        : "Não foi possível concluir. Confira os dados e a conexão ou use o método original da conta.");
    } finally { setBusy(false); }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const password = String(new FormData(event.currentTarget).get("password"));
    await run(async () => {
      if (register) {
        const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await sendEmailVerification(user);
        setNotice("Link de confirmação solicitado.");
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    });
  }
  function reset() {
    if (!email.trim()) return setNotice("Preencha o e-mail primeiro.");
    void run(async () => {
      await sendPasswordResetEmail(auth, email.trim());
      setNotice("Se a conta aceitar recuperação, confira o e-mail. A senha não recupera a chave do perfil.");
    });
  }

  return <section className="panel login">
    {active ? <>
      <h2>Confirme seu e-mail</h2>
      <p>Abra o link de verificação e volte aqui para liberar a próxima etapa.</p>
      <button className="cta" disabled={busy} onClick={() => run(async () => {
        await active.reload();
        if (!active.emailVerified) return setNotice("Ainda não recebemos a confirmação.");
        await active.getIdToken(true);
      })}>Já confirmei</button>
      <button disabled={busy} onClick={() => run(async () => {
        await sendEmailVerification(active);
        setNotice("Novo link solicitado.");
      })}>Reenviar link</button>
      <button disabled={busy} onClick={() => run(() => signOut(auth))}>Sair</button>
      <button className="danger" disabled={busy} onClick={() => {
        if (confirm("Excluir esta conta ainda não verificada?")) void run(() => deleteUser(active));
      }}>Excluir conta</button>
    </> : <>
      <h2>{register ? "Criar conta" : "Entrar no SAIFEN"}</h2>
      <p>Use a mesma conta nos seus aparelhos. A sincronização do perfil exige convite e uma chave pessoal.</p>
      {(pilot.google || pilot.apple) && <>
        <div className="providers">
          {pilot.google && <button disabled={busy} onClick={() => run(() => social("google"))}>Continuar com Google</button>}
          {pilot.apple && <button disabled={busy} onClick={() => run(() => social("apple"))}>Continuar com Apple</button>}
        </div>
        <p className="divider">ou use e-mail</p>
      </>}
      <form onSubmit={submit}>
        <label>E-mail<input type="email" required maxLength={254} autoComplete="email" autoCapitalize="none"
          value={email} onChange={event => setEmail(event.target.value)} /></label>
        <label>Senha<input type="password" name="password" required minLength={register ? 12 : 1}
          maxLength={128} autoComplete={register ? "new-password" : "current-password"} /></label>
        {register && <small>Use ao menos 12 caracteres.</small>}
        <button className="cta" disabled={busy}>{register ? "Criar conta com e-mail" : "Entrar com e-mail"}</button>
      </form>
      <div className="links">
        <button disabled={busy} onClick={() => { setRegister(!register); setNotice(""); }}>
          {register ? "Já tenho conta" : "Criar conta"}</button>
        {!register && <button disabled={busy} onClick={reset}>Esqueci a senha</button>}
      </div>
      <small>{pilot.google && "O primeiro login social cria sua conta. "}O Firebase processa o login nos EUA. O mapa funciona sem cadastro.</small>
    </>}
    <div role="status">{busy ? "Aguarde…" : notice}</div>
  </section>;
}
