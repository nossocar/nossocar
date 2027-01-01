// Reserva legal e APP de um imóvel, como o dono declarou e o Sicar calculou. Lê a Consulta Pública do CAR, uma pergunta por vez, e guarda a resposta.
//   GET  /verde/CODIGO   um imóvel: da cópia guardada, se ela é da última recarga do Sicar; se não, pergunta agora
//   GET  /verde/historia/CODIGO?desde=AAAA-MM-DD   as versões que o Sicar guarda deste cadastro, com o desenho e o dia de cada envio
//   GET  /verde/situacao se o Sicar está em manutenção agora e quando o governo prevê a volta
//   POST /verde/lote     até 60 imóveis de uma vez, só para a rotina da noite do repositório dados-ambientais, provada pela assinatura do GitHub
// Guarda o imóvel e o dia, nunca quem pediu. Se o Sicar recusar um pedido, para por 24 horas.
import { emManutencao } from "../leitor/manutencao.mjs";
export const RESERVA = { arl_averbada: "Averbada em cartório", arl_aprovada_nao_averbada: "Aprovada e não averbada", arl_proposta: "Proposta" };
export const APP = { app_rio_ate_10: "Rio de até 10 m de largura", app_rio_10_a_50: "Rio de 10 a 50 m", app_rio_50_a_200: "Rio de 50 a 200 m", app_rio_200_a_600: "Rio de 200 a 600 m", app_rio_acima_600: "Rio com mais de 600 m",
  app_nascente_olho_dagua: "Nascente", app_lago_natural: "Lago ou lagoa", app_vereda: "Vereda", app_banhado: "Banhado", app_manguezal: "Manguezal", app_restinga: "Restinga",
  app_reservatorio_artificial_decorrente_barramento: "Represa", app_reservatorio_geracao_energia_ate_24_08_2001: "Represa de usina até 2001",
  app_area_topo_morro: "Topo de morro", app_area_declividade_maior_45: "Encosta com mais de 45°", app_area_altitude_superior_1800: "Acima de 1.800 m de altitude", app_borda_chapada: "Borda de chapada" };
export const CAMADAS = [...Object.keys(RESERVA), ...Object.keys(APP)];
const CONSULTA = "https://consulta.car.gov.br", WFS = CONSULTA + "/geoserver/consulta_publica/wfs";
export const CODIGO = /^[A-Z]{2}-\d{7}-[0-9A-F]{32}$/, LOTE = 60;
const POR_MINUTO = 30, TETO_VISITAS = 700e6, TETO_PROJETO = 3.5e9, TETO_LOTE = 3e9, PAUSA = 1200, FILA = 9000, VALE = 6 * 3600e3, DESCANSO = 10 * 6e4;

export class Erro extends Error { constructor(codigo, m, manutencao) { super(m); this.codigo = codigo; if (manutencao) this.manutencao = manutencao } }
const parado = m => new Erro(503, `O Sicar está em manutenção.${m.ate ? ` A volta está prevista para ${m.ate.slice(8, 10)}/${m.ate.slice(5, 7)}/${m.ate.slice(0, 4)}, às ${+m.ate.slice(11, 13)}h${m.ate.slice(14) === "00" ? "" : m.ate.slice(14)}.` : ""}`, m);

/* O mesmo formato dos contornos da base: anéis separados por espaço, polígonos por "!", 5 casas (cerca de 1 m). Ver codificar em nossocar/geo.py. */
const letra = (v, s) => { v = v < 0 ? -2 * v - 1 : 2 * v; while (v >= 32) { s.push(String.fromCharCode((v % 32 | 32) + 63)); v = Math.floor(v / 32) } s.push(String.fromCharCode(v + 63)) };
export function codificar(pols) {
  return pols.map(pol => pol.map(anel => { const s = []; let px = 0, py = 0, n = 0; for (const [x, y] of anel) { const a = Math.round(x * 1e5), b = Math.round(y * 1e5); if (n && a === px && b === py) continue; letra(b - py, s); letra(a - px, s); px = a; py = b; n++ } return n > 3 ? s.join("") : "" }))
    .filter(p => p[0]).map(p => p.filter(Boolean).join(" ")).join("!");
}
export const pergunta = codigos => new URLSearchParams({ service: "WFS", version: "2.0.0", request: "GetFeature", outputFormat: "application/json", srsName: "EPSG:4326", typeNames: CAMADAS.map(c => `(consulta_publica:${c})`).join(""),
  cql_filter: CAMADAS.map(() => codigos.length === 1 ? `cod_imovel='${codigos[0]}'` : `cod_imovel IN (${codigos.map(c => `'${c}'`).join(",")})`).join(";") });
