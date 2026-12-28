import { useEffect, useRef, useState } from "react";
import { deleteUser, signOut, type User } from "firebase/auth";
import { auth, erase, read, save, type Snapshot } from "./service";
import { initial, newKey, openKey, seal, unseal, type Settings } from "./vault";
import Motion from "./Motion.tsx";
import Support from "./Support";

function SessionActions({ user, pending }: { user: User; pending: boolean }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function leave() {
    if (pending && !confirm("Há alterações sem confirmação. Sair descarta a cópia em memória. Continuar?")) return;
    await signOut(auth);
  }
  async function remove() {
    if (!confirm("Apagar o resumo, o acesso ao piloto e a conta? Essa ação não tem volta.")) return;
    setBusy(true);
    try {
      if (user.emailVerified) await erase(user);
      try { await deleteUser(user); }
      catch {
        await signOut(auth);
        alert("Resumo removido. Entre novamente e repita a exclusão para apagar a conta.");
      }
    } catch { setMessage("Exclusão não confirmada. Confira a conexão e tente novamente."); }
    finally { setBusy(false); }
  }
  return <div className="account-actions">
    <button onClick={leave} disabled={busy}>Sair</button>
    <button onClick={remove} className="danger" disabled={busy}>Excluir conta</button>
    <span role="status">{message}</span>
  </div>;
}

type Access = { key: CryptoKey; snapshot: Snapshot; settings: Settings };
const day = () => Math.floor(Date.now() / 86400000);

