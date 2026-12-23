// O servidor do Sicar só aceita TLS 1.2 com a cifra AES256-GCM-SHA384 e troca de chave RSA (RFC 5246 e 5288).
// O Deno não traz essa cifra. Este módulo fala só ela, em leitura de dados públicos, e nunca pula a conferência do certificado:
// nome do servidor, validade, assinatura de cada elo e raiz conhecida. A matemática é toda do node:crypto.
import { Buffer } from "node:buffer";
import { constants, createCipheriv, createDecipheriv, createHash, createHmac, createPublicKey, publicEncrypt, randomBytes, timingSafeEqual, verify } from "node:crypto";

export interface Canal { ler(): Promise<Uint8Array | null>; escrever(b: Uint8Array): Promise<void>; fechar(): void }

const u16 = (n: number) => Buffer.from([n >> 8, n & 255]);
const u24 = (n: number) => Buffer.from([n >> 16, (n >> 8) & 255, n & 255]);
const junta = (...p: Uint8Array[]) => Buffer.concat(p);
const hash = (b: Uint8Array) => createHash("sha384").update(b).digest();

function prf(segredo: Uint8Array, rotulo: string, semente: Uint8Array, tam: number) {
  const s = junta(Buffer.from(rotulo), semente), h = (b: Uint8Array) => createHmac("sha384", segredo).update(b).digest();
  let a: Buffer = s, fim = Buffer.alloc(0);
  while (fim.length < tam) { a = h(a); fim = junta(fim, h(junta(a, s))); }
  return fim.subarray(0, tam);
}

// ---------- certificado (DER) ----------
interface No { tag: number; ini: number; corpo: Buffer; tudo: Buffer }
function nos(b: Buffer): No[] {
  const r: No[] = [];
  for (let i = 0; i < b.length;) {
    const ini = i, tag = b[i++];
    let n = b[i++];
    if (n & 128) { let k = n & 127; n = 0; while (k--) n = n * 256 + b[i++]; }
    if (!(i + n <= b.length)) throw new Error("certificado malformado");
    r.push({ tag, ini, corpo: b.subarray(i, i + n), tudo: b.subarray(ini, i + n) });
    i += n;
  }
  return r;
}
const OID = (n: No) => n.corpo.toString("hex");
const HASHES: Record<string, string> = { "2a864886f70d01010b": "sha256", "2a864886f70d01010c": "sha384", "2a864886f70d01010d": "sha512",
  "2a8648ce3d040302": "sha256", "2a8648ce3d040303": "sha384" };
function data(n: No) {
  let t = n.corpo.toString("latin1");
  if (n.tag === 0x17) t = (Number(t.slice(0, 2)) < 50 ? "20" : "19") + t;
  return Date.parse(`${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(8, 10)}:${t.slice(10, 12)}:${t.slice(12, 14)}Z`);
}
function texto(nome: Buffer) {     // o campo CN (ou O) de um nome, para mensagens
  let r = "";
  for (const rdn of nos(nos(nome)[0].corpo)) for (const a of nos(rdn.corpo)) {
    const [t, v] = nos(a.corpo);
    if (OID(t) === "550403" || (!r && OID(t) === "55040a")) r = v.corpo.toString("utf8");
  }
  return r;
}
export function abre(der: Buffer) {
  const [tbs, alg, ass] = nos(nos(der)[0].corpo), c = nos(tbs.corpo), k = c[0].tag === 0xa0 ? 1 : 0;
  const [de, ate] = nos(c[k + 3].corpo).map(data), nomes: string[] = [];
  let autoridade = false;
  const ext = c.find((x) => x.tag === 0xa3);
  if (ext) for (const e of nos(nos(ext.corpo)[0].corpo)) {
    const p = nos(e.corpo), v = p[p.length - 1].corpo;
    if (OID(p[0]) === "551d11") for (const n of nos(nos(v)[0].corpo)) { if (n.tag === 0x82) nomes.push(n.corpo.toString("latin1").toLowerCase()); }
    if (OID(p[0]) === "551d13") autoridade = nos(nos(v)[0].corpo).some((x) => x.tag === 1 && x.corpo[0] !== 0);
  }
  return { tbs: tbs.tudo, hash: HASHES[OID(nos(alg.corpo)[0])], assinatura: ass.corpo.subarray(1), emissor: c[k + 2].tudo, dono: c[k + 4].tudo,
    de, ate, chave: c[k + 5].tudo, nomes, autoridade };
}
const chave = (der: Buffer) => createPublicKey({ key: der, format: "der", type: "spki" });
export type Raizes = Pick<ReturnType<typeof abre>, "dono" | "chave" | "de" | "ate">[];
/** A lista de autoridades que já vem no sistema (node:tls), em PEM. */
export const lista = (pems: readonly string[]): Raizes => pems.map((p) => abre(Buffer.from(p.replace(/-----[^-]+-----|\s/g, ""), "base64")));

