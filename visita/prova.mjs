// node visita/prova.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { criar, PAGINAS, ORIGENS } from "./visita.mjs";
const { origem, pagina, brasil } = createRequire(import.meta.url)("../web/visita.js"), CEL = "Mozilla/5.0 (Linux; Android 16) Mobile", linhas = [], atende = criar({ conta: async l => { linhas.push(l); }, erro: () => {} });
const pede = (corpo, cab = {}, metodo = "POST") => atende(new Request("https://x/functions/v1/visita", { method: metodo, headers: { origin: "https://nossocar.github.io", "user-agent": CEL, "x-forwarded-for": "203.0.113.7", ...cab }, ...(metodo === "POST" ? { body: typeof corpo === "string" ? corpo : JSON.stringify(corpo) } : {}) }));

assert.equal((await pede({ p: "inicio", o: "linkedin", n: 1, b: 1 })).status, 204); assert.deepEqual(linhas.pop(), { pagina_: "inicio", origem_: "linkedin", pais_: "BR", aparelho_: "celular", novo_: true });
await pede({ p: "consulta", o: "SC-4209102-0123456789ABCDEF0123456789ABCDEF", cod: "SC-4209102", nome: "Fulano" }, { "user-agent": "Mozilla/5.0 (Windows NT 10.0)" });
const l = linhas.pop(); assert.deepEqual(l, { pagina_: "consulta", origem_: "outra", pais_: "??", aparelho_: "computador", novo_: false }, "nem imóvel, nem nome, nem endereço passam"); assert.ok(!/203\.0|4209102|Fulano/.test(JSON.stringify(l)));
for (const [corpo, cab, s] of [[{ p: "x" }, {}, 400], ["{", {}, 400], ["a".repeat(300), {}, 413], [{ p: "inicio" }, { origin: "https://outro.site" }, 403]]) assert.equal((await pede(corpo, cab)).status, s);
for (const a of ["Googlebot/2.1", "HeadlessChrome/140", "python-requests"]) assert.equal((await pede({ p: "inicio" }, { "user-agent": a })).status, 204);
assert.equal((await pede(null, {}, "GET")).status, 405); assert.equal(linhas.length, 0, "robô, outro site e pedido torto não contam");
assert.equal((await criar({ conta: async () => { throw Error("fora"); }, erro: () => {} })(new Request("https://x/", { method: "POST", headers: { origin: "https://nossocar.github.io", "user-agent": CEL }, body: '{"p":"inicio"}' }))).status, 204, "banco fora do ar não atrapalha a página");

for (const [ref, de, x] of [["", "", "direto"], ["https://nossocar.github.io/nossocar/painel.html", "", "interno"], ["https://www.google.com.br/", "", "google"], ["https://www.linkedin.com/feed", "", "linkedin"], ["https://lnkd.in/x", "", "linkedin"], ["android-app://com.linkedin.android/", "", "linkedin"], ["https://l.wl.co/", "", "whatsapp"], ["https://github.com/nossocar", "", "github"], ["https://exemplo.com/", "", "outra"], ["https://exemplo.com/", "convite", "convite"], ["", "maria", "direto"], ["torto", "", "outra"]]) { assert.equal(origem(ref, de), x, ref + de); assert.ok(ORIGENS.includes(x)); }
for (const [c, x] of [["/nossocar/", "inicio"], ["/nossocar/index.html", "inicio"], ["/nossocar/dados.html", "dados"], ["/nossocar/o-que-faz.html", "o-que-faz"]]) { assert.equal(pagina(c), x); assert.ok(PAGINAS.includes(x)); }
await pede({ p: "dados", b: 0 }); assert.equal(linhas.pop().pais_, "EX"); await pede({ p: "dados", b: "BR" }); assert.equal(linhas.pop().pais_, "??");
for (const [z, x] of [["America/Sao_Paulo", 1], ["America/Rio_Branco", 1], ["Brazil/East", 1], ["America/Santiago", 0], ["Etc/UTC", 0], [undefined, 0]]) assert.equal(brasil(z), x, z);
console.log("contador de visitas: certo");
