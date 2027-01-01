// O leitor do NossoCAR: roda em São Paulo e faz, nos serviços públicos de mapa, só estes tipos de pedido, todos montados aqui dentro.
// No serviço de imóveis do Sicar:
//   total     quantos imóveis o estado tem agora
//   mudancas  os imóveis com data de atualização (ou de criação) a partir de um dia
//   repasso   a lista sem desenhos, uma página por vez: devolve só o que difere do que o NossoCAR já tem
//   imoveis   alguns imóveis pelo código, com desenho
//   versoes   os envios anteriores de um estado, com desenho, uma página por vez: copiados uma vez só, para ninguém mais precisar perguntar
// Na Consulta Pública do CAR, que o governo recarrega de tempos em tempos:
//   carga     quando foi a última recarga: sem recarga nova, não há o que ler de novo
//   cruzados  os imóveis em que o Sicar achou terra indígena, unidade de conservação, quilombo, embargo ou terra da União
//   recompor  quanta área de preservação permanente cada imóvel tem a recompor
//   declarado quanta reserva legal e quanta APP cada imóvel declarou, sem desenho, somado por camada
//   areas     os mapas de referência: terras indígenas e unidades de conservação (e os territórios quilombolas, do IBGE)
// Quem pode pedir: apenas a rotina do repositório nossocar/nossocar, provada pela assinatura do GitHub. Não há senha guardada.
import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { emManutencao } from "./manutencao.mjs";
import { abrir, fecha, pede, type Canal, type Raizes } from "./tls.ts";
import { CAMADAS, envios } from "../verde/verde.mjs";

