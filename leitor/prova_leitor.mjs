// Prova do leitor inteiro contra um Sicar de mentira: quem pode pedir, o que sai para a fonte e quando ele para.
import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync, gzipSync } from "node:zlib";
import { canal, http, pem, servidor } from "./apoio.mjs";
import { atende, resumo } from "./leitor.ts";
import { lista } from "./tls.ts";

for (const { p, r } of JSON.parse(readFileSync(new URL("../testes/resumos.json", import.meta.url)))) assert.equal(resumo(p), r, "o resumo tem de ser igual ao do Python");

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 }), outra = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256" };
const agora = Date.now(), b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const certo = { iss: "https://token.actions.githubusercontent.com", aud: "nossocar-leitor", exp: agora / 1000 + 300, iat: agora / 1000, repository: "nossocar/nossocar",
  repository_owner_id: "372408731", repository_id: "1507705875", ref: "refs/heads/main", run_id: "7" };
const bilhete = (muda = {}, chave = privateKey, cab = { alg: "RS256", kid: "k1" }) => { const m = b64(cab) + "." + b64({ ...certo, ...muda }); return m + "." + sign("sha256", Buffer.from(m), chave).toString("base64url"); };

const cod = (i) => `SC-4200051-${i.toString(16).toUpperCase().padStart(32, "0")}`;
const base = Array.from({ length: 12 }, (_, i) => ({ cod_imovel: cod(i), status_imovel: "AT", dat_criacao: "2020-01-01T00:00:00Z", area: i + 0.5, condicao: "Aguardando análise", m_fiscal: 1, tipo_imovel: "IRU" }));
let pedidos = [], resposta = null;
const s = await servidor(0, "folha", ["meio"], (f) => {
  const q = Object.fromEntries(new URLSearchParams(f)); pedidos.push(q);
  if (resposta) return resposta;
  return http(gzipSync(JSON.stringify({ features: base.map((p) => ({ properties: p })), numberMatched: 438600 })), "Content-Type: application/json;charset=UTF-8\r\nContent-Encoding: gzip\r\n");
});
let estado = { enviados_mes: 0, recusa: null, ha_ms: null }, linhas = [], esperas = [];
let buscas = [], devolve = null;
const amb = { busca: async (url, agente) => { assert.ok(agente.includes("NossoCAR")); buscas.push(new URL(url)); return { http: 200, tipo: "application/json;charset=UTF-8", ...devolve, corpo: Buffer.from(devolve.corpo) }; }, raizes: lista([pem("raiz")]), canal: () => canal(s.address().port), chaves: async () => [jwk], situacao: async () => estado, registra: async (l) => { linhas.push(l); }, espera: async (ms) => { esperas.push(ms); }, agora: () => Date.now() };
const chama = (q, b = bilhete(), metodo = "POST") => atende(new Request("http://x/", { method: metodo, headers: b ? { authorization: "Bearer " + b } : {}, body: metodo === "POST" ? JSON.stringify(q) : undefined }), amb);

// 1. Quem não é a rotina do NossoCAR não chega ao Sicar.
const T = { pedido: "total", uf: "SC" };
for (const [nome, b] of [["sem bilhete", null], ["de outro repositório", bilhete({ repository_id: "1" })], ["de outro dono", bilhete({ repository_owner_id: "1" })], ["de um ramo qualquer", bilhete({ ref: "refs/pull/3/merge" })],
  ["vencido", bilhete({ exp: agora / 1000 - 1 })], ["feito para outro serviço", bilhete({ aud: "sts" })], ["de outro emissor", bilhete({ iss: "https://exemplo.com" })], ["assinado por outra chave", bilhete({}, outra.privateKey)],
  ["sem assinatura", bilhete({}, privateKey, { alg: "none", kid: "k1" })], ["alterado", bilhete().replace(/\.[^.]+\./, "." + b64({ ...certo, run_id: "8" }) + ".")]]) {
  const r = await chama(T, b); assert.ok(r.status === 401 || r.status === 403, `${nome}: ${r.status}`);
}
// 2. Pedido fora do padrão também não.
for (const q of [{ ...T, uf: "XX" }, { pedido: "outro", uf: "SC" }, { pedido: "repasso", uf: "SC", apos: "SC' OR 1=1 --" }, { pedido: "mudancas", uf: "SC", campo: "area", desde: "2026-01-01" }, { pedido: "mudancas", uf: "SC", campo: "dat_criacao", desde: "2026-01-01' OR '1'='1" },
  { pedido: "cruzados", camada: "iru,ast" }, { pedido: "cruzados", camada: "iru", apos: "SC' OR 1=1 --" }, { pedido: "recompor", camada: "__proto__" }, { pedido: "recompor", camada: "rio" }, { pedido: "areas", camada: "constructor" },
  { pedido: "areas", camada: "terra_indigena", inicio: -1 }, { pedido: "areas", camada: "terra_indigena", n: 5000 }, { pedido: "areas", camada: "terra_indigena", inicio: "0&x=1" },
  { pedido: "imoveis", uf: "SC", codigos: ["x"] }, { pedido: "imoveis", uf: "SC", codigos: [] }, { pedido: "imoveis", uf: "SC", codigos: Array(201).fill(cod(1)) }]) assert.equal((await chama(q)).status, 400, JSON.stringify(q).slice(0, 80));
