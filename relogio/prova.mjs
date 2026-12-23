// node relogio/prova.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { atende, TAREFAS } from "./relogio.mjs";
const B = "0b8f7c1e-1111-4222-8333-944444444444", manda = (c, m = "POST") => new Request("https://x/relogio", { method: m, ...(m === "POST" ? { body: JSON.stringify(c) } : {}) });
const monta = (respostas, tarefa = "regioes", chave = "segredo-de-prova") => {
  const v = { pedidos: [], notas: [], usos: 0 };
  return { v, amb: { chave, usa: async () => (v.usos++ ? null : tarefa), anota: async (_, r) => { v.notas.push(r); }, espera: async () => {},
    pede: async (u, o) => { v.pedidos.push([u, o]); const r = respostas.length > 1 ? respostas.shift() : respostas[0]; if (r === "rede") throw new Error("rede"); return new Response(null, { status: r }); } } };
};
{ const { v, amb } = monta([204]); const r = await atende(manda({ bilhete: B }), amb), t = await r.text();
  assert.equal(r.status, 200); assert.equal(v.pedidos.length, 5); assert.ok(v.pedidos[0][0].endsWith("/nossocar/dados-norte/actions/workflows/atualizar.yml/dispatches"));
  assert.ok(!t.includes("segredo") && !JSON.stringify(v.notas).includes("segredo"), "a chave nunca sai");
  assert.equal((await atende(manda({ bilhete: B }), amb)).status, 401, "o mesmo bilhete não vale duas vezes"); assert.equal(v.pedidos.length, 5); }
{ const { v, amb } = monta(["rede", 502, 204], "leitura"); assert.equal((await atende(manda({ bilhete: B }), amb)).status, 200); assert.equal(v.pedidos.length, 3); assert.deepEqual(JSON.parse(v.pedidos[0][1].body), { ref: "main", inputs: { atraso: "8" } }); }
{ const { v, amb } = monta([404], "leitura"); assert.equal((await atende(manda({ bilhete: B }), amb)).status, 502); assert.equal(v.pedidos.length, 1, "sem permissão, não insiste"); assert.equal(v.notas[0].certo, false); }
for (const c of [{}, { bilhete: "x" }, { bilhete: B + "0" }]) { const { v, amb } = monta([204]); assert.equal((await atende(manda(c), amb)).status, 401); assert.equal(v.usos, 0); }
assert.equal((await atende(manda(null, "GET"), monta([204]).amb)).status, 405);
assert.equal((await atende(manda({ bilhete: B }), monta([204], "constructor").amb)).status, 401);
{ const { v, amb } = monta([204], "leitura", ""); assert.equal((await atende(manda({ bilhete: B }), amb)).status, 502); assert.equal(v.pedidos.length, 0); }
const sql = readFileSync(new URL("./banco.sql", import.meta.url), "utf8");
for (const [, t] of sql.matchAll(/relogio_toca\('(\w+)'\)/g)) assert.ok(TAREFAS[t], t);
for (const t of Object.values(TAREFAS).flat()) if (t[0] === "nossocar") assert.match(readFileSync(new URL("../.github/workflows/" + t[1], import.meta.url), "utf8"), /workflow_dispatch/);
console.log("relógio: tudo certo");
