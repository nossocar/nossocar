// Liga o relógio ao Supabase. O que está no ar é este código: a função publicada importa relogio/index.ts de um commit deste repositório.
// CHAVE_RELOGIO é uma chave do GitHub que só liga e desliga rotinas dos repositórios do NossoCAR. Fica guardada no Supabase e nunca é mostrada.
import { atende } from "./relogio.mjs";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const CHAVE = (() => { try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!).default; } catch { return null; } })() ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CAB = { apikey: CHAVE, "content-type": "application/json", ...(CHAVE.startsWith("ey") ? { authorization: `Bearer ${CHAVE}` } : {}) };
const rpc = async (nome: string, corpo: unknown) => {
  const r = await fetch(`${URL_}/rest/v1/rpc/${nome}`, { method: "POST", headers: CAB, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(`banco fora do ar (${r.status})`);
  return r.status === 204 ? null : r.json();
};

Deno.serve((req) => atende(req, {
  chave: (Deno.env.get("CHAVE_RELOGIO") ?? Deno.env.get("relogio-nossocar"))?.trim(),      // guardada com o nome que tem no GitHub
  usa: (bilhete: string) => rpc("relogio_usa", { bilhete_: bilhete }),
  anota: (bilhete: string, resultado: unknown) => rpc("relogio_anota", { bilhete_: bilhete, resultado_: resultado }),
  pede: (url: string, o: RequestInit) => fetch(url, { ...o, signal: AbortSignal.timeout(20_000) }),
  espera: (ms: number) => new Promise((ok) => setTimeout(ok, ms)),
}));