assert.equal((await chama(null, bilhete(), "GET")).status, 405);
assert.equal(pedidos.length, 0); assert.equal(linhas.length, 0); assert.equal(buscas.length, 0);
// 3. Os quatro pedidos.
assert.deepEqual(await (await chama(T)).json(), { total: 438600 });
assert.equal(pedidos[0].count, "1"); assert.equal(pedidos[0].typeNames, "sicar:sicar_imoveis_sc");
let r = await chama({ pedido: "mudancas", uf: "AL", campo: "data_atualizacao", desde: "2026-12-22", apos: cod(3) });
assert.equal(r.headers.get("x-comprimido"), "gzip"); assert.equal(pedidos[1].cql_filter, `data_atualizacao >= '2026-12-22' AND cod_imovel > '${cod(3)}'`);
const esperados = Buffer.concat([...base.slice(0, 5), { ...base[5], status_imovel: "CA" }, ...base.slice(7), { ...base[0], cod_imovel: cod(99) }].map((p) => { const b = Buffer.alloc(6); b.writeUIntBE(resumo(p), 0, 6); return b; })).toString("base64");
r = await (await chama({ pedido: "repasso", uf: "SC", esperados })).json();
assert.equal(r.n, 12); assert.equal(r.ultimo, cod(11)); assert.deepEqual(r.novos.map((p) => p.cod_imovel), [cod(5), cod(6)]); assert.deepEqual(r.faltam, [5, 11]);
assert.ok(!pedidos[2].propertyName.includes("geo"));
r = await chama({ pedido: "imoveis", uf: "SC", codigos: [cod(1), cod(2)] }); assert.equal(r.status, 200); assert.equal(pedidos[3].cql_filter, `cod_imovel IN ('${cod(1)}','${cod(2)}')`);
assert.equal(linhas.length, 4); assert.ok(linhas.every((l) => l.http === 200 && l.recebidos > 0 && l.enviados > 0 && l.execucao === "nossocar/nossocar/actions/runs/7"));
// 3b. A Consulta Pública.
const abre = async (r) => { assert.equal(r.status, 200); const b = Buffer.from(await r.arrayBuffer()); return JSON.parse(r.headers.get("x-comprimido") === "gzip" ? gunzipSync(b) : b); };
devolve = { tipo: "text/plain", corpo: "2026-12-17 01:05:05.250613" };
assert.deepEqual(await abre(await chama({ pedido: "carga" })), { carga: "2026-12-17 01:05:05" });
devolve = { corpo: JSON.stringify({ numberMatched: 2, features: [[1, 10.6326, 0], [2, 0, null]].map(([i, q, t]) => ({ properties: { cod_imovel: cod(i), sobreposicao_quilombo: q, sobreposicao_terras_da_uniao: t } })) }) };
let j = await abre(await chama({ pedido: "cruzados", camada: "iru", apos: cod(0) }));
assert.deepEqual(j.itens, [`${cod(1)};0;0;106326;0;0`, `${cod(2)};0;0;0;0;0`]); assert.equal(j.ultimo, cod(2)); assert.equal(j.sha256, createHash("sha256").update(devolve.corpo).digest("hex"));
assert.ok(buscas.at(-1).searchParams.get("cql_filter").startsWith(`cod_imovel > '${cod(0)}' AND (sobreposicao_area_indigena > 0 OR `)); assert.equal(buscas.at(-1).host, "consulta.car.gov.br");
const trecho = (i, a) => ({ properties: { cod_imovel: cod(i), nu_area_imovel: a } });
devolve = { corpo: JSON.stringify({ numberMatched: 3, features: [trecho(1, 0.1), trecho(1, 0.25), trecho(2, null)] }) };
j = await abre(await chama({ pedido: "recompor", camada: "rio_ate_10" }));
assert.deepEqual([j.n, j.cheia, j.ultimo, j.itens], [3, false, cod(2), [`${cod(1)};3500`, `${cod(2)};0`]]); assert.equal(buscas.at(-1).searchParams.get("cql_filter"), null);
devolve = { corpo: JSON.stringify({ numberMatched: 20000, features: Array.from({ length: 10000 }, (_, i) => trecho(i >> 2, 0.01)) }) };
j = await abre(await chama({ pedido: "recompor", camada: "rio_ate_10" }));
assert.deepEqual([j.n, j.cheia, j.ultimo, j.itens.length], [9996, true, cod(2498), 2499]);        // o último imóvel da página cheia espera a próxima
devolve = { corpo: JSON.stringify({ features: Array(10000).fill(trecho(1, 1)) }) }; assert.equal((await chama({ pedido: "recompor", camada: "vereda" })).status, 502);
devolve = { corpo: '{"features":[],"numberMatched":667}' }; r = await chama({ pedido: "areas", camada: "terra_indigena", inicio: 20, n: 20 }); assert.equal(Buffer.from(await r.arrayBuffer()).toString(), devolve.corpo);
assert.deepEqual(["startIndex", "count", "sortBy"].map((k) => buscas.at(-1).searchParams.get(k)), ["20", "20", "codigo"]);
devolve = { http: 429, tipo: "text/html", corpo: "devagar" }; r = await chama({ pedido: "carga" }); assert.equal(r.status, 502); assert.equal(linhas.at(-1).http, 429);
devolve = { tipo: "text/html", corpo: "<html>" }; assert.equal((await chama({ pedido: "areas", camada: "quilombo" })).status, 502); assert.equal(buscas.at(-1).host, "geoservicos.ibge.gov.br");
// 3c. As cópias do país inteiro: os envios anteriores, com desenho, e o declarado, sem ele.
const envio = (i, dia, v) => ({ properties: { cod_imovel: cod(i), dat_criacao: dia + "T01:30:00.000Z", area: 1.5 }, geometry: { type: "MultiPolygon", coordinates: [[[[-50, -27], [-50 + v, -27], [-50 + v, -27 + v], [-50, -27]]]] } });
const pagina = (features, total) => { resposta = http(gzipSync(JSON.stringify({ features, numberMatched: total })), "Content-Type: application/json\r\nContent-Encoding: gzip\r\n"); };
pagina([envio(1, "2018-05-02", .01), envio(1, "2020-05-02", .01), envio(1, "2021-05-02", .02), envio(2, "2019-01-01", .01)], 4);
j = await abre(await chama({ pedido: "versoes", uf: "SC", apos: cod(0) }));
assert.equal(pedidos.at(-1).typeNames, "sicar:sicar_imoveis_historico_sc"); assert.equal(pedidos.at(-1).sortBy, "cod_imovel"); assert.equal(pedidos.at(-1).cql_filter, `cod_imovel > '${cod(0)}'`); assert.equal(pedidos.at(-1).count, "2000");
assert.deepEqual([j.total, j.n, j.cheia, j.ultimo], [4, 4, false, cod(2)]); assert.deepEqual(j.itens[0][1].map((v) => [v[0], v[1], v[2] !== ""]), [["2018-05-01", 15000, true], ["2020-05-01", 15000, false], ["2021-05-01", 15000, true]]);      // 1h30 em Londres ainda é a véspera em Brasília; o desenho repetido não viaja de novo
pagina(Array.from({ length: 100 }, (_, i) => envio(i >> 1, `20${10 + (i % 2)}-05-02`, .01)), 900);
j = await abre(await chama({ pedido: "versoes", uf: "SC", n: 100 })); assert.deepEqual([j.n, j.cheia, j.ultimo, j.itens.length], [98, true, cod(48), 49]);
pagina(Array(100).fill(envio(1, "2018-05-02", .01)), 900); assert.equal((await chama({ pedido: "versoes", uf: "SC", n: 100 })).status, 502);
pagina([{ properties: { cod_imovel: cod(1) } }], 336083); assert.deepEqual(await (await chama({ pedido: "versoes", uf: "PA", so_total: true })).json(), { total: 336083 }); assert.equal(pedidos.at(-1).count, "1"); assert.equal(pedidos.at(-1).propertyName, "cod_imovel");
resposta = null;
devolve = { corpo: JSON.stringify({ numberMatched: 3, features: [trecho(1, 0.1), trecho(1, 0.25), trecho(2, 2)] }) };
j = await abre(await chama({ pedido: "declarado", camada: "arl_proposta" })); assert.deepEqual(j.itens, [`${cod(1)};3500`, `${cod(2)};20000`]); assert.equal(buscas.at(-1).searchParams.get("typeNames"), "consulta_publica:arl_proposta"); assert.equal(buscas.at(-1).searchParams.get("propertyName"), "cod_imovel,nu_area_imovel");
assert.equal((await abre(await chama({ pedido: "declarado", camada: "app_vereda", so_total: true }))).total, 3); assert.equal(buscas.at(-1).searchParams.get("count"), "1"); assert.equal((await chama({ pedido: "declarado", camada: "rio_ate_10" })).status, 400);
estado = { enviados_mes: 2e9, recusa: null, ha_ms: null }; assert.equal((await chama({ pedido: "declarado", camada: "app_vereda", so_total: true })).status, 200); estado.enviados_mes = 4e9; assert.equal((await chama({ pedido: "declarado", camada: "app_vereda" })).status, 503); estado = { enviados_mes: 0, recusa: null, ha_ms: null };
// 4. Quando parar.
estado = { enviados_mes: 0, recusa: null, ha_ms: 200 }; await chama(T); assert.deepEqual(esperas, [1000]);
const antes = pedidos.length;
estado = { enviados_mes: 2e9, recusa: null, ha_ms: null }; assert.equal((await chama(T)).status, 503);
estado = { enviados_mes: 0, recusa: "2026-12-23T10:00:00Z", ha_ms: null }; assert.equal((await chama(T)).status, 503);
const b0 = buscas.length; assert.equal((await chama({ pedido: "carga" })).status, 503); assert.equal(buscas.length, b0);
assert.equal(pedidos.length, antes, "depois de uma recusa, nada sai"); estado = { enviados_mes: 0, recusa: null, ha_ms: null };
const guarda = amb.registra; amb.registra = async () => { throw new Error("banco fora"); }; assert.equal((await chama(T)).status, 503, "sem registro não há leitura"); amb.registra = guarda;
resposta = http(Buffer.from("proibido"), "Content-Type: text/html\r\n", "403 Forbidden"); r = await chama(T); assert.equal(r.status, 502); assert.equal((await r.json()).http, 403); assert.equal(linhas.at(-1).http, 403);
resposta = http(Buffer.from("<ows:ExceptionReport/>"), "Content-Type: application/xml\r\n"); assert.equal((await chama(T)).status, 502);
resposta = http(Buffer.from('{"features":[')," Content-Type: application/json\r\n".trimStart()); assert.equal((await chama(T)).status, 502);
// 5. Em manutenção: para na primeira, diz a volta e não conta como recusa.
const AVISO = '<title>Acesso Negado</title><p>O sistema encontra-se temporariamente indisponível para manutenção, com previsão de restabelecimento às 7h30 do dia 26/12/2026.</p>', volta = { ate: "2026-12-26T07:30" };
devolve = { http: 500, tipo: "text/html", corpo: AVISO };
for (const [x, y] of [[http(Buffer.from(""), "Location: manutencao\r\n", "302 Found"), "desvio"], [http(Buffer.from(AVISO), "Content-Type: text/html\r\n", "500 Internal Server Error"), "aviso direto"]]) { resposta = x; r = await chama(T); assert.equal(r.status, 503, y); assert.deepEqual((await r.json()).manutencao, volta, y); assert.equal(linhas.at(-1).http, 503); assert.ok(linhas.at(-1).erro.includes("manutenção")); }
r = await chama({ pedido: "carga" }); assert.equal(r.status, 503); assert.deepEqual((await r.json()).manutencao, volta);
resposta = http(Buffer.from(""), "Location: https://outro.exemplo/entrar\r\n", "302 Found"); assert.equal((await chama(T)).status, 502, "outro desvio continua sendo erro");
s.close(); console.log("leitor: tudo certo"); process.exit(0);
