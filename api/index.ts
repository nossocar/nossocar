// Liga a API ao Supabase. O que está no ar é este código: a função publicada importa api/index.ts de um commit deste repositório.
import "../web/nucleo.js";
import "../web/credito.js";
import "../web/resposta.js";
import "../web/lugar.js";
import "../web/formatos.js";
import { criar } from "./api.mjs";

const G = globalThis as any, SITE = "https://nossocar.github.io/", URL_ = Deno.env.get("SUPABASE_URL")!;
const CHAVE = (() => { try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!).default; } catch { return null; } })() ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CAB = { apikey: CHAVE, "content-type": "application/json", ...(CHAVE.startsWith("ey") ? { authorization: `Bearer ${CHAVE}` } : {}) };
const rpc = async (nome: string, corpo: unknown) => { const r = await fetch(`${URL_}/rest/v1/rpc/${nome}`, { method: "POST", headers: CAB, body: JSON.stringify(corpo) }); if (!r.ok) throw new Error(`contador fora do ar (${r.status})`); return r.json(); };
let marca: { em: number; v: Promise<string | null> } | null = null;       // a chave da marca de origem fica na memória; se a base não responder, tenta de novo em um minuto
let gasto: { em: number; v: { mes: number; dia: number } } | null = null;
const sal = crypto.randomUUID();       // muda a cada vez que a função acorda: o endereço de quem pede não é guardado nem dá para refazer. O primeiro cabeçalho é posto pela rede e não pela pessoa, que assim não troca de endereço para fugir do limite

Deno.serve(criar({ N: G.Nucleo, C: G.Credito, R: G.Resposta, L: G.Lugar, F: G.Formatos }, {
  site: SITE, agora: () => Date.now(),
  async busca(caminho: string) {
    const r = await fetch(SITE + caminho, { headers: { "user-agent": "NossoCAR-API/1.0" } });
    if (!r.ok) { await r.body?.cancel(); throw new Error(`${caminho}: ${r.status}`); }
    return caminho.split("?")[0].endsWith(".gz") ? await new Response(r.body!.pipeThrough(new DecompressionStream("gzip"))).text() : await r.text();
  },
  quem: async (req: Request) => { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sal + (req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0]))); return btoa(String.fromCharCode(...new Uint8Array(h).slice(0, 9))); },
  gasto: async () => { if (!gasto || Date.now() - gasto.em > 60_000) gasto = { em: Date.now(), v: await rpc("uso_da_api_v2", { bytes_: 0, pedidos_: 0 }) }; return gasto.v; },
  chave: async () => {
    if (!marca || (!(await marca.v) && Date.now() - marca.em > 60_000)) marca = { em: Date.now(), v: rpc("chave_da_marca", {}).then((v) => typeof v === "string" && v.length >= 32 ? v : null).catch((e) => { console.error(e); return null; }) };
    return await marca.v;
  },
  conta: (n: number) => { const p = rpc("uso_da_api_v2", { bytes_: n, pedidos_: 1 }).then((v) => { gasto = { em: Date.now(), v }; }).catch((e) => console.error(e)); G.EdgeRuntime?.waitUntil?.(p); },
  erro: (e: unknown) => console.error(e),
}));
