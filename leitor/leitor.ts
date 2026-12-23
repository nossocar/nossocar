// O leitor do NossoCAR: roda em São Paulo e faz, no serviço público do Sicar, só quatro tipos de pedido, todos montados aqui dentro.
//   total     quantos imóveis o estado tem agora
//   mudancas  os imóveis com data de atualização (ou de criação) a partir de um dia
//   repasso   a lista sem desenhos, uma página por vez: devolve só o que difere do que o NossoCAR já tem
//   imoveis   alguns imóveis pelo código, com desenho
// Quem pode pedir: apenas a rotina do repositório nossocar/nossocar, provada pela assinatura do GitHub. Não há senha guardada.
import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { abrir, pede, type Canal, type Raizes } from "./tls.ts";

export const HOST = "geoserver.car.gov.br";
const CAMINHO = "/geoserver/sicar/ows";
const AGENTE = "NossoCAR/1.0 (projeto aberto, consulta de dados publicos; github.com/nossocar)";
const UFS = new Set("AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" "));
const LISTA = "cod_imovel,status_imovel,dat_criacao,area,condicao,uf,municipio,cod_municipio_ibge,m_fiscal,tipo_imovel";
const CODIGO = /^[A-Z]{2}-\d{7}-[0-9A-F]{32}$/, DIA = /^\d{4}-\d{2}-\d{2}$/;
const TETO_MES = 1_500_000_000;      // bytes entregues por mês
const PAUSA = 1200;                  // ms entre um pedido e outro ao Sicar
export const PAGINA = 10000;

const DONO = "372408731", REPOSITORIO = "1507705875";     // números do GitHub: não mudam se alguém tomar um nome parecido
const EMISSOR = "https://token.actions.githubusercontent.com", AUDIENCIA = "nossocar-leitor";

export interface Ambiente {
  canal(): Promise<Canal>;
  raizes: Raizes;
  chaves(): Promise<(JsonWebKey & { kid?: string })[]>;
  situacao(): Promise<{ enviados_mes: number; recusa: string | null; ha_ms: number | null }>;
  registra(linha: Record<string, unknown>): Promise<void>;
  espera(ms: number): Promise<void>;
  agora(): number;
}

class Recusa extends Error {
  codigo: number;
  constructor(codigo: number, m: string) { super(m); this.codigo = codigo; }
}

export async function identidade(autorizacao: string | null, amb: Ambiente) {
  const p = (/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(autorizacao ?? "")?.[1] ?? "").split(".");
  if (p.length !== 3) throw new Recusa(401, "pedido sem assinatura");
  const parte = (i: number) => Buffer.from(p[i], "base64url");
  let cab, c;
  try { cab = JSON.parse(parte(0).toString()); c = JSON.parse(parte(1).toString()); } catch { throw new Recusa(401, "assinatura ilegível"); }
  const jwk = cab.alg === "RS256" ? (await amb.chaves()).find((k) => k.kid === cab.kid && k.kty === "RSA") : undefined;
  if (!jwk) throw new Recusa(401, "assinatura de origem desconhecida");
  const alg = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
  const chave = await crypto.subtle.importKey("jwk", { kty: "RSA", n: jwk.n, e: jwk.e }, alg, false, ["verify"]);
  if (!await crypto.subtle.verify(alg, chave, new Uint8Array(parte(2)), new TextEncoder().encode(p[0] + "." + p[1]))) throw new Recusa(401, "assinatura inválida");
  const s = amb.agora() / 1000;
  if (c.iss !== EMISSOR || c.aud !== AUDIENCIA || !(c.exp > s) || !(c.iat < s + 60)) throw new Recusa(401, "assinatura vencida ou de outro uso");
  if (c.repository_owner_id !== DONO || c.repository_id !== REPOSITORIO || c.ref !== "refs/heads/main") throw new Recusa(403, "só a rotina do NossoCAR pode pedir");
  return `${c.repository}/actions/runs/${c.run_id}`;
}

/** Seis bytes que resumem o que o Sicar informa de um imóvel, sem o desenho. Igual em nossocar/mudancas.py. */
export function resumo(p: Record<string, unknown>) {
  const n = (v: unknown) => v === null || v === undefined ? "" : String(Math.floor(Number(v) * 10000 + 0.5));
  const t = [p.cod_imovel, p.status_imovel, p.condicao, p.tipo_imovel, n(p.area), n(p.m_fiscal), p.dat_criacao].map((v) => v ?? "").join("|");
  return createHash("sha256").update(t).digest().readUIntBE(0, 6);
}

function monta(q: Record<string, unknown>) {
  const uf = String(q.uf ?? "");
  if (!UFS.has(uf)) throw new Recusa(400, "estado desconhecido");
  const apos = q.apos ? String(q.apos) : "";
  if (apos && !CODIGO.test(apos)) throw new Recusa(400, "código fora do padrão");
  const depois = apos ? `cod_imovel > '${apos}'` : "";
  const w: Record<string, string> = { service: "WFS", version: "2.0.0", request: "GetFeature", outputFormat: "application/json", srsName: "EPSG:4674",
    typeNames: `sicar:sicar_imoveis_${uf.toLowerCase()}` };
  if (q.pedido === "total") return { ...w, count: "1", propertyName: "cod_imovel" };
  if (q.pedido === "repasso") return { ...w, count: String(PAGINA), propertyName: LISTA, sortBy: "cod_imovel", ...(depois ? { cql_filter: depois } : {}) };
  if (q.pedido === "mudancas") {
    if ((q.campo !== "data_atualizacao" && q.campo !== "dat_criacao") || !DIA.test(String(q.desde))) throw new Recusa(400, "período fora do padrão");
    const n = Math.min(Math.max(Number(q.n) || 1000, 1), 2000);
    return { ...w, count: String(n), sortBy: "cod_imovel", cql_filter: `${q.campo} >= '${q.desde}'` + (depois ? ` AND ${depois}` : "") };
  }
  if (q.pedido === "imoveis") {
    const c = Array.isArray(q.codigos) ? q.codigos.map(String) : [];
    if (!c.length || c.length > 200 || !c.every((x) => CODIGO.test(x))) throw new Recusa(400, "lista de códigos fora do padrão");
    return { ...w, count: String(c.length + 50), sortBy: "cod_imovel", cql_filter: `cod_imovel IN (${c.map((x) => `'${x}'`).join(",")})` };
  }
  throw new Recusa(400, "pedido desconhecido");
}

/** Nada fica pendurado: se o Sicar não responder no prazo, o pedido termina com erro e a rotina tenta depois. */
function prazo<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, nao) => { t = setTimeout(() => nao(new Error("o Sicar não respondeu no prazo")), ms); })]).finally(() => clearTimeout(t));
}

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