/** Confere a corrente do certificado do servidor até uma autoridade da lista. Devolve o nome dela. */
export function confere(corrente: Buffer[], host: string, raizes: Raizes, agora = Date.now()) {
  const c = corrente.map(abre), nome = host.toLowerCase();
  const serve = (n: string) => n === nome || (n.startsWith("*.") && nome.split(".").slice(1).join(".") === n.slice(2));
  if (!c[0].nomes.some(serve)) throw new Error(`o certificado não é de ${host}`);
  for (let i = 0; i < c.length; i++) {
    const x = c[i], quem = texto(x.dono), vale = (y: { de: number; ate: number }) => agora >= y.de && agora <= y.ate;
    if (!vale(x)) throw new Error(`certificado fora da validade: ${quem}`);
    if (i && !x.autoridade) throw new Error(`${quem} não pode assinar certificados`);
    if (!x.hash) throw new Error(`assinatura não aceita em ${quem}`);
    const assinou = (y: { dono: Buffer; chave: Buffer }) => x.emissor.equals(y.dono) && verify(x.hash, x.tbs, chave(y.chave), x.assinatura);
    const r = raizes.find((y) => vale(y) && assinou(y));
    if (r) return texto(r.dono);
    if (!c[i + 1]) throw new Error(`raiz desconhecida: ${texto(x.emissor)}`);
    if (!assinou(c[i + 1])) throw new Error(`assinatura não confere: ${quem}`);
  }
  throw new Error("corrente vazia");
}

