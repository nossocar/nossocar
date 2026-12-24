// Liga o leitor ao Supabase. O que está no ar é exatamente este código: a função publicada importa leitor/index.ts de um commit deste repositório.
import { Buffer } from "node:buffer";
import { rootCertificates } from "node:tls";
import { atende, HOST } from "./leitor.ts";
import { AVISO } from "./manutencao.mjs";
import { lista } from "./tls.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const CHAVE = (() => { try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!).default; } catch { return null; } })() ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CAB = { apikey: CHAVE, "content-type": "application/json", ...(CHAVE.startsWith("ey") ? { authorization: `Bearer ${CHAVE}` } : {}) };
const banco = async (caminho: string, corpo: unknown) => {
  const r = await fetch(`${URL_}/rest/v1/${caminho}`, { method: "POST", headers: CAB, body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error(`diário fora do ar (${r.status}): ${(await r.text()).slice(0, 120)}`);
  return r;
};
let raizes: ReturnType<typeof lista> | null = null, chaves: { em: number; k: JsonWebKey[] } | null = null;

Deno.serve((req) => atende(req, {
  raizes: raizes ??= lista(rootCertificates),
  async canal() {
    const c = await Deno.connect({ hostname: HOST, port: 443 });
    return {
      async ler() { const b = new Uint8Array(65536), n = await c.read(b); return n === null ? null : b.subarray(0, n); },
      async escrever(b) { for (let i = 0; i < b.length;) i += await c.write(b.subarray(i)); },
      fechar() { try { c.close(); } catch { /* já fechada */ } },
    };
  },
  async busca(url, agente) {
    const r = await fetch(url, { headers: { "user-agent": agente, accept: url === AVISO ? "text/html" : "application/json" }, redirect: "manual" });      // um desvio nunca é seguido: só se olha para onde ele aponta
    return { http: r.status, tipo: r.headers.get("content-type") ?? "", destino: r.headers.get("location") ?? "", corpo: Buffer.from(await r.arrayBuffer()) };
  },
  async chaves() {
    if (!chaves || Date.now() - chaves.em > 3600_000) {
      const r = await fetch("https://token.actions.githubusercontent.com/.well-known/jwks");
      chaves = { em: Date.now(), k: (await r.json()).keys };
    }
    return chaves.k;
  },
  situacao: async () => (await banco("rpc/situacao_do_leitor", {})).json(),
  registra: async (l) => { await (await banco("consultas", l)).body?.cancel(); },
  espera: (ms) => new Promise((ok) => setTimeout(ok, ms)),
  agora: () => Date.now(),
}));