export async function atende(req: Request, amb: Ambiente): Promise<Response> {
  let linha: Record<string, unknown> | null = null;
  const t = amb.agora();
  try {
    if (req.method !== "POST") throw new Recusa(405, "use POST");
    const execucao = await identidade(req.headers.get("authorization"), amb);
    const q = await req.json().catch(() => { throw new Recusa(400, "pedido ilegível"); });
    const w = monta(q);
    const s = await amb.situacao();
    if (s.recusa) throw new Recusa(503, `o Sicar pediu para parar em ${s.recusa}; o leitor espera 24 horas`);
    if (s.enviados_mes > TETO_MES) throw new Recusa(503, "o teto do mês acabou");
    if (s.ha_ms !== null && s.ha_ms < PAUSA) await amb.espera(PAUSA - s.ha_ms);

    linha = { execucao, pedido: q.pedido, uf: q.uf, detalhe: { campo: q.campo, desde: q.desde, apos: q.apos, codigos: q.codigos?.length } };
    const r = await prazo(pede(await prazo(amb.canal(), 20_000), HOST, CAMINHO, AGENTE, amb.raizes, new URLSearchParams(w as Record<string, string>).toString()), 110_000);
    linha.http = r.http;
    linha.recebidos = r.corpo.length;
    const eJson = /^content-type:\s*application\/json/im.test(r.cabecalho);
    if (r.http !== 200 || !eJson) {
      const trecho = (r.gzip ? await abrir(r.corpo) : r.corpo).toString("utf8").slice(0, 300);
      if (trecho.includes("Acesso negado")) linha.http = 403;
      linha.erro = trecho;
      return json({ erro: "o Sicar não entregou os dados", http: linha.http, trecho }, 502);
    }
    if (q.pedido === "mudancas" || q.pedido === "imoveis") {       // segue como veio, para a impressão digital valer do começo ao fim
      linha.enviados = r.corpo.length;
      return new Response(new Uint8Array(r.corpo), { headers: { "content-type": "application/octet-stream", "x-comprimido": r.gzip ? "gzip" : "nao", "cache-control": "no-store" } });
    }
    const bruto = r.gzip ? await abrir(r.corpo) : r.corpo, j = JSON.parse(bruto.toString("utf8"));
    const itens: { properties: Record<string, unknown> }[] = j.features;
    linha.registros = itens.length;
    let saida: Record<string, unknown>;
    if (q.pedido === "total") saida = { total: j.numberMatched ?? j.totalFeatures };
    else {
      const e = Buffer.from(String(q.esperados ?? ""), "base64"), espera = new Map<number, number>(), novos = [];
      for (let i = 0; i + 6 <= e.length; i += 6) espera.set(e.readUIntBE(i, 6), i / 6);
      const faltam = new Set(espera.values());
      for (const f of itens) {
        const i = espera.get(resumo(f.properties));
        if (i === undefined) novos.push(f.properties); else faltam.delete(i);
      }
      saida = { n: itens.length, ultimo: itens.at(-1)?.properties.cod_imovel ?? null, sha256: createHash("sha256").update(bruto).digest("hex"), novos, faltam: [...faltam] };
    }
    const corpo = JSON.stringify(saida);
    linha.enviados = Buffer.byteLength(corpo);
    return new Response(corpo, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof Recusa) return json({ erro: e.message }, e.codigo);
    const m = String((e as Error)?.message ?? e).slice(0, 300);
    if (linha) linha.erro = m;
    return json({ erro: m }, 502);
  } finally {
    if (linha) await amb.registra({ ...linha, ms: amb.agora() - t }).catch(() => {});
  }
}