// ---------- conversa ----------
export async function conecta(canal: Canal, host: string, raizes: Raizes) {
  let sobra = Buffer.alloc(0), hs = Buffer.alloc(0), historico = Buffer.alloc(0);
  let decifra: ((t: number, b: Buffer) => Buffer) | null = null;
  async function registro(): Promise<{ tipo: number; corpo: Buffer } | null> {
    while (sobra.length < 5 || sobra.length < 5 + sobra.readUInt16BE(3)) {
      const b = await canal.ler();
      if (!b) { if (sobra.length) throw new Error("conexão cortada no meio"); return null; }
      sobra = junta(sobra, b);
    }
    const n = sobra.readUInt16BE(3), tipo = sobra[0];
    if (n > 18432) throw new Error("registro grande demais");
    let corpo = sobra.subarray(5, 5 + n);
    sobra = sobra.subarray(5 + n);
    if (decifra && tipo !== 20) corpo = decifra(tipo, corpo);
    if (tipo === 21 && !(corpo[0] === 1 && corpo[1] === 0)) throw new Error(`o servidor encerrou: alerta ${corpo[1]}`);
    return { tipo, corpo };
  }
  async function mensagem(espera: number): Promise<Buffer> {
    while (hs.length < 4 || hs.length < 4 + hs.readUIntBE(1, 3)) {
      const r = await registro();
      if (!r || r.tipo !== 22) throw new Error("aperto de mão interrompido");
      hs = junta(hs, r.corpo);
    }
    const n = 4 + hs.readUIntBE(1, 3), m = hs.subarray(0, n);
    hs = hs.subarray(n);
    if (m[0] !== espera) throw new Error(`mensagem ${m[0]} no lugar de ${espera}`);
    if (espera !== 20) historico = junta(historico, m);
    return m.subarray(4);
  }
  const msg = (t: number, b: Uint8Array) => junta(Buffer.from([t]), u24(b.length), b);
  const cru = (t: number, b: Uint8Array) => canal.escrever(junta(Buffer.from([t, 3, 3]), u16(b.length), b));

  const rc = randomBytes(32), nome = Buffer.from(host);
  const sni = junta(u16(nome.length + 3), Buffer.from([0]), u16(nome.length), nome);
  const algs = Buffer.from("0401050106010403", "hex");
  const ext = junta(u16(0), u16(sni.length), sni, u16(13), u16(algs.length + 2), u16(algs.length), algs);
  const ola = msg(1, junta(Buffer.from([3, 3]), rc, Buffer.from([0]), Buffer.from("0004009d00ff", "hex"), Buffer.from([1, 0]), u16(ext.length), ext));
  historico = ola;
  await cru(22, ola);

  const sh = await mensagem(2), rs = sh.subarray(2, 34), cifra = sh.readUInt16BE(35 + sh[34]);
  if (sh.readUInt16BE(0) !== 0x303 || cifra !== 0x9d) throw new Error("o servidor escolheu outra cifra");
  const ce = await mensagem(11), corrente: Buffer[] = [];
  for (let i = 3; i < ce.length;) { const n = ce.readUIntBE(i, 3); corrente.push(ce.subarray(i + 3, i + 3 + n)); i += 3 + n; }
  const raiz = confere(corrente, host, raizes);
  await mensagem(14);

  const pre = junta(Buffer.from([3, 3]), randomBytes(46));
  const pem = `-----BEGIN PUBLIC KEY-----\n${abre(corrente[0]).chave.toString("base64").match(/.{1,64}/g)!.join("\n")}\n-----END PUBLIC KEY-----\n`;   // o Deno só aceita em texto
  const enc = publicEncrypt({ key: pem, padding: constants.RSA_PKCS1_PADDING }, pre);
  const troca = msg(16, junta(u16(enc.length), enc));
  historico = junta(historico, troca);
  await cru(22, troca);
  await cru(20, Buffer.from([1]));
  const mestre = prf(pre, "master secret", junta(rc, rs), 48), k = prf(mestre, "key expansion", junta(rs, rc), 72);
  const [ck, sk, ci, si] = [k.subarray(0, 32), k.subarray(32, 64), k.subarray(64, 68), k.subarray(68, 72)];
  let nc = 0n, ns = 0n;
  const seq = (n: bigint) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(n); return b; };
  const aad = (n: bigint, t: number, tam: number) => junta(seq(n), Buffer.from([t, 3, 3]), u16(tam));
  const selado = async (t: number, b: Uint8Array) => {
    const e = seq(nc), c = createCipheriv("aes-256-gcm", ck, junta(ci, e));
    c.setAAD(aad(nc++, t, b.length));
    const x = junta(c.update(b), c.final());
    await cru(t, junta(e, x, c.getAuthTag()));
  };
  const fim = msg(20, prf(mestre, "client finished", hash(historico), 12));
  historico = junta(historico, fim);
  await selado(22, fim);

  let r = await registro();
  while (r && r.tipo === 22) {           // o servidor pode oferecer um tíquete de sessão, que não usamos
    historico = junta(historico, r.corpo);
    r = await registro();
  }
  if (!r || r.tipo !== 20) throw new Error("aperto de mão interrompido");
  decifra = (t, b) => {                    // qualquer byte trocado no caminho derruba a leitura aqui
    const d = createDecipheriv("aes-256-gcm", sk, junta(si, b.subarray(0, 8)));
    d.setAAD(aad(ns++, t, b.length - 24));
    d.setAuthTag(b.subarray(b.length - 16));
    return junta(d.update(b.subarray(8, b.length - 16)), d.final());
  };
  const prova = await mensagem(20);      // prova de que o servidor tem a chave do certificado
  if (!timingSafeEqual(prova, prf(mestre, "server finished", hash(historico), 12))) throw new Error("o servidor não provou a identidade");

  return {
    raiz, corrente,
    enviar: (b: Uint8Array) => selado(23, b),
    async receber(): Promise<Buffer | null> {
      for (;;) {
        const x = await registro();
        if (!x || x.tipo === 21) return null;
        if (x.tipo === 23) { if (x.corpo.length) return x.corpo; } else throw new Error("registro inesperado");
      }
    },
  };
}