export const HOST = "geoserver.car.gov.br";
const CAMINHO = "/geoserver/sicar/ows";
const AGENTE = "NossoCAR/1.0 (projeto aberto, consulta de dados publicos; github.com/nossocar)";
const UFS = new Set("AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" "));
const LISTA = "cod_imovel,status_imovel,dat_criacao,area,condicao,uf,municipio,cod_municipio_ibge,m_fiscal,tipo_imovel";
const CODIGO = /^[A-Z]{2}-\d{7}-[0-9A-F]{32}$/, DIA = /^\d{4}-\d{2}-\d{2}$/;
const TETO_MES = 1_500_000_000;      // bytes entregues por mês
const TETO_COPIA = 3_500_000_000;    // o mesmo, para as cópias do país inteiro, que são feitas uma vez só
const PAUSA = 1200;                  // ms entre um pedido e outro ao Sicar
export const PAGINA = 10000;
const CONSULTA = "https://consulta.car.gov.br", IBGE = "https://geoservicos.ibge.gov.br/geoserver/ows";
const IMOVEIS = new Set(["iru", "ast", "pct"]);
const RECOMPOR = new Set("rio_ate_10 rio_10_a_50 rio_50_a_200 rio_200_a_600 rio_acima_600 nascente_olho_dagua lago_natural vereda".split(" "));
const CRUZA = ["area_indigena", "unidade_conservacao", "quilombo", "area_embargada", "terras_da_uniao"].map((x) => "sobreposicao_" + x);
const MAPAS: Record<string, [string, string, string]> = { terra_indigena: [CONSULTA + "/geoserver/consulta_publica/wfs", "consulta_publica:terra_indigena", "codigo"],
  unidade_conservacao: [CONSULTA + "/geoserver/consulta_publica/wfs", "consulta_publica:unidade_conservacao", "nome,municipio"],
  quilombo: [IBGE, "CGMAT:qg_2022_620_territorioquilombola__v02", "cd_tq,nm_tq"] };

const DONO = "372408731", REPOSITORIO = "1507705875";     // números do GitHub: não mudam se alguém tomar um nome parecido
const EMISSOR = "https://token.actions.githubusercontent.com", AUDIENCIA = "nossocar-leitor";

export interface Ambiente {
  canal(): Promise<Canal>;
  busca(url: string, agente: string): Promise<{ http: number; tipo: string; corpo: Buffer; destino?: string }>;      // serviços com criptografia comum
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

/** Confere a assinatura do GitHub. Sem `nome`, vale só para o repositório principal; com ele, para outro repositório da mesma organização. */
export async function identidade(autorizacao: string | null, amb: Pick<Ambiente, "chaves" | "agora">, nome?: string) {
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
  if (c.repository_owner_id !== DONO || (nome ? c.repository !== nome : c.repository_id !== REPOSITORIO) || c.ref !== "refs/heads/main") throw new Recusa(403, "só a rotina do NossoCAR pode pedir");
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
  if (q.pedido === "versoes") {
    const n = q.so_total ? 1 : Math.min(Math.max(Number(q.n) || 2000, 100), 5000);
    return { ...w, typeNames: `sicar:sicar_imoveis_historico_${uf.toLowerCase()}`, count: String(n), ...(q.so_total ? { propertyName: "cod_imovel" } : { sortBy: "cod_imovel" }), ...(depois ? { cql_filter: depois } : {}) };
  }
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

/** Pedidos da Consulta Pública. Devolve o endereço e como resumir a resposta; sem resumo, ela segue como veio. */
function montaConsulta(q: Record<string, unknown>): { url: string; resume?: (j: any) => Record<string, unknown> } | null {
  const camada = String(q.camada ?? ""), apos = q.apos ? String(q.apos) : "";
  if (apos && !CODIGO.test(apos)) throw new Recusa(400, "código fora do padrão");
  const wfs = (base: string, p: Record<string, string>) => base + "?" + new URLSearchParams({ service: "WFS", version: "2.0.0", request: "GetFeature", outputFormat: "application/json", ...p });
  const publica = (tipo: string, campos: string, filtro: string, n = PAGINA) => wfs(CONSULTA + "/geoserver/consulta_publica/wfs", { typeNames: "consulta_publica:" + tipo, propertyName: campos,
    count: String(n), sortBy: "cod_imovel", ...(filtro ? { cql_filter: filtro } : {}) });
  const m2 = (v: unknown) => Math.floor((Number(v) || 0) * 10000 + 0.5);
  if (q.pedido === "carga") return { url: CONSULTA + "/api/batchJob/getLastEndTime" };
  if (q.pedido === "cruzados") {
    if (!IMOVEIS.has(camada)) throw new Recusa(400, "camada desconhecida");
    const algum = `(${CRUZA.map((c) => c + " > 0").join(" OR ")})`;
    return { url: publica(camada, "cod_imovel," + CRUZA.join(","), apos ? `cod_imovel > '${apos}' AND ${algum}` : algum),
      resume: (j) => ({ total: j.numberMatched, n: j.features.length, ultimo: j.features.at(-1)?.properties.cod_imovel ?? null,
        itens: j.features.map((f: any) => [f.properties.cod_imovel, ...CRUZA.map((c) => m2(f.properties[c]))].join(";")) }) };
  }
  if (q.pedido === "recompor" || q.pedido === "declarado") {
    if (!(q.pedido === "recompor" ? RECOMPOR.has(camada) : CAMADAS.includes(camada))) throw new Recusa(400, "camada desconhecida");
    const tipo = q.pedido === "recompor" ? "app_escadinha_" + camada : camada;
    if (q.so_total) return { url: publica(tipo, "cod_imovel", "", 1), resume: (j) => ({ total: j.numberMatched, n: 0 }) };
    return { url: publica(tipo, "cod_imovel,nu_area_imovel", apos ? `cod_imovel > '${apos}'` : ""),
      resume: (j) => {                              // um imóvel tem vários trechos: a página cheia pode cortar o último no meio, e ele fica para a próxima
        const cheia = j.features.length === PAGINA, corte = cheia ? j.features.at(-1).properties.cod_imovel : null, soma = new Map<string, number>();
        let n = 0;
        for (const f of j.features) {
          const c = f.properties.cod_imovel;
          if (c === corte) break;
          soma.set(c, (soma.get(c) ?? 0) + (Number(f.properties.nu_area_imovel) || 0));
          n++;
        }
        if (cheia && !n) throw new Error("um imóvel só encheu a página inteira");
        const cods = [...soma.keys()];
        return { total: j.numberMatched, n, cheia, ultimo: cods.at(-1) ?? null, itens: cods.map((c) => c + ";" + m2(soma.get(c))) };
      } };
  }
  if (q.pedido === "areas") {
    const m = Object.hasOwn(MAPAS, camada) ? MAPAS[camada] : null, inicio = Number(q.inicio ?? 0), n = Number(q.n ?? 10);
    if (!m || !Number.isInteger(inicio) || inicio < 0 || !(n >= 1 && n <= 1000)) throw new Recusa(400, "mapa fora do padrão");
    return { url: wfs(m[0], { typeNames: m[1], srsName: "EPSG:4674", startIndex: String(inicio), count: String(n), sortBy: m[2] }) };
  }
  return null;
}

/** Nada fica pendurado: se o Sicar não responder no prazo, o pedido termina com erro e a rotina tenta depois. */
function prazo<T>(p: Promise<T>, ms: number): Promise<T> {
  let t: ReturnType<typeof setTimeout>;
  return Promise.race([p, new Promise<never>((_, nao) => { t = setTimeout(() => nao(new Error("o Sicar não respondeu no prazo")), ms); })]).finally(() => clearTimeout(t));
}

const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

/** Em manutenção, a rotina para na primeira pergunta e volta depois. O registro guarda o motivo, sem contar como recusa. */
async function manutencao(amb: Ambiente, linha: Record<string, unknown>, http: number, destino: string | undefined, texto: string): Promise<Response | null> {
  const m = await emManutencao({ http, destino, texto }, async (u: string) => (await prazo(amb.busca(u, AGENTE), 20_000)).corpo.toString("utf8"));
  if (!m) return null;
  linha.http = 503;
  linha.erro = "Sicar em manutenção" + (m.ate ? `, volta prevista para ${m.ate}` : "");
  return json({ erro: "o Sicar está em manutenção", manutencao: m }, 503);
}

export async function atende(req: Request, amb: Ambiente): Promise<Response> {
  let linha: Record<string, unknown> | null = null;
  const t = amb.agora();
  try {
    if (req.method !== "POST") throw new Recusa(405, "use POST");
    const execucao = await identidade(req.headers.get("authorization"), amb);
    const q = await req.json().catch(() => { throw new Recusa(400, "pedido ilegível"); });
    const consulta = montaConsulta(q), w = consulta ? null : monta(q);
    const s = await amb.situacao();
    if (s.recusa) throw new Recusa(503, `o Sicar pediu para parar em ${s.recusa}; o leitor espera 24 horas`);
    if (s.enviados_mes > (q.pedido === "versoes" || q.pedido === "declarado" ? TETO_COPIA : TETO_MES)) throw new Recusa(503, "o teto do mês acabou");
    if (s.ha_ms !== null && s.ha_ms < PAUSA) await amb.espera(PAUSA - s.ha_ms);

    linha = { execucao, pedido: q.pedido, uf: q.uf, detalhe: { campo: q.campo, desde: q.desde, apos: q.apos, codigos: q.codigos?.length, camada: q.camada, inicio: q.inicio } };
    if (consulta) {
      const r = await prazo(amb.busca(consulta.url, AGENTE), 110_000);
      linha.http = r.http;
      linha.recebidos = r.corpo.length;
      const carga = q.pedido === "carga";
      if (r.http !== 200 || !(carga ? /^"?\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/.test(r.corpo.toString("latin1")) : /^application\/json/i.test(r.tipo))) {
        const fora = await manutencao(amb, linha, r.http, r.destino, r.corpo.toString("utf8"));
        if (fora) return fora;
        const trecho = r.corpo.toString("utf8").slice(0, 300);
        linha.erro = trecho;
        return json({ erro: "a Consulta Pública não entregou os dados", http: r.http, trecho }, 502);
      }
      let corpo: Uint8Array;
      if (carga) corpo = Buffer.from(JSON.stringify({ carga: r.corpo.toString("latin1").replace(/"/g, "").trim().slice(0, 19).replace("T", " ") }));
      else if (consulta.resume) {
        const x = consulta.resume(JSON.parse(r.corpo.toString("utf8")));
        linha.registros = x.n;
        corpo = Buffer.from(JSON.stringify({ ...x, sha256: createHash("sha256").update(r.corpo).digest("hex") }));
      } else corpo = r.corpo;
      const curto = corpo.length < 2000 ? null : await fecha(corpo);
      linha.enviados = (curto ?? corpo).length;
      return new Response(new Uint8Array(curto ?? corpo), { headers: { "content-type": "application/octet-stream", "x-comprimido": curto ? "gzip" : "nao", "cache-control": "no-store" } });
    }
    const r = await prazo(pede(await prazo(amb.canal(), 20_000), HOST, CAMINHO, AGENTE, amb.raizes, new URLSearchParams(w as unknown as Record<string, string>).toString()), 110_000);
    linha.http = r.http;
    linha.recebidos = r.corpo.length;
    const eJson = /^content-type:\s*application\/json/im.test(r.cabecalho);
    if (r.http !== 200 || !eJson) {
      const texto = (r.gzip ? await abrir(r.corpo) : r.corpo).toString("utf8"), fora = await manutencao(amb, linha, r.http, /^location:\s*(\S+)/im.exec(r.cabecalho)?.[1], texto);
      if (fora) return fora;
      const trecho = texto.slice(0, 300);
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
    if (q.pedido === "total" || q.so_total) saida = { total: j.numberMatched ?? j.totalFeatures };
    else if (q.pedido === "versoes") {
      const corpo = await fecha(Buffer.from(JSON.stringify({ ...envios(j, Number((w as Record<string, string>).count)), sha256: createHash("sha256").update(bruto).digest("hex") })));
      linha.enviados = corpo.length;
      return new Response(new Uint8Array(corpo), { headers: { "content-type": "application/octet-stream", "x-comprimido": "gzip", "cache-control": "no-store" } });
    }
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
    // Sem registro não há leitura: é pelo registro que o leitor sabe esperar, parar depois de uma recusa e respeitar o teto do mês.
    if (linha) try { await amb.registra({ ...linha, ms: amb.agora() - t }); } catch (e) { return json({ erro: "o registro falhou: " + String((e as Error)?.message ?? e).slice(0, 200) }, 503); }
  }
}
