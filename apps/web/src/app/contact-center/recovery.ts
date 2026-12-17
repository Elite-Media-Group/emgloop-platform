import type { Input } from "./domain";
export type Draft = {
  outbound?: string;
  pending?: Record<number, string>;
  locked?: number[];
  key: string;
  caller: string;
  started: number;
  ended?: number;
  updated: number;
  values: Input;
  answers: Input;
  details: Input;
  flag: boolean;
  page: number;
  questions: string[];
  contact?: string;
  rev?: number;
};
const name = "loop.agent.intake.v1";
const ttl = 12 * 60 * 60 * 1000;
export function clearDraft() {
  try {
    sessionStorage.removeItem(name);
  } catch {}
}
async function cipher(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    Uint8Array.from(atob(secret), (c) => c.charCodeAt(0)),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}
export async function backup(
  secret: string,
  draft: Draft,
  current: () => boolean,
) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const buffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await cipher(secret),
    new TextEncoder().encode(JSON.stringify(draft)),
  );
  if (current())
    sessionStorage.setItem(
      name,
      JSON.stringify({ iv: [...iv], data: [...new Uint8Array(buffer)] }),
    );
}
export async function recover(secret: string): Promise<Draft | null> {
  const raw = sessionStorage.getItem(name);
  if (!raw) return null;
  const { iv, data } = JSON.parse(raw);
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: new Uint8Array(iv) },
    await cipher(secret),
    new Uint8Array(data),
  );
  const d = JSON.parse(new TextDecoder().decode(bytes)) as Draft;
  if (Date.now() - d.updated > ttl) {
    clearDraft();
    return null;
  }
  return d;
}
