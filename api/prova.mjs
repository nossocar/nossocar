// Prova da API contra uma base pública de verdade no disco: node api/prova.mjs PASTA, onde PASTA tem dados-norte/rr e assim por diante.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { criar } from "./api.mjs";
const req = createRequire(import.meta.url), [N, C, R, L, F] = ["nucleo", "credito", "resposta", "lugar", "formatos"].map(n => req(`../web/${n}.js`)), pasta = process.argv[2];
let segredo = "s".repeat(64), relogio = Date.now(), gasto = 0, hoje = 0, lidos = [];
const amb = { site: "https://exemplo/", agora: () => relogio, quem: async r => r.headers.get("x-quem") || "a", gasto: async () => ({ mes: gasto, dia: hoje }), conta: n => gasto += n, erro: e => console.error(e), chave: async () => { if (segredo === "fora") throw new Error("banco fora do ar"); return segredo },
  busca: async p => { p = p.split("?")[0]; lidos.push(p); if (/indice\.json$/.test(p) && !existsSync(`${pasta}/${p}`)) return "[]"; const b = readFileSync(`${pasta}/${p}`); return (p.endsWith(".gz") ? gunzipSync(b) : b).toString() } };
const atende = criar({ N, C, R, L, F }, amb), pede = (u, o = {}) => atende(new Request("https://x.supabase.co/functions/v1/api" + u, o)), j = async (u, o) => { const r = await pede(u, o); return [r.status, await r.json(), r] };
const ini = ["norte", "sul", "sudeste", "nordeste", "bahia", "centro-oeste"].map(r => `${pasta}/dados-${r}/indice.json`).filter(existsSync).flatMap(p => JSON.parse(readFileSync(p)))[0], ibge = String(ini.ibges[Math.max(0, ini.nomes.indexOf("Boa Vista"))]), real = existsSync(`${pasta}/dados-norte/${ini.uf.toLowerCase()}/credito.json`);
let [s, x] = await j(""); assert.equal(s, 200); assert.match(x.aviso, /Não é decisão/);
[s, x] = await j(`/municipio/${ibge}?limite=5`); assert.equal(s, 200); assert.equal(x.imoveis.length, 5); assert.ok(x.total > 5 && x.paginas === Math.ceil(x.total / 5)); const cod = x.imoveis[2].codigo;
[s, x] = await j(`/imovel/${cod.toLowerCase()}`); assert.equal(s, 200); assert.equal(x.imovel.codigo, cod); assert.ok(x.resposta.titulo && (x.conferido.length > 5 || !real) && x.fonte.raiz.length === 64); assert.equal(x.desenho?.type, "MultiPolygon");
const p = N.decodificar, meio = (() => { const a = x.desenho.coordinates[0][0], b = L.dentro; const cx = a.reduce((t, v) => t + v[0], 0) / a.length, cy = a.reduce((t, v) => t + v[1], 0) / a.length; return b(x.desenho.coordinates, cx, cy) ? [cx, cy] : null })();
if (meio && real) { const [s2, y] = await j(`/ponto?lat=${meio[1]}&lon=${meio[0]}`); assert.equal(s2, 200); assert.ok(y.imoveis.some(i => i.codigo === cod), "o ponto de dentro acha o imóvel") }
[s, x] = await j("/ponto?lat=0.5&lon=-30"); assert.deepEqual([s, x.encontrados], [200, 0]);
for (const [u, c] of [["/imovel/abc", 400], [`/imovel/${ini.uf.toUpperCase()}-${ibge}-${"0".repeat(32)}`, 404], ["/ponto?lat=48.8&lon=2.3", 400], ["/ponto", 400], ["/municipio/9999999", 404], ["/municipio/12", 404], [`/municipio/${ibge}?situacao=xis`, 400], [`/municipio/${ibge}?com=ouro`, 400], [`/municipio/${ibge}?formato=exe`, 400], [`/municipio/${ibge}?area_min=-3`, 400], ["/nada", 404], ["/imovel/..%2f..%2fetc", 400]]) { const [k, y] = await j(u); assert.equal(k, c, u + " " + JSON.stringify(y)); assert.ok(y.erro) }
const [, susp] = await j(`/municipio/${ibge}?situacao=suspenso&limite=2000`); assert.ok(susp.imoveis.every(i => i.situacao === "Suspenso")); const [, emb] = await j(`/municipio/${ibge}?com=embargo&area_min=100`); assert.ok((emb.total > 0 || !real) && emb.imoveis.every(i => i.embargo_ibama_ha > 0 && i.area_ha >= 100));
for (const f of Object.keys(F.TIPOS)) { const r = await pede(`/municipio/${ibge}?${real ? "com=embargo" : "limite=50"}&formato=${f}`); assert.equal(r.status, 200); const b = new Uint8Array(await r.arrayBuffer()); assert.ok(b.length > 500 && r.headers.get("content-disposition").includes("nossocar-") && +r.headers.get("x-total") > 0, f) }
/* a marca de origem: a da API usa a chave do banco, os pontos são os mesmos, e sem a chave a resposta sai sem marca, nunca com erro */
{ const aneis = d => d.coordinates.flat(), pontos = a => a.slice(0, -1).map(String).sort().join(" "), pega = async () => (await j(`/municipio/${ibge}?limite=200&desenho=1`))[1].imoveis.filter(i => i.desenho), com = await pega(); segredo = "fora"; const sem = await pega(); segredo = "s".repeat(64);
  let mudou = 0; com.forEach((i, k) => aneis(i.desenho).forEach((a, n) => { const b = aneis(sem[k].desenho)[n]; assert.equal(pontos(a), pontos(b)); if (String(a[0]) !== String(b[0])) mudou++ })); assert.ok(mudou > com.length / 3, `${mudou} contornos mudaram de começo`);
  com.forEach((i, k) => assert.deepEqual(i.desenho.coordinates, F.marcar(sem[k].desenho.coordinates, i.codigo, segredo))); const um = com[0], [, y] = await j(`/imovel/${um.codigo}`); assert.deepEqual(y.desenho, um.desenho); assert.equal(y.credito, F.CREDITO);
  const g = JSON.parse(await (await pede(`/imovel/${um.codigo}?formato=geojson`)).text()); assert.deepEqual(aneis(g.features[0].geometry).map(a => a[0]), aneis(um.desenho).map(a => a[0])); assert.match(g.description, /^Fonte: Sicar, Ibama e Inpe, via NossoCAR .*Publicação \d+ de [A-Z]{2}, base de \d\d\/\d\d\/\d{4}/); assert.ok(!JSON.stringify([com, y, g]).includes(segredo)) }