function Workspace({ user, access, map }: { user: User; access: Access; map: boolean }) {
  const [settings, set] = useState(access.settings);
  const [synced, setSynced] = useState(access.settings);
  const [remote, setRemote] = useState(access.snapshot);
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useState("");
  const [notice, setNotice] = useState("");
  const dirty = settings !== synced;
  const pending = useRef(false);
  const latest = useRef(settings);
  latest.current = settings;
  const [today, setToday] = useState(day);
  const atLimit = remote.day === today && remote.writes >= 60;
  useEffect(() => {
    if (!atLimit) return;
    const timer = window.setTimeout(() => setToday(day()), (today + 1) * 86400000 + 1000 - Date.now());
    return () => window.clearTimeout(timer);
  }, [today, atLimit]);

  async function sync(discard = false) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      if (dirty && !discard) {
        const next = await save(user, access.key, remote, settings);
        setToday(day());
        setRemote(next);
        setSynced(settings);
      } else {
        const current = await read(user);
        if (!current.revision || current.revision < remote.revision) throw Error("missing");
        if (discard || current.revision !== remote.revision) {
          const data = await unseal(access.key, user.uid, current.revision, current.cipher);
          if (latest.current !== settings) throw Error("changed");
          set(data);
          setSynced(data);
          setToday(day());
          setRemote(current);
        }
      }
      setFault("");
    } catch {
      setFault("Sincronização interrompida. Verifique sua conexão e seu acesso. Se outro aparelho alterou o perfil, exporte esta cópia antes de recarregar.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  // Coalesce sensor updates without moving the deadline at every new sample.
  const syncRef = useRef(sync);
  syncRef.current = sync;
  useEffect(() => {
    if (fault || busy || (dirty && atLimit)) return;
    const wait = dirty ? Math.max(3000, remote.updated + 61_000 - Date.now()) : 120_000;
    // A suspended tab can miss the timer. Keep the deadline when returning early.
    const due = Date.now() + wait;
    function check() {
      if (!document.hidden && Date.now() >= due) void syncRef.current();
    }
    const timer = window.setTimeout(check, wait + 10);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [dirty, fault, busy, remote, atLimit]);

  async function backup() {
    try {
      const cipher = await seal(access.key, user.uid, remote.revision, settings);
      const bytes = JSON.stringify({ revision: remote.revision, cipher });
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "saifen-perfil.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setNotice("Guarde o arquivo separado da chave. A restauração exige esta conta e a mesma chave.");
    } catch { setNotice("Falha ao exportar."); }
  }
  async function restore(file?: File) {
    if (!file) return;
    try {
      if (file.size > 512) throw Error("size");
      const { revision, cipher } = JSON.parse(await file.text());
      const data = await unseal(access.key, user.uid, revision, cipher);
      if (!confirm("Substituir as preferências e o movimento atuais pela cópia? A mudança será sincronizada.")) return;
      set(data);
      setNotice("Cópia carregada neste aparelho.");
    } catch { setNotice("A cópia não é válida para esta conta e chave."); }
  }
  const paused = !!fault || atLimit;
  const status = fault || (atLimit ? "Limite diário alcançado. A sincronização está pausada até o próximo dia UTC."
    : busy ? "Sincronizando…" : dirty ? "Alterações locais · envio automático em cerca de 1 minuto" : "Sincronizado");
  return <div className={settings.largeText ? "large-text" : ""}>
    <div className="sync" role="status" data-paused={paused}>{status}</div>
    {map ? <Support category={settings.category} onCategory={category => set(p => ({ ...p, category }))} />
      : <>
        <Motion profile={settings.profile} onChange={profile => set(p => ({ ...p, profile }))} disabled={paused} />
        <section className="panel">
          <h2>Preferências</h2>
          <label><input type="checkbox" checked={settings.largeText}
            onChange={() => set(p => ({ ...p, largeText: !p.largeText }))} /> Texto ampliado</label>
          <p>A conta guarda o tamanho do texto e o filtro de apoio. A busca e o distrito ficam nesta tela.</p>
          <div className="tools">
            <button onClick={() => { void sync(); }} disabled={busy || (dirty && atLimit) || (dirty && !fault)}>
              {dirty ? "Tentar enviar" : "Sincronizar agora"}</button>
            {fault && <button disabled={busy} onClick={() => {
              if (!dirty || confirm("Descartar as alterações locais e abrir a versão da conta?")) void sync(true);
            }}>Recarregar da conta</button>}
            <button onClick={backup}>Exportar cópia cifrada</button>
            <label>Restaurar cópia<input type="file" accept=".json" disabled={busy || paused}
              onChange={event => { void restore(event.target.files?.[0]); event.target.value = ""; }} /></label>
          </div>
          <small role="status">{notice}</small>
        </section>
        <SessionActions user={user} pending={dirty || busy} />
      </>}
  </div>;
}

export default function Profile({ user, map }: { user: User; map: boolean }) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [access, setAccess] = useState<Access>();
  const [guestFilter, filter] = useState<Settings["category"]>("all");
  async function load() {
    setBusy(true);
    try {
      const saved = await read(user);
      setCode(saved.revision ? "" : newKey());
      setSnapshot(saved);
      setError("");
    } catch {
      setError("Perfil indisponível. Verifique sua conexão e o convite do piloto. O mapa continua disponível.");
    } finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, [user]);

  async function unlock() {
    if (!snapshot || busy) return;
    setBusy(true);
    try {
      const key = await openKey(code);
      const settings = snapshot.revision
        ? await unseal(key, user.uid, snapshot.revision, snapshot.cipher) : initial();
      const current = snapshot.revision ? snapshot : await save(user, key, snapshot, settings);
      setAccess({ key, snapshot: current, settings });
      setCode("");
      setError("");
    } catch {
      setError("Não foi possível abrir o perfil. Confira a chave ou entre de novo para atualizar a versão.");
    } finally { setBusy(false); }
  }

  if (access) return <Workspace user={user} map={map} access={access} />;
  if (map) return <Support category={guestFilter} onCategory={filter} />;
  return <section className="panel login">
    <h2>Seu perfil</h2>
    <p>Você entrou na conta. Só o resumo de movimento e as preferências serão sincronizados, com criptografia no aparelho. O GPS fica desligado.</p>
    {snapshot && <form onSubmit={event => { event.preventDefault(); void unlock(); }}>
      <label>Chave pessoal<input autoComplete="off" autoCapitalize="none" spellCheck={false}
        type={snapshot.revision ? "password" : "text"} readOnly={!snapshot.revision}
        value={code} required maxLength={44} onChange={event => setCode(event.target.value)}
        onFocus={e => e.target.select()} /></label>
      <p>{snapshot.revision ? "Cole a chave gerada no primeiro acesso, inclusive ao trocar de aparelho."
        : "Guarde a chave em um gerenciador de senhas. Você vai precisar dela a cada entrada. O SAIFEN não consegue recuperá-la."}</p>
      <label><input type="checkbox" required /> {snapshot.revision ? "Quero sincronizar neste aparelho." : "Guardei a chave e quero sincronizar."}</label>
      <button className="cta" disabled={busy}>{snapshot.revision ? "Abrir perfil" : "Ativar sincronização"}</button>
    </form>}
    {!snapshot && !busy && <button onClick={load}>Verificar convite</button>}
    <p role="status">{busy ? "Aguarde…" : error}</p>
    <SessionActions user={user} pending={busy} />
  </section>;
}
