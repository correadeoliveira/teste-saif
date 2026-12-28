import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { onIdTokenChanged, signOut, type User } from "firebase/auth";
import { MapPinned, UserRound } from "lucide-react";
import { auth, pilot, redirecting } from "./service";
import type { Settings } from "./vault";
import Support from "./Support";
import Login from "./Login";
import Profile from "./Profile";
import license from "../assets/fonts/OFL.txt?raw";
import "../styles/fonts.css";
import "./pilot.css";

function Pilot() {
  const [map, showMap] = useState(true);
  const [session, setSession] = useState<{ user: User | null; ready: boolean }>({ user: null, ready: false });
  const [category, select] = useState<Settings["category"]>("all");
  useEffect(() => onIdTokenChanged(auth, user => {
    setSession({ user, ready: !!user?.emailVerified });
    select("all");
  }), []);
  useEffect(() => {
    if (!session.user) return;
    let hiddenAt = 0;
    let timer: number | undefined;
    function close() {
      if (auth.currentUser === session.user) void signOut(auth);
    }
    function visibility() {
      window.clearTimeout(timer);
      if (document.hidden) {
        hiddenAt = Date.now();
        timer = window.setTimeout(close, 900_000);
      } else if (hiddenAt && Date.now() - hiddenAt >= 900_000) close();
    }
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [session.user]);
  return <>
    <header className="bar">
      <h1><svg viewBox="0 0 32 36" width="26" height="30" fill="currentColor" aria-hidden>
        <path fillRule="evenodd" d="M16 1 30 6v10q0 12-14 19Q2 28 2 16V6zm7 8-15 7 6.5 1.5L16 24z" />
      </svg>SAIFEN</h1>
      <span>São Paulo · {pilot.local ? "Teste local" : "Piloto"}</span>
    </header>
    <main>
      {!map && <p className="preview">{pilot.local ? "Emuladores locais" : "Piloto por convite"} · Use apenas dados de teste.</p>}
      {session.user && session.ready ? <Profile key={session.user.uid} map={map} user={session.user} />
        : map ? <Support category={category} onCategory={select} /> : <Login active={session.user} />}
      <footer>Consulta preventiva. O SAIFEN não aciona serviços de emergência.
        <details><summary>Dados e privacidade</summary>
          <p>A busca fica no aparelho. O login usa o Firebase, que processa dados de autenticação nos EUA.
            Com autorização, guardamos um resumo cifrado dos movimentos e duas preferências durante o piloto,
            por até 30 dias de acesso. Para apagar os dados, use Excluir conta em Perfil.</p>
          <p>O acesso expira no fim do convite. O piloto prevê remoção manual do banco em até 24 horas depois.
            O provedor tem prazos próprios para seus registros e backups. A sessão termina após 15 minutos com a aba oculta.</p>
          <details><summary>JetBrains Mono · licença</summary><pre>{license}</pre></details>
        </details>
      </footer>
    </main>
    <nav aria-label="Navegação">
      <button aria-current={map ? "page" : undefined} onClick={() => { showMap(true); window.scrollTo(0, 0); }}>
        <MapPinned size={20} />Apoio</button>
      <button aria-current={!map ? "page" : undefined} onClick={() => { showMap(false); window.scrollTo(0, 0); }}>
        <UserRound size={20} />Perfil</button>
    </nav>
  </>;
}
if (!redirecting) createRoot(document.getElementById("root")!).render(<Pilot />);
