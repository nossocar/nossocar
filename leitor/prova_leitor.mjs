// Prova do leitor inteiro contra um Sicar de mentira: quem pode pedir, o que sai para a fonte e quando ele para.
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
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
const s = await servidor(45200, "folha", ["meio"], (f) => {
  const q = Object.fromEntries(new URLSearchParams(f)); pedidos.push(q);
  if (resposta) return resposta;
  return http(gzipSync(JSON.stringify({ features: base.map((p) => ({ properties: p })), numberMatched: 438600 })), "Content-Type: application/json;charset=UTF-8\r\nContent-Encoding: gzip\r\n");
});
let estado = { enviados_mes: 0, recusa: null, ha_ms: null }, linhas = [], esperas = [];
const amb = { raizes: lista([pem("raiz")]), canal: () => canal(45200), chaves: async () => [jwk], situacao: async () => estado, registra: async (l) => { linhas.push(l); }, espera: async (ms) => { esperas.push(ms); }, agora: () => Date.now() };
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
  { pedido: "imoveis", uf: "SC", codigos: ["x"] }, { pedido: "imoveis", uf: "SC", codigos: [] }, { pedido: "imoveis", uf: "SC", codigos: Array(201).fill(cod(1)) }]) assert.equal((await chama(q)).status, 400, JSON.stringify(q).slice(0, 80));
assert.equal((await chama(null, bilhete(), "GET")).status, 405);
assert.equal(pedidos.length, 0); assert.equal(linhas.length, 0);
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
// 4. Quando parar.
estado = { enviados_mes: 0, recusa: null, ha_ms: 200 }; await chama(T); assert.deepEqual(esperas, [1000]);
const antes = pedidos.length;
estado = { enviados_mes: 2e9, recusa: null, ha_ms: null }; assert.equal((await chama(T)).status, 503);
estado = { enviados_mes: 0, recusa: "2026-12-23T10:00:00Z", ha_ms: null }; assert.equal((await chama(T)).status, 503);
assert.equal(pedidos.length, antes, "depois de uma recusa, nada sai"); estado = { enviados_mes: 0, recusa: null, ha_ms: null };
resposta = http(Buffer.from("proibido"), "Content-Type: text/html\r\n", "403 Forbidden"); r = await chama(T); assert.equal(r.status, 502); assert.equal((await r.json()).http, 403); assert.equal(linhas.at(-1).http, 403);
resposta = http(Buffer.from("<ows:ExceptionReport/>"), "Content-Type: application/xml\r\n"); assert.equal((await chama(T)).status, 502);
resposta = http(Buffer.from('{"features":[')," Content-Type: application/json\r\n".trimStart()); assert.equal((await chama(T)).status, 502);
s.close(); console.log("leitor: tudo certo"); process.exit(0);
