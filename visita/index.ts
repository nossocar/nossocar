// Liga o contador de visitas ao Supabase. O que está no ar é este código: a função publicada importa visita/index.ts de um commit deste repositório.
import { criar } from "./visita.mjs";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const CHAVE = (() => { try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!).default; } catch { return null; } })() ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CAB = { apikey: CHAVE, "content-type": "application/json", ...(CHAVE.startsWith("ey") ? { authorization: `Bearer ${CHAVE}` } : {}) };

Deno.serve(criar({
  conta: async (l: unknown) => { const r = await fetch(`${URL_}/rest/v1/rpc/visita_conta`, { method: "POST", headers: CAB, body: JSON.stringify(l) }); if (!r.ok) throw new Error(`banco fora do ar (${r.status}): ${(await r.text()).slice(0, 120)}`); },
  erro: (e: unknown) => console.error(e),
}));
