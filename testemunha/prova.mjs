// node testemunha/prova.mjs: a testemunha contra um site de mentira.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { atende, compara } from "./testemunha.mjs";
const sha = (t) => createHash("sha256").update(t).digest("hex"), elos = (n, k = "") => { const l = []; for (let i = 1; i <= n; i++) l.push(JSON.stringify({ seq: i, raiz: k + i, anterior: l.length ? sha(l.at(-1)) : "0".repeat(64) })); return l; };
const l = elos(3), B = "0f8fad5b-d9cb-469f-a165-70867728950e";
assert.deepEqual((await compara(l.join("\n") + "\n", null)).novos.map((x) => x[0]), [1, 2, 3]);
assert.deepEqual((await compara(l.join("\n"), { seq: 2, linha: l[1] })).novos, [[3, l[2]]]);
assert.match((await compara(elos(3, "x").join("\n"), { seq: 2, linha: l[1] })).erro, /elo 2 publicado é diferente/);
assert.match((await compara(l[0], { seq: 2, linha: l[1] })).erro, /mais curta/);
assert.match((await compara([l[0], l[2]].join("\n"), null)).erro, /quebra no elo 2/);
const guardados = [], notas = [], amb = (o = {}) => ({ usa: async () => "testemunha", anota: async (_, r) => notas.push(r), ultimos: async () => [{ uf: "sc", seq: 1, linha: l[0] }, { uf: "pr", seq: 1, linha: "outra" }], guarda: async (...x) => guardados.push(x), espera: async () => {},
  pede: async (u) => u.endsWith("selos.txt") ? new Response(/\/ac\//.test(u) ? "nada" : l.join("\n"), { status: /\/ac\//.test(u) ? 404 : 200 }) : new Response(new Uint8Array([1, 2, 3]), { status: u.includes("000003") ? 404 : 200 }), ...o });
const pede = (corpo) => new Request("https://x/", { method: "POST", body: JSON.stringify(corpo) });
assert.equal((await atende(new Request("https://x/"), amb())).status, 405);
assert.equal((await atende(pede({}), amb())).status, 401);
assert.equal((await atende(pede({ bilhete: B }), amb({ usa: async () => "leitura" }))).status, 401);
const r = await (await atende(pede({ bilhete: B }), amb())).json();
assert.equal(r.novos.sc, 2); assert.equal(r.novos.mg, 3); assert.match(r.erros.pr, /diferente/); assert.match(r.erros.ac, /sem selos/); assert.equal(r.certo, false); assert.equal(notas.length, 1);
assert.ok(!guardados.some((x) => x[0] === "pr") && guardados.some((x) => x[0] === "mg" && x[1] === 1 && x[3] === "AQID") && guardados.some((x) => x[0] === "mg" && x[1] === 3 && x[3] === null));
console.log("testemunha: tudo certo");
