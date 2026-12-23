// Prova local: servidor OpenSSL com a mesma cifra do Sicar, certificados de teste e casos que TÊM de falhar.
import { spawn, execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { createHash, randomBytes, X509Certificate } from "node:crypto";
import { gzipSync } from "node:zlib";
import net from "node:net";
import { get } from "./tls.ts";

const d = mkdtempSync("/tmp/tls-"), sh = (...a) => execFileSync("openssl", a, { cwd: d, stdio: "pipe" });
writeFileSync(d + "/ca.ext", "basicConstraints=critical,CA:TRUE\n");
writeFileSync(d + "/f.ext", "subjectAltName=DNS:teste.local,DNS:*.car.teste\nbasicConstraints=CA:FALSE\n");
const raizNova = (n) => sh("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", n + ".key", "-out", n + ".pem", "-days", "900", "-subj", "/CN=Raiz " + n, "-addext", "basicConstraints=critical,CA:TRUE");
raizNova("raiz"); raizNova("falsa");
const assina = (n, por, ext, extra = []) => { sh("req", "-newkey", "rsa:2048", "-nodes", "-keyout", n + ".key", "-out", n + ".csr", "-subj", "/CN=" + n); sh("x509", "-req", "-in", n + ".csr", "-CA", por + ".pem", "-CAkey", por + ".key", "-CAcreateserial", "-out", n + ".pem", "-extfile", ext, ...(extra.length ? extra : ["-days", "365"])); };
assina("meio", "raiz", "ca.ext"); assina("folha", "meio", "f.ext"); assina("impostor", "folha", "f.ext"); assina("naoca", "falsa", "ca.ext"); assina("golpe", "naoca", "f.ext");
const spki = (n) => new X509Certificate(readFileSync(`${d}/${n}.pem`)).publicKey.export({ format: "der", type: "spki" });
const R = { [createHash("sha256").update(spki("raiz")).digest("hex")]: spki("raiz").toString("base64") };
const grande = JSON.stringify({ features: Array.from({ length: 9000 }, (_, i) => ({ i, x: randomBytes(20).toString("hex"), n: "ção" })) });

const canal = (porta, mexe) => new Promise((ok, nao) => {
  const s = net.connect(porta, "127.0.0.1"), fila = []; let espera = null, fim = false, erro = null;
  const solta = () => { if (!espera) return; if (erro) espera[1](erro); else if (fila.length) espera[0](fila.shift()); else if (fim) espera[0](null); else return; espera = null; };
  s.on("data", (b) => { fila.push(mexe ? mexe(b) : b); solta(); }); s.on("end", () => { fim = true; solta(); }); s.on("error", (e) => { erro = e; solta(); nao(e); });
  s.on("connect", () => ok({ ler: () => new Promise((a, b) => { espera = [a, b]; solta(); }), escrever: (b) => new Promise((r) => s.write(b, r)), fechar: () => s.destroy() }));
});
async function servidor(porta, cert, cadeia, resposta, cifra = "AES256-GCM-SHA384") {
  const { createServer } = await import("node:tls");
  const s = createServer({ key: readFileSync(`${d}/${cert}.key`), cert: [cert, ...cadeia].map((n) => readFileSync(`${d}/${n}.pem`)).join(""), ciphers: cifra, maxVersion: "TLSv1.2", minVersion: "TLSv1.2" }, (c) => { c.on("error", () => {}); c.once("data", () => c.end(resposta)); });
  s.on("tlsClientError", () => {}); await new Promise((r) => s.listen(porta, r)); return s;
}
const cl = (b, e = "") => Buffer.concat([Buffer.from(`HTTP/1.1 200 OK\r\nContent-Length: ${b.length}\r\n${e}\r\n`), b]);
const gz = gzipSync(grande), ped = []; for (let i = 0; i < gz.length; i += 7000) { const p = gz.subarray(i, i + 7000); ped.push(Buffer.from(p.length.toString(16) + "\r\n"), p, Buffer.from("\r\n")); }
const chunk = Buffer.concat([Buffer.from("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nContent-Encoding: gzip\r\n\r\n"), ...ped, Buffer.from("0\r\n\r\n")]);
let ruins = 0;
async function caso(nome, deve, porta, args, { host = "teste.local", raizes = R, mexe } = {}) {
  const s = await servidor(porta, ...args); let r;
  try { const x = await get(await canal(porta, mexe), host, "/", "prova", raizes); r = x.corpo.toString() === grande ? "ok" : "corpo diferente"; } catch (e) { r = "erro: " + e.message; }
  s.close(); const bom = deve === "ok" ? r === "ok" : r.includes(deve); if (!bom) ruins++;
  console.log(bom ? "✓" : "✗", nome, "→", r.slice(0, 90));
}
let p = 45100; const boa = cl(Buffer.from(grande));
await caso("resposta grande com tamanho", "ok", p++, ["folha", ["meio"], boa]);
await caso("em pedaços e comprimida", "ok", p++, ["folha", ["meio"], chunk]);
await caso("servidor manda também a raiz", "ok", p++, ["folha", ["meio", "raiz"], boa]);
await caso("nome com curinga", "ok", p++, ["folha", ["meio"], boa], { host: "geo.car.teste" });
await caso("curinga não vale para dois níveis", "não é de", p++, ["folha", ["meio"], boa], { host: "a.b.car.teste" });
await caso("outro nome", "não é de", p++, ["folha", ["meio"], boa], { host: "outro.local" });
await caso("raiz desconhecida", "raiz desconhecida", p++, ["golpe", ["naoca"], boa]);
await caso("falta o elo do meio", "raiz desconhecida", p++, ["folha", [], boa]);
await caso("quem assinou não é autoridade", "não pode assinar", p++, ["impostor", ["folha", "meio"], boa]);
let visto = 0; await caso("um byte trocado no caminho", "erro", p++, ["folha", ["meio"], boa], { mexe: (b) => { visto += b.length; if (visto > 20000) { b = Buffer.from(b); b[b.length >> 1] ^= 1; } return b; } });
await caso("resposta cortada", "cortada", p++, ["folha", ["meio"], boa.subarray(0, 90000)]);
await caso("outra cifra", "erro", p++, ["folha", ["meio"], boa, "ECDHE-RSA-AES256-GCM-SHA384"]);
const real = Date.now; Date.now = () => real() + 400 * 864e5; await caso("certificado vencido", "validade", p++, ["folha", ["meio"], boa]); Date.now = real;
console.log(ruins ? `${ruins} RUINS` : "tudo certo"); process.exit(ruins ? 1 : 0);