/* {codigo: {em: dia da versão no Sicar, c: [[camada, m², desenho], …]}}. Um imóvel sem nada declarado fica com a lista vazia: isso também é resposta. */
export function resumir(json, codigos) {
  const r = Object.fromEntries(codigos.map(c => [c, { em: null, c: [] }]));
  for (const f of json.features) {
    const p = f.properties, camada = String(f.id).split(".")[0], alvo = Object.hasOwn(r, p.cod_imovel) ? r[p.cod_imovel] : null; if (!alvo || !CAMADAS.includes(camada) || !f.geometry) continue;
    const g = f.geometry, d = codificar(g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []), dia = String(p.dt_atualizacao || "").slice(0, 10); if (!d) continue;
    const m2 = Math.round((Number(p.nu_area_imovel) || 0) * 1e4), igual = alvo.c.find(x => x[0] === camada); if (igual) { igual[1] += m2; igual[2] += "!" + d } else alvo.c.push([camada, m2, d]); if (/^\d{4}-/.test(dia) && dia > (alvo.em || "")) alvo.em = dia;
  }
  for (const x of Object.values(r)) x.c.sort((a, b) => CAMADAS.indexOf(a[0]) - CAMADAS.indexOf(b[0])); return r;
}

/* As versões anteriores de um cadastro. O Sicar publica uma camada por estado, com uma linha por envio que já foi trocado por outro.
   Não traz a etapa da análise nem o dia de uma suspensão ou de um cancelamento. */
const GEO = "/geoserver/sicar/ows", VERSOES = 80, SEMANA = 7 * 864e5;
export const perguntaHistoria = cod => new URLSearchParams({ service: "WFS", version: "2.0.0", request: "GetFeature", outputFormat: "application/json", srsName: "EPSG:4674", count: String(VERSOES),
  typeNames: `sicar:sicar_imoveis_historico_${cod.slice(0, 2).toLowerCase()}`, cql_filter: `cod_imovel='${cod}'` });
/* [[dia, m², desenho], …], do envio mais antigo para o mais novo. O mesmo dia com o mesmo desenho conta uma vez. */
const EM_BRASILIA = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" });      // um só para todas as linhas: criar um por data custa caro numa página grande
export function versoes(json, cod) {
  const l = [], vistos = new Set(); for (const f of json.features) {
    const p = f.properties, g = f.geometry, dia = /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(p.dat_criacao || "") ? EM_BRASILIA.format(new Date(p.dat_criacao)) : String(p.dat_criacao || "").slice(0, 10); if (p.cod_imovel !== cod || !/^\d{4}-\d{2}-\d{2}$/.test(dia)) continue;
    const d = codificar(g?.type === "Polygon" ? [g.coordinates] : g?.type === "MultiPolygon" ? g.coordinates : []), k = dia + d; if (vistos.has(k)) continue; vistos.add(k); l.push([p.dat_criacao, dia, Math.round((Number(p.area) || 0) * 1e4), d]);
  }
  return l.sort((a, b) => a[0] < b[0] ? -1 : 1).map(x => x.slice(1));
}

/* Uma página da camada de envios anteriores, para a cópia do país inteiro: [[código, [[dia, m², desenho], …]], …]. Desenho vazio é o mesmo do envio de antes.
   A página cheia pode cortar o último imóvel no meio, e ele fica para a próxima. */
export function envios(json, n) {
  const cheia = json.features.length >= n, corte = cheia ? json.features.at(-1).properties.cod_imovel : null, por = new Map(); let linhas = 0;
  for (const f of json.features) { const c = f.properties.cod_imovel; if (c === corte) continue; linhas++; if (!por.has(c)) por.set(c, []); por.get(c).push(f) }
  if (cheia && !linhas) throw new Error("um imóvel só encheu a página inteira");
  const itens = [...por].map(([c, features]) => { const v = versoes({ features }, c); return [c, v.map(([dia, m2, d], i) => [dia, m2, i && d === v[i - 1][2] ? "" : d])] });
  return { total: json.numberMatched ?? json.totalFeatures, n: linhas, cheia, ultimo: itens.at(-1)?.[0] ?? null, itens };
}

