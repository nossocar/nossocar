// Peças das provas: uma autoridade de certificados de mentira, um servidor OpenSSL com a cifra do Sicar e o canal que o Deno teria.
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import net from "node:net";
import { createServer } from "node:tls";

export const d = mkdtempSync("/tmp/tls-");
const sh = (...a) => execFileSync("openssl", a, { cwd: d, stdio: "pipe" });
export const pem = (n) => readFileSync(`${d}/${n}.pem`, "utf8");
writeFileSync(d + "/ca.ext", "basicConstraints=critical,CA:TRUE\n");
writeFileSync(d + "/f.ext", "subjectAltName=DNS:teste.local,DNS:*.car.teste,DNS:geoserver.car.gov.br\nbasicConstraints=CA:FALSE\n");
for (const n of ["raiz", "falsa"]) sh("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", n + ".key", "-out", n + ".pem", "-days", "900", "-subj", "/CN=Raiz " + n, "-addext", "basicConstraints=critical,CA:TRUE");
const assina = (n, por, ext) => { sh("req", "-newkey", "rsa:2048", "-nodes", "-keyout", n + ".key", "-out", n + ".csr", "-subj", "/CN=" + n); sh("x509", "-req", "-in", n + ".csr", "-CA", por + ".pem", "-CAkey", por + ".key", "-CAcreateserial", "-out", n + ".pem", "-extfile", ext, "-days", "365"); };
assina("meio", "raiz", "ca.ext"); assina("folha", "meio", "f.ext"); assina("impostor", "folha", "f.ext"); assina("naoca", "falsa", "ca.ext"); assina("golpe", "naoca", "f.ext");

export const canal = (porta, mexe) => new Promise((ok, nao) => {
  const s = net.connect(porta, "127.0.0.1"), fila = []; let espera = null, fim = false, erro = null;
  const solta = () => { if (!espera) return; if (erro) espera[1](erro); else if (fila.length) espera[0](fila.shift()); else if (fim) espera[0](null); else return; espera = null; };
  s.on("data", (b) => { fila.push(mexe ? mexe(b) : b); solta(); }); s.on("end", () => { fim = true; solta(); }); s.on("error", (e) => { erro = e; solta(); nao(e); });
  s.on("connect", () => ok({ ler: () => new Promise((a, b) => { espera = [a, b]; solta(); }), escrever: (b) => new Promise((r) => s.write(b, r)), fechar: () => s.destroy() }));
});
/** responde(formulario) é chamado quando o pedido chegou inteiro. */
export async function servidor(porta, cert, cadeia, responde, cifra = "AES256-GCM-SHA384") {
  const s = createServer({ key: readFileSync(`${d}/${cert}.key`), cert: [cert, ...cadeia].map(pem).join(""), ciphers: cifra, maxVersion: "TLSv1.2", minVersion: "TLSv1.2" }, (c) => {
    let b = "", foi = false;
    c.on("error", () => {});
    c.on("data", (x) => {
      b += x; const i = b.indexOf("\r\n\r\n"), n = +(/content-length: (\d+)/i.exec(b)?.[1] ?? 0);
      if (!foi && i >= 0 && b.length >= i + 4 + n) { foi = true; c.end(responde(b.slice(i + 4))); }
    });
  });
  s.on("tlsClientError", () => {}); await new Promise((r) => s.listen(porta, r)); return s;
}
export const http = (b, e = "", estado = "200 OK") => Buffer.concat([Buffer.from(`HTTP/1.1 ${estado}\r\nContent-Length: ${b.length}\r\n${e}\r\n`), b]);
