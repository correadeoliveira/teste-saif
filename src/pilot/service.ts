import { initializeApp } from "firebase/app";
import {
  browserPopupRedirectResolver, connectAuthEmulator, GoogleAuthProvider, initializeAuth,
  inMemoryPersistence, OAuthProvider, signInWithPopup, type User,
} from "firebase/auth";
import {
  connectFirestoreEmulator, doc, getDoc, getFirestore, serverTimestamp, setDoc, writeBatch,
} from "firebase/firestore/lite";
import { seal, type Settings } from "./vault";

declare const __PILOT__: {
  local: boolean; google: boolean; apple: boolean;
  config: { apiKey: string; authDomain: string; projectId: string; appId: string };
};
export const pilot = __PILOT__;
const canonical = "https://" + pilot.config.authDomain;
// Hosting serves two aliases. Keep the app and the OAuth helper on the same origin.
// Never forward a search term, query parameter or fragment to the other domain.
export const redirecting = !pilot.local && location.origin === "https://" + pilot.config.projectId + ".web.app";
if (redirecting) location.replace(canonical + "/");
else if (pilot.local ? !["127.0.0.1", "localhost"].includes(location.hostname)
  : location.origin !== canonical) throw Error("origin");

const app = initializeApp(pilot.config);
export const auth = initializeAuth(app, { persistence: inMemoryPersistence });
auth.languageCode = "pt-BR";
const db = getFirestore(app);
if (pilot.local) {
  connectAuthEmulator(auth, "http://127.0.0.1:19099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 18080);
}

export function social(kind: "google" | "apple") {
  if (!pilot[kind]) throw Error("disabled");
  const provider = kind === "apple" ? new OAuthProvider("apple.com") : new GoogleAuthProvider();
  provider.addScope("email");
  return signInWithPopup(auth, provider, browserPopupRedirectResolver);
}

export type Snapshot = { revision: number; day: number; writes: number; updated: number; cipher: string };
export function reference(user: User) {
  if (auth.currentUser !== user || !user.emailVerified) throw Error("inactive");
  return doc(db, "profiles", user.uid);
}

export async function read(user: User): Promise<Snapshot> {
  const row = (await getDoc(reference(user))).data();
  return row ? {
    revision: row.revision, day: row.day, writes: row.writes, updated: row.updated.toMillis(), cipher: row.cipher,
  } : { revision: 0, day: -1, writes: 0, updated: 0, cipher: "" };
}

export async function save(user: User, key: CryptoKey, prior: Snapshot, settings: Settings) {
  const revision = prior.revision + 1;
  const cipher = await seal(key, user.uid, revision, settings);
  const day = Math.floor(Date.now() / 86400000);
  const writes = prior.day === day ? prior.writes + 1 : 1;
  // The rules check version and quota against the current document at commit time.
  await setDoc(reference(user), { cipher, revision, day, writes, updated: serverTimestamp() });
  return { cipher, revision, day, writes, updated: Date.now() };
}

export function erase(user: User) {
  const batch = writeBatch(db);
  batch.delete(reference(user));
  batch.delete(doc(db, "members", user.uid));
  return batch.commit();
}