export function criar(amb) {
  let carga = null, fora = null; const vezes = new Map(), andando = new Map();
  function freio(quem) { const m = Math.floor(amb.agora() / 6e4), v = vezes.get(quem); if (vezes.size > 5000) vezes.clear(); if (!v || v.m !== m) { vezes.set(quem, { m, n: 1 }); return } if (++v.n > POR_MINUTO) throw new Erro(429, `São no máximo ${POR_MINUTO} pedidos por minuto. Espere um pouco.`) }
  /* Em manutenção, pergunta de novo só a cada dez minutos. */
  const descansa = () => { if (fora && amb.agora() - fora.t < DESCANSO) throw parado(fora.m) };
  async function confereManutencao(r) { const m = await emManutencao(r, async u => (await amb.busca(u)).texto); fora = m && { t: amb.agora(), m }; if (m) throw parado(m) }
  /* quando o Sicar recarregou a Consulta Pública pela última vez: uma cópia de antes disso já não vale */
  async function recarga() {
    if (carga && amb.agora() - carga.t < VALE) return carga.v; descansa(); const r = await amb.busca(CONSULTA + "/api/batchJob/getLastEndTime"), v = r.texto.replace(/"/g, "").trim().slice(0, 10);
    if (r.http !== 200) await confereManutencao(r);
    if (r.http !== 200 || !/^\d{4}-\d{2}-\d{2}$/.test(v)) { if (carga) return carga.v; return null } carga = { t: amb.agora(), v }; return v;
  }
  async function sicar(codigos, linha) {
    descansa(); const s = await amb.situacao(); if (s.recusa) throw new Erro(503, "O Sicar pediu uma pausa. Voltamos a perguntar amanhã."); const espera = await amb.vez(PAUSA); if (espera > FILA) throw new Erro(503, "Muita gente perguntando ao mesmo tempo. Tente de novo em um minuto."); if (espera > 0) await amb.espera(espera);
    const t = amb.agora(); let r; try { r = await amb.busca(WFS, String(pergunta(codigos))) } catch (e) { await amb.registra({ ...linha, http: 0, ms: amb.agora() - t, erro: String(e?.message || e).slice(0, 200) }); throw new Erro(504, "O Sicar não respondeu a tempo.") }
    if (r.http !== 200) try { await confereManutencao(r) } catch (e) { await amb.registra({ ...linha, http: 503, ms: amb.agora() - t, erro: "Sicar em manutenção" }); throw e }
    const certo = r.http === 200 && /json/i.test(r.tipo), l = { ...linha, http: /Acesso negado/i.test(r.texto.slice(0, 2000)) ? 403 : r.http, recebidos: r.texto.length, ms: amb.agora() - t }; if (!certo) { await amb.registra({ ...l, erro: r.texto.slice(0, 200) }); throw new Erro(502, "O Sicar não entregou o desenho agora.") }
    const x = resumir(JSON.parse(r.texto), codigos); return [x, l];
  }
  const gz = async t => new Uint8Array(await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());

  async function um(cod) {
    const c = await recarga().catch(() => null), g = await amb.guardado(cod); if (g && (!c || g.carga >= c)) return { ...g.dados, carga: g.carga };
    try { const [x, l] = await sicar([cod], { pedido: "verde", uf: cod.slice(0, 2) }), dia = c || new Date(amb.agora()).toISOString().slice(0, 10), txt = JSON.stringify(x[cod]); await Promise.all([amb.registra({ ...l, registros: x[cod].c.length, enviados: 0 }), amb.guarda(cod, dia, x[cod], txt.length).catch(e => amb.erro?.(e))]); return { ...x[cod], carga: dia } }
    catch (e) { if (g) return { ...g.dados, carga: g.carga, antigo: true }; throw e }         // antes uma cópia velha, com a data, do que nada
  }
  /* A história só cresce quando o dono envia de novo. desde: o dia do último envio que o site conhece; uma cópia lida depois dele ainda vale.
     Fica na mesma tabela da reserva legal, com "h:" na frente do código. */
  async function passado(cod, desde) {
    const chave = "h:" + cod, g = await amb.guardado(chave), lida = g && Date.parse(g.dados.lida); if (g && (desde ? g.dados.lida.slice(0, 10) > desde : amb.agora() - lida < SEMANA)) return g.dados;
    try {
      descansa(); const s = await amb.situacao(); if (s.recusa) throw new Erro(503, "O Sicar pediu uma pausa. Voltamos a perguntar amanhã."); const espera = await amb.vez(PAUSA); if (espera > FILA) throw new Erro(503, "Muita gente perguntando ao mesmo tempo. Tente de novo em um minuto."); if (espera > 0) await amb.espera(espera);
      const t = amb.agora(), linha = { pedido: "verde", uf: cod.slice(0, 2), detalhe: { historia: true } }; let r; try { r = await amb.geo(GEO, String(perguntaHistoria(cod))) } catch (e) { await amb.registra({ ...linha, http: 0, ms: amb.agora() - t, erro: String(e?.message || e).slice(0, 200) }); throw new Erro(504, "O Sicar não respondeu agora. Tente de novo em um minuto.") }
      if (r.http !== 200) try { await confereManutencao(r) } catch (e) { await amb.registra({ ...linha, http: 503, ms: amb.agora() - t, erro: "Sicar em manutenção" }); throw e }
      const certo = r.http === 200 && /json/i.test(r.tipo), l = { ...linha, http: /Acesso negado/i.test(r.texto.slice(0, 2000)) ? 403 : r.http, recebidos: r.texto.length, ms: amb.agora() - t }; if (!certo) { await amb.registra({ ...l, erro: r.texto.slice(0, 200) }); throw new Erro(502, "O Sicar respondeu algo inesperado. Tente de novo em um minuto.") }
      const v = versoes(JSON.parse(r.texto), cod), dados = { lida: new Date(amb.agora()).toISOString(), v }, txt = JSON.stringify(dados); await Promise.all([amb.registra({ ...l, registros: v.length, enviados: 0 }), txt.length < 4e5 && amb.guarda(chave, g?.carga || new Date(amb.agora()).toISOString().slice(0, 10), dados, txt.length)]); return dados;
    } catch (e) { if (g) return { ...g.dados, antigo: true }; throw e }
  }
  const CAB = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, OPTIONS", "x-robots-tag": "noindex" }, json = (o, s = 200, mais = {}) => new Response(typeof o === "string" ? o : JSON.stringify(o), { status: s, headers: { ...CAB, "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...mais } });

  return async function atende(req) {
    try {
      if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...CAB, "access-control-max-age": "86400" } }); const cam = new URL(req.url).pathname.replace(/^.*?\/verde(?=\/|$)/, "").replace(/\/+$/, "");
      if (req.method === "POST" && cam === "/lote") {
        const execucao = await amb.identidade(req.headers.get("authorization")), q = await req.json().catch(() => ({})), cods = [...new Set(Array.isArray(q.codigos) ? q.codigos.map(String) : [])];
        if (!cods.length || cods.length > LOTE || !cods.every(c => CODIGO.test(c))) throw new Erro(400, `Mande de 1 a ${LOTE} códigos do CAR.`); if ((await amb.gasto()).projeto > TETO_LOTE) throw new Erro(503, "O limite do mês acabou.");
        const [x, l] = await sicar(cods, { pedido: "verde", uf: cods[0].slice(0, 2), execucao, detalhe: { codigos: cods.length } }), b = await gz(JSON.stringify({ carga: await recarga().catch(() => null), imoveis: x })); await amb.registra({ ...l, registros: cods.length, enviados: b.length });
        return new Response(b, { headers: { "content-type": "application/octet-stream", "x-comprimido": "gzip", "cache-control": "no-store" } });
      }
      if (req.method !== "GET") throw new Erro(405, "Use GET."); if (cam === "/situacao") { freio(await amb.quem(req)); carga = null; let m = null; try { await recarga() } catch (e) { m = e?.manutencao || null } return json({ manutencao: m }, 200, { "cache-control": "public, max-age=300" }) }
      const pedido = /^\/historia(\/|$)/.test(cam), desde = pedido && new URL(req.url).searchParams.get("desde"), cod = decodeURIComponent(cam.slice(pedido ? 10 : 1)).trim().toUpperCase(); if (!CODIGO.test(cod)) throw new Erro(400, "Mande o código do CAR: /verde/SC-4209102-0123456789ABCDEF0123456789ABCDEF");
      freio(await amb.quem(req)); const g = await amb.gasto(); if (g.visitas > TETO_VISITAS || g.projeto > TETO_PROJETO) throw new Erro(503, "O limite do mês acabou. O mapa continua mostrando a imagem do próprio Sicar.");
      const nome = (pedido ? "h:" : "") + cod, dia = /^\d{4}-\d{2}-\d{2}$/.test(desde || "") ? desde : null; if (!andando.has(nome)) andando.set(nome, (pedido ? passado(cod, dia) : um(cod)).finally(() => andando.delete(nome))); const t = JSON.stringify(await andando.get(nome)), z = t.length > 1500 && /gzip/.test(req.headers.get("accept-encoding") || "") ? await gz(t) : null; amb.conta((z || t).length);
      return new Response(z || t, { headers: { ...CAB, "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=21600", vary: "accept-encoding", ...(z ? { "content-encoding": "gzip" } : {}) } });
    } catch (e) { const c = e instanceof Erro || e?.codigo ? e.codigo : 502; if (c === 502) amb.erro?.(e); return json({ erro: c === 502 && !(e instanceof Erro) ? "Não deu para ler agora. Tente de novo em um minuto." : e.message, ...(e?.manutencao ? { manutencao: e.manutencao } : {}) }, c) }
  };
}