export const abrir = async (b: Uint8Array) => Buffer.from(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());

export const fecha = async (b: Uint8Array) => Buffer.from(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());

/** Um pedido HTTP. Com formulário, vai como POST. O corpo volta como veio: comprimido, se o servidor comprimiu. */
export async function pede(canal: Canal, host: string, caminho: string, agente: string, raizes: Raizes, formulario = "", limite = 60_000_000) {
  try {
    const t = await conecta(canal, host, raizes);
    const cab0 = `Host: ${host}\r\nUser-Agent: ${agente}\r\nAccept: application/json\r\nAccept-Encoding: gzip\r\nConnection: close\r\n`;
    const corpo0 = Buffer.from(formulario);
    const p = Buffer.from(formulario ? `POST ${caminho} HTTP/1.1\r\n${cab0}Content-Type: application/x-www-form-urlencoded\r\nContent-Length: ${corpo0.length}\r\n\r\n` : `GET ${caminho} HTTP/1.1\r\n${cab0}\r\n`);
    for (let i = 0, b = junta(p, corpo0); i < b.length; i += 16000) await t.enviar(b.subarray(i, i + 16000));
    const partes: Buffer[] = [];
    let tam = 0, cab: string | null = null, b: Buffer | null;
    let resto = Buffer.alloc(0), falta = Infinity, pedacos = false, acabou = false;
    while (!acabou && (b = await t.receber())) {
      tam += b.length;
      if (tam > limite) throw new Error("resposta maior que o limite");
      if (cab === null) {
        resto = junta(resto, b);
        const i = resto.indexOf("\r\n\r\n");
        if (i < 0) continue;
        cab = resto.subarray(0, i).toString("latin1");
        b = resto.subarray(i + 4);
        pedacos = /^transfer-encoding:.*chunked/im.test(cab);
        const n = /^content-length:\s*(\d+)/im.exec(cab);
        if (!pedacos && n) falta = Number(n[1]);
      }
      partes.push(b);
      if (pedacos) acabou = b.subarray(-7).toString("latin1").endsWith("\r\n0\r\n\r\n") || b.toString("latin1") === "0\r\n\r\n";
      else if ((falta -= b.length) <= 0) acabou = true;
    }
    if (cab === null) throw new Error("resposta vazia");
    let corpo = junta(...partes);
    if (pedacos) {
      const p: Buffer[] = [];
      let i = 0, fechou = false;
      while (i < corpo.length) {
        const j = corpo.indexOf("\r\n", i), n = parseInt(corpo.subarray(i, j).toString("latin1"), 16);
        if (n === 0) { fechou = true; break; }
        if (!(n > 0) || j + 2 + n > corpo.length) break;
        p.push(corpo.subarray(j + 2, j + 2 + n));
        i = j + 4 + n;
      }
      if (!fechou) throw new Error("resposta cortada");
      corpo = junta(...p);
    } else if (falta !== Infinity && falta !== 0) throw new Error("resposta cortada");
    return { http: Number(cab.split(" ")[1]), cabecalho: cab, corpo, gzip: /^content-encoding:\s*gzip/im.test(cab), raiz: t.raiz };
  } finally {
    canal.fechar();
  }
}
