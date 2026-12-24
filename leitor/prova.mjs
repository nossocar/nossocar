// Prova local: servidor OpenSSL com a mesma cifra do Sicar, certificados de teste e casos que TÊM de falhar.
import { randomBytes } from "node:crypto";
import { gzipSync } from "node:zlib";
import { rootCertificates } from "node:tls";
import { canal, http as cl, pem, servidor } from "./apoio.mjs";
import { abrir, lista, pede } from "./tls.ts";

const R = lista([pem("raiz"), ...rootCertificates]);
const grande = JSON.stringify({ features: Array.from({ length: 9000 }, (_, i) => ({ i, x: randomBytes(20).toString("hex"), n: "ção" })) });

const gz = gzipSync(grande), ped = []; for (let i = 0; i < gz.length; i += 7000) { const p = gz.subarray(i, i + 7000); ped.push(Buffer.from(p.length.toString(16) + "\r\n"), p, Buffer.from("\r\n")); }
const chunk = Buffer.concat([Buffer.from("HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nContent-Encoding: gzip\r\n\r\n"), ...ped, Buffer.from("0\r\n\r\n")]);
let ruins = 0;
async function caso(nome, deve, args, { host = "teste.local", raizes = R, mexe } = {}) {
  const [cert, cadeia, resposta, cifra] = args, s = await servidor(0, cert, cadeia, () => resposta, cifra); let r;
  try { const x = await pede(await canal(s.address().port, mexe), host, "/", "prova", raizes, "a=1".repeat(9000)); r = (x.gzip ? await abrir(x.corpo) : x.corpo).toString() === grande ? "ok" : "corpo diferente"; } catch (e) { r = "erro: " + e.message; }
  s.close(); const bom = deve === "ok" ? r === "ok" : r.includes(deve); if (!bom) ruins++;
  console.log(bom ? "✓" : "✗", nome, "→", r.slice(0, 90));
}
const boa = cl(Buffer.from(grande));
await caso("resposta grande com tamanho", "ok", ["folha", ["meio"], boa]);
await caso("em pedaços e comprimida", "ok", ["folha", ["meio"], chunk]);
await caso("servidor manda também a raiz", "ok", ["folha", ["meio", "raiz"], boa]);
await caso("nome com curinga", "ok", ["folha", ["meio"], boa], { host: "geo.car.teste" });
await caso("curinga não vale para dois níveis", "não é de", ["folha", ["meio"], boa], { host: "a.b.car.teste" });
await caso("outro nome", "não é de", ["folha", ["meio"], boa], { host: "outro.local" });
await caso("raiz desconhecida", "raiz desconhecida", ["golpe", ["naoca"], boa]);
await caso("falta o elo do meio", "raiz desconhecida", ["folha", [], boa]);
await caso("quem assinou não é autoridade", "não pode assinar", ["impostor", ["folha", "meio"], boa]);
let visto = 0; await caso("um byte trocado no caminho", "erro", ["folha", ["meio"], boa], { mexe: (b) => { visto += b.length; if (visto > 20000) { b = Buffer.from(b); b[b.length >> 1] ^= 1; } return b; } });
await caso("resposta cortada", "cortada", ["folha", ["meio"], boa.subarray(0, 90000)]);
await caso("outra cifra", "erro", ["folha", ["meio"], boa, "ECDHE-RSA-AES256-GCM-SHA384"]);
const real = Date.now; Date.now = () => real() + 400 * 864e5; await caso("certificado vencido", "validade", ["folha", ["meio"], boa]); Date.now = real;
console.log(ruins ? `${ruins} RUINS` : "tudo certo"); process.exit(ruins ? 1 : 0);