assert.equal((await pede("", { method: "POST" })).status, 405); assert.equal((await pede("", { method: "OPTIONS" })).status, 204);
let r; for (let i = 0; i < 61; i++) r = await pede("", { headers: { "x-quem": "b" } }); assert.equal(r.status, 429); assert.equal((await pede("", { headers: { "x-quem": "c" } })).status, 200);
/* ninguém gasta sozinho o mês de todos: 25 MB por hora para cada um, e um limite por dia */
{ relogio = Math.ceil(relogio / 36e5) * 36e5; const pesado = `/municipio/${ibge}?limite=2000&desenho=1`, guloso = { headers: { "x-quem": "guloso" } }; let r, b = 0, n = 0; while ((r = await pede(pesado, guloso)).status === 200 && n++ < 600) { b += (await r.arrayBuffer()).byteLength; relogio += 1100 }
  assert.equal(r.status, 429, `${b} bytes`); assert.match((await r.json()).erro, /MB por hora/); assert.ok(b > 25e6 && b < 32e6); assert.equal((await pede("", { headers: { "x-quem": "outro" } })).status, 200, "quem não abusou continua"); relogio += 36e5; assert.equal((await pede("", guloso)).status, 200, "na hora seguinte, volta") }
hoje = 2e8; { const [s3, y] = await j("", { headers: { "x-quem": "dia" } }); assert.equal(s3, 503); assert.match(y.erro, /amanhã/) } hoje = 0;
gasto = 2e9; assert.equal((await pede("", { headers: { "x-quem": "d" } })).status, 503);
console.log("api: tudo certo,", new Set(lidos).size, "arquivos lidos"); process.exit(0);
