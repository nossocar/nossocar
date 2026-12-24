// Liga a testemunha ao Supabase. O que está no ar é este código: a função publicada importa testemunha/index.ts de um commit deste repositório.
// Só lê páginas públicas do próprio NossoCAR e só escreve na tabela dos selos. Quem chama é o banco, com um bilhete que vale uma vez (ver relogio/banco.sql).
import { atende } from "./testemunha.mjs";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const CHAVE = (() => { try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!).default; } catch { return null; } })() ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CAB = { apikey: CHAVE, "content-type": "application/json", ...(CHAVE.startsWith("ey") ? { authorization: `Bearer ${CHAVE}` } : {}) };
const rpc = async (nome: string, corpo: unknown) => {
  const r = await fetch(`${URL_}/rest/v1/rpc/${nome}`, { method: "POST", headers: CAB, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(`banco fora do ar (${r.status})`);
  return r.status === 204 ? null : r.json();
};

Deno.serve((req) => atende(req, {
  usa: (bilhete: string) => rpc("relogio_usa", { bilhete_: bilhete }),
  anota: (bilhete: string, resultado: unknown) => rpc("relogio_anota", { bilhete_: bilhete, resultado_: resultado }),
  ultimos: () => rpc("selos_ultimos", {}),
  guarda: (uf: string, seq: number, linha: string, tsr: string | null) => rpc("selos_guarda", { uf_: uf, seq_: seq, linha_: linha, tsr_: tsr }),
  pede: (url: string) => fetch(url, { headers: { "user-agent": "NossoCAR-testemunha" }, cache: "no-store", signal: AbortSignal.timeout(20_000) }),
  espera: (ms: number) => new Promise((ok) => setTimeout(ok, ms)),
}));
