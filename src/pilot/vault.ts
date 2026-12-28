import { emptyProfile, readProfile, type MotionProfile } from "../../mobile/src/services/motionReference";

const categories = ["all", "delegacia", "urgencia"] as const;
export type Settings = {
  profile: MotionProfile;
  category: typeof categories[number];
  largeText: boolean;
};
export const initial = (): Settings => ({ profile: emptyProfile(), category: "all", largeText: false });

const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (value: string) => Uint8Array.from(atob(value), ch => ch.charCodeAt(0));

export function newKey() {
  return encode(crypto.getRandomValues(new Uint8Array(32)));
}

export function openKey(code: string) {
  const bytes = decode(code.trim());
  if (bytes.length !== 32 || encode(bytes) !== code.trim()) throw Error("key");
  return crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
}

function context(uid: string, revision: number, iv: Uint8Array<ArrayBuffer>) {
  if (!uid || !Number.isSafeInteger(revision) || revision < 1) throw Error("revision");
  const additionalData = new TextEncoder().encode(JSON.stringify(["saifen", 1, uid, revision]));
  return { name: "AES-GCM", iv, additionalData };
}

// Fixed layout. There is no slot for recorder timestamps, coordinates, names or samples.
export async function seal(key: CryptoKey, uid: string, revision: number, settings: Settings) {
  const { still, moving } = readProfile(JSON.stringify(settings.profile));
  const index = categories.indexOf(settings.category);
  if (index < 0 || typeof settings.largeText !== "boolean") throw Error("settings");
  const bytes = Uint8Array.of(1, index, Number(settings.largeText), ...still.flat(), ...moving.flat());
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(context(uid, revision, iv), key, bytes);
  return encode(Uint8Array.of(...iv, ...new Uint8Array(encrypted)));
}

export async function unseal(key: CryptoKey, uid: string, revision: number, cipher: string): Promise<Settings> {
  if (!/^[A-Za-z0-9+/]{308}$/.test(cipher)) throw Error("format");
  const data = decode(cipher);
  const clear = await crypto.subtle.decrypt(context(uid, revision, data.slice(0, 12)), key, data.slice(12));
  const [version, index, size, ...bins] = new Uint8Array(clear);
  if (version !== 1 || !categories[index] || size > 1 || bins.length !== 200) throw Error("settings");
  const rows = (start: number) => Array.from({ length: 5 }, (_, i) => bins.slice(start + 20*i, start + 20*i + 20));
  const profile = readProfile(JSON.stringify({ version, still: rows(0), moving: rows(100) }));
  return { profile, category: categories[index], largeText: Boolean(size) };
}
