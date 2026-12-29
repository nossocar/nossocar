// Liga o serviço de reserva legal e APP ao Supabase. O que está no ar é este código: a função publicada importa verde/index.ts de um commit deste repositório.
import { Buffer } from "node:buffer";
import { rootCertificates } from "node:tls";
import { HOST, identidade } from "../leitor/leitor.ts";
import { AVISO } from "../leitor/manutencao.mjs";
import { abrir, lista, pede } from "../leitor/tls.ts";
import { criar } from "./verde.mjs";

const URL_ = Deno.env.get("SUPABASE_URL")!, AGENTE = "NossoCAR/1.0 (projeto aberto, consulta de dados publicos; github.com/nossocar)";
const CHAVE = (() => { try { return JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")!).default; } catch { return null; } })() ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CAB = { apikey: CHAVE, "content-type": "application/json", ...(CHAVE.startsWith("ey") ? { authorization: `Bearer ${CHAVE}` } : {}) };
const banco = async (caminho: string, corpo: unknown) => {
  const r = await fetch(`${URL_}/rest/v1/${caminho}`, { method: "POST", headers: CAB, body: JSON.stringify(corpo) }), t = await r.text();
  if (!r.ok) throw new Error(`banco fora do ar (${r.status}): ${t.slice(0, 120)}`);
  return t ? JSON.parse(t) : null;
};
const sal = crypto.randomUUID();       // muda a cada vez que a função acorda: o endereço de quem pede não é guardado nem dá para refazer. O primeiro cabeçalho é posto pela rede e não pela pessoa, que assim não troca de endereço para fugir do limite
let gasto: { em: number; v: { visitas: number; projeto: number } } | null = null, chaves: { em: number; k: JsonWebKey[] } | null = null;
const chavesDoGitHub = async () => {
  if (!chaves || Date.now() - chaves.em > 3600_000) chaves = { em: Date.now(), k: (await (await fetch("https://token.actions.githubusercontent.com/.well-known/jwks")).json()).keys };
  return chaves.k;
};

let raizes: ReturnType<typeof lista> | null = null;
Deno.serve(criar({
  agora: () => Date.now(),
  espera: (ms: number) => new Promise((ok) => setTimeout(ok, ms)),
  async busca(url: string, corpo?: string) {
    const r = await fetch(url, { method: corpo ? "POST" : "GET", redirect: "manual", signal: AbortSignal.timeout(corpo && corpo.length > 6000 ? 90_000 : 20_000), body: corpo,
      headers: { "user-agent": AGENTE, accept: url === AVISO ? "text/html" : "application/json", ...(corpo ? { "content-type": "application/x-www-form-urlencoded" } : {}) } });
    return { http: r.status, tipo: r.headers.get("content-type") ?? "", destino: r.headers.get("location") ?? "", texto: await r.text() };
  },
  /* o servidor das versões antigas só aceita a cifra que o Deno não traz (ver leitor/tls.ts) */
  async geo(caminho: string, corpo: string) {
    const liga = Deno.connect({ hostname: HOST, port: 443 }); let relogio = 0;       // fora do Brasil, o Sicar não responde nem recusa: sem este limite, a espera passa de um minuto
    const c = await Promise.race([liga, new Promise<never>((_, no) => { relogio = setTimeout(() => { liga.then((x) => x.close(), () => {}); no(new Error("sem conexão com o Sicar")); }, 8_000); })]).finally(() => clearTimeout(relogio)), prazo = setTimeout(() => { try { c.close(); } catch { /* já fechada */ } }, 20_000);
    try {
      const r = await pede({ async ler() { const b = new Uint8Array(65536), n = await c.read(b); return n === null ? null : b.subarray(0, n); }, async escrever(b) { for (let i = 0; i < b.length;) i += await c.write(b.subarray(i)); }, fechar() { try { c.close(); } catch { /* já fechada */ } } },
        HOST, caminho, AGENTE, raizes ??= lista(rootCertificates), corpo, 8_000_000), cab = (n: string) => new RegExp(`^${n}:\\s*(.+)$`, "im").exec(r.cabecalho)?.[1].trim() ?? "";
      return { http: r.http, tipo: cab("content-type"), destino: cab("location"), texto: Buffer.from(r.gzip ? await abrir(r.corpo) : r.corpo).toString("utf8") };
    } finally { clearTimeout(prazo); }
  },
  quem: async (req: Request) => { const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(sal + (req.headers.get("cf-connecting-ip") ?? (req.headers.get("x-forwarded-for") ?? "").split(",")[0]))); return btoa(String.fromCharCode(...new Uint8Array(h).slice(0, 9))); },
  identidade: (a: string | null) => identidade(a, { chaves: chavesDoGitHub, agora: () => Date.now() } as any, "nossocar/dados-ambientais"),
  situacao: () => banco("rpc/verde_situacao", {}),
  vez: (ms: number) => banco("rpc/verde_vez", { pausa_: ms }),
  guardado: (cod: string) => banco("rpc/verde_guardado", { cod_: cod }),
  guarda: (cod: string, carga: string, dados: unknown, bytes: number) => banco("rpc/verde_guarda", { cod_: cod, carga_: carga, dados_: dados, bytes_: bytes }),
  registra: (l: unknown) => banco("consultas", l),
  gasto: async () => { if (!gasto || Date.now() - gasto.em > 60_000) gasto = { em: Date.now(), v: await banco("rpc/uso_do_verde", { bytes_: 0, pedidos_: 0 }) }; return gasto.v; },
  conta: (n: number) => { const p = banco("rpc/uso_do_verde", { bytes_: n, pedidos_: 1 }).then((v) => { gasto = { em: Date.now(), v }; }).catch((e) => console.error(e)); (globalThis as any).EdgeRuntime?.waitUntil?.(p); },
  erro: (e: unknown) => console.error(e),
}));
