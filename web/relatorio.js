"use strict";
/* O relatório de um imóvel em PDF, montado no aparelho de quem consulta: letras, foto, desenho e, dentro do arquivo, a prova que refaz todas as contas.
   Nada é enviado a ninguém. O PDF leva a ordem de leitura e a descrição da imagem, para quem usa leitor de tela. */
const Relatorio = (() => {
  const LARG = 595.28, ALT = 841.89, M = 46, UTIL = LARG - 2 * M, PE = ALT - 54;
  const COR = { tinta: "0e2620", tinta2: "49615a", fio: "c3d0c9", brasa: "bb3118", sol: "b87400", mata: "17724a", branco: "ffffff", noite: "0c2229", papel: "eff4f0" };
  const latin = s => Uint8Array.from(s, c => c.charCodeAt(0) & 255), n2 = v => (+v.toFixed(2)).toString(), rgb = h => [0, 2, 4].map(i => n2(parseInt(h.slice(i, i + 2), 16) / 255)).join(" ");
  const passa = async (b, T, f) => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new T(f))).arrayBuffer());
  const aperta = b => passa(b, CompressionStream, "deflate"), solta = b => passa(b, DecompressionStream, "deflate");
  const utf16 = s => "<FEFF" + Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, "0")).join("") + ">", nomeado = s => `(${s.replace(/[\\()]/g, "\\$&")})`;

  /* Abre um .woff: devolve a letra pronta para o PDF, o desenho de cada caractere e a largura dele. */
  async function letra(woff) {
    const b = new Uint8Array(woff), v = new DataView(b.buffer, b.byteOffset), T = {};
    for (let i = 0; i < v.getUint16(12); i++) { const p = 44 + 20 * i, d = b.subarray(v.getUint32(p + 4), v.getUint32(p + 4) + v.getUint32(p + 8)); T[String.fromCharCode(...b.subarray(p, p + 4))] = { soma: v.getUint32(p + 16), d: d.length < v.getUint32(p + 12) ? await solta(d) : d } }
    const vista = t => new DataView(T[t].d.buffer, T[t].d.byteOffset, T[t].d.length), em = vista("head").getUint16(18), hh = vista("hhea"), k = hh.getUint16(34), hm = vista("hmtx"), cm = vista("cmap"), mapa = new Map();
    for (let i = 0; i < cm.getUint16(2); i++) { const o = cm.getUint32(8 + 8 * i); if (cm.getUint16(4 + 8 * i) !== 3 || cm.getUint16(o) !== 4) continue; const s = cm.getUint16(o + 6) / 2;
      for (let j = 0; j < s; j++) { const fim = cm.getUint16(o + 14 + 2 * j), ini = cm.getUint16(o + 16 + 2 * s + 2 * j), dl = cm.getInt16(o + 16 + 4 * s + 2 * j), q = o + 16 + 6 * s + 2 * j, ro = cm.getUint16(q); for (let c = ini; c <= fim && c < 0xffff; c++) { const g = ro ? cm.getUint16(q + ro + 2 * (c - ini)) : c; if (g) mapa.set(c, ro ? g + dl & 0xffff : c + dl & 0xffff) } } }
    const usa = ["cvt ", "fpgm", "glyf", "head", "hhea", "hmtx", "loca", "maxp", "prep"].filter(t => T[t]), cab = new DataView(new ArrayBuffer(12 + 16 * usa.length)); let o = 12 + 16 * usa.length; const partes = [];
    cab.setUint32(0, 0x10000); cab.setUint16(4, usa.length); const e = Math.floor(Math.log2(usa.length)); cab.setUint16(6, 16 * 2 ** e); cab.setUint16(8, e); cab.setUint16(10, 16 * (usa.length - 2 ** e));
    usa.forEach((t, i) => { const p = 12 + 16 * i, d = T[t].d; for (let j = 0; j < 4; j++) cab.setUint8(p + j, t.charCodeAt(j)); cab.setUint32(p + 4, T[t].soma); cab.setUint32(p + 8, o); cab.setUint32(p + 12, d.length); partes.push(d, new Uint8Array(-d.length & 3)); o += d.length + (-d.length & 3) });
    const lar = g => hm.getUint16(4 * Math.min(g, k - 1)) / em, glifo = c => mapa.get(c) ?? mapa.get(63) ?? 0;
    return { ttf: junta([new Uint8Array(cab.buffer), ...partes]), lar, glifo, sobe: hh.getInt16(4) / em, desce: hh.getInt16(6) / em, caixa: [36, 38, 40, 42].map(p => Math.round(vista("head").getInt16(p) / em * 1000)), usados: new Map() };
  }
  const junta = l => { const r = new Uint8Array(l.reduce((t, x) => t + x.length, 0)); let i = 0; for (const x of l) { r.set(x, i); i += x.length } return r };

  /* Uma folha que se escreve de cima para baixo. Tudo o que tem sentido entra num bloco com papel (título, parágrafo, célula); o resto é enfeite. */
  function caderno(F, ar) {
    const pags = [], raiz = { t: "Document", f: [] }, fotos = [], links = []; let pg, y = 0, pai = raiz, dentro = false;
    const nova = () => { pg = { ops: [], elos: [], notas: [] }; pags.push(pg); y = M }, op = s => pg.ops.push(s), enfeite = f => { if (dentro) return f(); op("/Artifact BMC"); f(); op("EMC") };
    const larg = (t, f, s) => { let r = 0; for (const c of t) r += F[f].lar(F[f].glifo(c.codePointAt(0))); return r * s };
    function quebra(t, f, s, w) {
      const r = []; for (const par of String(t).split("\n")) { let l = ""; for (let p of par.split(" ")) { while (larg(p, f, s) > w) { let k = p.length; while (k > 1 && larg(p.slice(0, k), f, s) > w) k--; if (l) { r.push(l); l = "" } r.push(p.slice(0, k)); p = p.slice(k) } const x = l ? l + " " + p : p; if (larg(x, f, s) > w && l) { r.push(l); l = p } else l = x } r.push(l) } return r;
    }
    const escreve = (t, x, yy, f, s, cor) => { let h = ""; for (const c of t) { const g = F[f].glifo(c.codePointAt(0)); F[f].usados.set(g, c); h += g.toString(16).padStart(4, "0") } op(`BT /${f} ${n2(s)} Tf ${rgb(cor)} rg ${n2(x)} ${n2(ALT - yy)} Td <${h}> Tj ET`) };
    function bloco(t, f, mais = {}) { const e = { t, pg, id: pg.elos.length, ...mais }; pg.elos.push(e); pai.f.push(e); op(`/${t} <</MCID ${e.id}>> BDC`); dentro = true; f(); dentro = false; op("EMC"); return e }
    const grupo = (t, f) => { const e = { t, f: [] }, antes = pai; antes.f.push(e); pai = e; f(); pai = antes };
    /* escreve um texto numa coluna e devolve onde ele acabou */
    function texto(t, { x = M, w = UTIL, f = "T", s = 10.5, cor = COR.tinta, alt = 1.4, em = y, tag = "P" } = {}) { const l = quebra(t, f, s, w); bloco(tag, () => l.forEach((k, i) => escreve(k, x, em + s * .98 + i * s * alt, f, s, cor))); return em + l.length * s * alt }
    /* uma abertura em negrito e o resto do parágrafo na mesma linha */
    function misto(a, b, { x = M, w = UTIL, s = 10.2, alt = 1.4, em = y, tag = "P" } = {}) {
      const ls = [[]]; let p = 0; for (const [t, f] of [[a, "N"], [b, "T"]]) for (const k of t.split(" ")) { const l = larg(k, f, s), e = p ? larg(" ", "T", s) : 0; if (p + e + l > w && p) { ls.push([]); p = 0 } const at = p ? p + e : 0; ls.at(-1).push([k, f, at]); p = at + l }
      const corre = l => l.reduce((r, [k, f, at]) => { const u = r.at(-1); if (u && u[1] === f) u[0] += " " + k; else r.push([k, f, at]); return r }, []); if (em != null) bloco(tag, () => ls.forEach((l, i) => corre(l).forEach(([k, f, at], j, r) => escreve(j < r.length - 1 ? k + " " : k, x + at, em + s * .98 + i * s * alt, f, s, COR.tinta)))); return (em ?? 0) + ls.length * s * alt;
    }
    const cabe = h => { if (y + h > PE) nova() };
    nova();
    return { get y() { return y }, set y(v) { y = v }, get pagina() { return pg }, pags, raiz, fotos, nova, op, enfeite, larg, quebra, escreve, bloco, grupo, texto, misto, cabe,
      reta: (x, yy, w, cor = COR.fio, g = .7) => enfeite(() => op(`${rgb(cor)} RG ${g} w ${n2(x)} ${n2(ALT - yy)} m ${n2(x + w)} ${n2(ALT - yy)} l S`)),
      foto: (jpg, w, h) => fotos.push({ jpg, w, h }) - 1, elo: (e, x, yy, w, h, url) => { pg.notas.push({ e, x, y: yy, w, h, url }) },
      titulo(t, { s = 15, antes = 20 * ar, com = 60, tag = "H2" } = {}) { if (y > M + 4) y += antes; cabe(s * 1.3 + com); y = this.texto(t, { f: "C", s, alt: 1.15, tag }) + 6 } };
  }

  /* Os sinais: a forma já diz o que é, sem depender da cor. */
  function sinal(D, tom, x, y, r) {
    const cor = { ruim: COR.brasa, atencao: COR.brasa, aviso: COR.sol, certo: COR.mata, ok: COR.mata }[tom] || COR.tinta2, Y = v => n2(ALT - v), k = .5523 * r, cx = x + r, cy = y + r;
    D.op(`${rgb(cor)} rg ${n2(cx - r)} ${Y(cy)} m ${n2(cx - r)} ${Y(cy - k)} ${n2(cx - k)} ${Y(cy - r)} ${n2(cx)} ${Y(cy - r)} c ${n2(cx + k)} ${Y(cy - r)} ${n2(cx + r)} ${Y(cy - k)} ${n2(cx + r)} ${Y(cy)} c ${n2(cx + r)} ${Y(cy + k)} ${n2(cx + k)} ${Y(cy + r)} ${n2(cx)} ${Y(cy + r)} c ${n2(cx - k)} ${Y(cy + r)} ${n2(cx - r)} ${Y(cy + k)} ${n2(cx - r)} ${Y(cy)} c f`);
    D.op(`1 1 1 RG ${n2(r * .27)} w 1 J 1 j`); if (tom === "certo" || tom === "ok") D.op(`${n2(cx - r * .45)} ${Y(cy + r * .04)} m ${n2(cx - r * .1)} ${Y(cy + r * .38)} l ${n2(cx + r * .48)} ${Y(cy - r * .34)} l S`);
    else if (tom === "nada") D.op(`${n2(cx - r * .42)} ${Y(cy)} m ${n2(cx + r * .42)} ${Y(cy)} l S`); else if (tom === "info") D.op(`${n2(cx)} ${Y(cy - r * .08)} m ${n2(cx)} ${Y(cy + r * .5)} l S ${n2(cx)} ${Y(cy - r * .5)} m ${n2(cx)} ${Y(cy - r * .501)} l S`); else D.op(`${n2(cx)} ${Y(cy - r * .5)} m ${n2(cx)} ${Y(cy + r * .08)} l S ${n2(cx)} ${Y(cy + r * .5)} m ${n2(cx)} ${Y(cy + r * .501)} l S`); D.op("0 J 0 j");
  }

  /* A foto de satélite e, por cima, os contornos em traço de verdade, que não borram na impressão. */
  async function mapa(D, S, { pols, velho, formas = {} }, x, y, w, h, guarda, ano = 2025) {
    const cx = S.limites([...pols, ...(velho || [])]), v = S.enquadrar(cx, w, h), E = 256 * 2 ** v.z, k = 2.6, z = Math.max(2, Math.min(14, Math.round(v.z + Math.log2(k)))), n = 2 ** z, px = lo => (S.X(lo) - v.x) * E + w / 2, py = la => (S.Y(la) - v.y) * E + h / 2; let tem = false, cor = [COR.tinta, COR.tinta2];
    if (guarda.foto) tem = true; else if (typeof document !== "undefined") {
      const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k); const g = c.getContext("2d"); g.fillStyle = "#0a1a16"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high"; const pede = [];
      for (let i = Math.floor((v.x - w / 2 / E) * n); i <= Math.floor((v.x + w / 2 / E) * n); i++) for (let j = Math.floor((v.y - h / 2 / E) * n); j <= Math.floor((v.y + h / 2 / E) * n); j++) pede.push(new Promise(f => { const im = new Image(), t = E / n * k; im.crossOrigin = "anonymous"; im.onload = () => { g.drawImage(im, ((i / n - v.x) * E + w / 2) * k, ((j / n - v.y) * E + h / 2) * k, t + .7, t + .7); f(1) }; im.onerror = () => f(0); im.src = S.ladrilho(ano, z, i, j); setTimeout(() => f(0), 15000) }));
      const l = await Promise.all(pede); tem = l.every(Boolean); if (tem) guarda.foto = [new Uint8Array(await (await new Promise(f => c.toBlob(f, "image/jpeg", .86))).arrayBuffer()), c.width, c.height];
    }
    if (tem) { D.op(`q ${n2(w)} 0 0 ${n2(h)} ${n2(x)} ${n2(ALT - y - h)} cm /Im${D.foto(...guarda.foto)} Do Q`); cor = [COR.branco, COR.branco] }
    if (!tem) D.op(`${rgb(COR.papel)} rg ${n2(x)} ${n2(ALT - y - h)} ${n2(w)} ${n2(h)} re f`);
    const via = ps => ps.flat().map(a => a.map(([lo, la], i) => `${n2(x + px(lo))} ${n2(ALT - y - py(la))} ${i ? "l" : "m"}`).join(" ") + " h").join(" "), traco = (ps, c, g, dash = "[] 0") => D.op(`${rgb(c)} RG ${g} w ${dash} d ${via(ps)} S`);
    D.op(`q ${n2(x)} ${n2(ALT - y - h)} ${n2(w)} ${n2(h)} re W n 1 j`);
    if (formas.reserva) traco(formas.reserva, tem ? "a6f04a" : COR.mata, 1.2); if (formas.app) traco(formas.app, tem ? "38bdf8" : "1d6fa5", 1.1); if (formas.desmate) traco(formas.desmate.flatMap(q => q[1]), tem ? "ffc84a" : COR.sol, 1.1); if (velho) traco(velho, cor[1], 1.1, "[4 3] 0"); traco(pols, tem ? "000000" : COR.papel, 3.4); traco(pols, cor[0], 1.9); if (formas.embargo) traco(formas.embargo.flatMap(q => q[1]), tem ? "ff4a2e" : COR.brasa, 1.5);
    const m = 40075016.7 * Math.cos(S.LAT(v.y) * Math.PI / 180) / E, r = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000].filter(q => q / m <= w * .3).at(-1) || 20, cr = r < 1000 ? `${r} m` : `${r / 1000} km`;
    D.op(`${rgb(COR.noite)} rg ${n2(x)} ${n2(ALT - y - h)} ${n2(r / m + 22 + D.larg(cr, "T", 8))} 17 re f ${rgb(cor[0] === COR.branco ? COR.branco : COR.branco)} RG 1.2 w ${n2(x + 8)} ${n2(ALT - y - h + 10)} m ${n2(x + 8)} ${n2(ALT - y - h + 7)} l ${n2(x + 8 + r / m)} ${n2(ALT - y - h + 7)} l ${n2(x + 8 + r / m)} ${n2(ALT - y - h + 10)} l S Q`); D.escreve(cr, x + 14 + r / m, y + h - 6, "T", 8, COR.branco);
    return tem;
  }

  /* d: o que a tela já sabe do imóvel, em palavras (ver relatorio() em entrada.js). */
  async function montar(d, { letras, satelite, qr }) {
    const F = { T: await letra(letras.texto), N: await letra(letras.forte), C: await letra(letras.titulo) }, guarda = {}; let D = await escrever(d, F, 1, { satelite, qr, guarda });
    if (D.pags.length > 2 && D.y < ALT * .45) { const E = await escrever(d, F, .5, { satelite, qr, guarda }); if (E.pags.length < D.pags.length) D = E }      // a última folha quase vazia: tenta de novo com tudo mais junto
    D.pags.forEach((p, i) => p.rodape = [d.rodape, `${d.final}, página ${i + 1} de ${D.pags.length}`]); return fecha(D, F, d);
  }
  /* O símbolo: o lote de hoje, cheio, e os dias guardados em volta. */
  const MARCA = [["7dbb9a", "19 80 77 25 220 50 235 192 218 196 204 64 83 43 20 102"], ["17724a", "22 134 91 70 181 86 194 201 177 204 166 100 96 88 23 156"], ["e08a00", "28 235 25 189 104 115 143 122 152 209"]];
  const simbolo = (D, x, y, t) => MARCA.forEach(([cor, p]) => { const v = p.split(" "), k = t / 244, c = i => `${n2(x + (v[i] - 6) * k)} ${n2(ALT - y - (v[i + 1] - 6) * k)}`; D.op(`${rgb(cor)} rg ${rgb(cor)} RG ${n2(9 * k)} w 1 j ${c(0)} m ${v.map((_, i) => i && i % 2 === 0 ? c(i) + " l" : "").join(" ")} b`) });

  async function escrever(d, F, ar, { satelite, qr, guarda }) {
    const D = caderno(F, ar), G = COR.tinta2, S = ar < 1 ? 9.8 : 10.2;
    D.enfeite(() => simbolo(D, M, M - 4, 25)); D.bloco("P", () => D.escreve("NossoCAR", M + 31, M + 14.5, "C", 19, COR.tinta)); const cab = `Relatório de consulta ao CAR`, feito = `Feito em ${d.feito}`;
    D.bloco("P", () => { D.escreve(cab, LARG - M - D.larg(cab, "N", 9.5), M + 5, "N", 9.5, COR.tinta); D.escreve(feito, LARG - M - D.larg(feito, "T", 9.5), M + 18, "T", 9.5, G) });
    D.y = M + 38; D.enfeite(() => sinal(D, d.tom, M, D.y + 4, 15)); D.y = D.texto(d.titulo.replace(/\n/g, " "), { x: M + 42, w: UTIL - 42, f: "C", s: 34, alt: 1.08, tag: "H1" }) + 9; D.y = D.texto(d.resumo, { s: 12.5, alt: 1.42 }) + 16;

    const topo = D.y, wm = 288, hm = ar < 1 ? 206 : 228, xd = M + wm + 22, wd = UTIL - wm - 22; let foto = false, ym = topo;
    let yd = topo - 2; for (const [a, b] of d.dados) { yd = D.texto(a, { em: yd, x: d.pols ? xd : M, w: d.pols ? wd : UTIL, s: 8.8, cor: G, alt: 1.3 }); yd = D.texto(b, { em: yd, x: d.pols ? xd : M, w: d.pols ? wd : UTIL, s: 10.5, alt: 1.32 }) + 6.5 }
    if (d.pols) {
      const e = D.bloco("Figure", () => { }, {}); D.pagina.ops.splice(-1, 1); foto = await mapa(D, satelite, d, M, topo, wm, hm, guarda); D.op("EMC"); e.alt = `Mapa com o contorno do imóvel${foto ? " sobre a foto de satélite de 2025" : ""}.${d.formas?.embargo ? " A área embargada pelo Ibama está marcada." : ""}${d.velho ? " Uma linha tracejada mostra o contorno anterior." : ""}${d.formas?.reserva || d.formas?.app ? " A reserva legal e a APP declaradas aparecem em linhas próprias." : ""}`; ym = topo + hm + 6;
      const leg = [[foto ? "ffffff" : COR.tinta, "Imóvel hoje"], d.velho && [foto ? "ffffff" : COR.tinta2, "Contorno anterior", 1], d.formas?.embargo && [foto ? "ff4a2e" : COR.brasa, "Embargo do Ibama"], d.formas?.desmate && [foto ? "ffc84a" : COR.sol, "Derrubada após julho de 2019"], d.formas?.reserva && [foto ? "a6f04a" : COR.mata, "Reserva legal"], d.formas?.app && [foto ? "38bdf8" : "1d6fa5", "APP"]].filter(Boolean); let lx = M, ly = ym;
      for (const [c, t, tr] of leg) { const w = 23 + D.larg(t, "T", 8.4) + 9; if (lx + w > M + wm + 14) { lx = M; ly += 14 } D.enfeite(() => D.op(`${foto ? `${rgb(COR.noite)} rg ${n2(lx)} ${n2(ALT - ly - 10)} 18 9 re f` : ""} ${rgb(c)} RG 1.7 w ${tr ? "[3 2] 0 d" : "[] 0 d"} ${n2(lx + 2)} ${n2(ALT - ly - 5.5)} m ${n2(lx + 16)} ${n2(ALT - ly - 5.5)} l S [] 0 d`)); D.bloco("P", () => D.escreve(t, lx + 22, ly + 8.4, "T", 8.4, COR.tinta)); lx += w }
      ym = ly + 16; if (foto) ym = D.texto(d.credito, { em: ym, w: ym > yd ? UTIL : wm, s: 6.8, cor: G, alt: 1.35 }) + 2;
    }
    D.y = Math.max(ym, yd);

    const meio = (UTIL - 26) / 2, alto = Math.max(...[d.muda, d.quem].map(t => D.quebra(t, "T", 10.5, meio).length)) * 14.7 + 24; D.cabe(alto + 14); D.y += 4 + 8 * ar; const yc = D.y; let fim = 0;
    [["O que isso muda", d.muda], ["Quem precisa agir", d.quem]].forEach(([a, b], i) => { const x = M + i * (meio + 26), q = D.texto(a, { em: yc, x, w: meio, f: "C", s: 15, alt: 1.15, tag: "H2" }) + 5; fim = Math.max(fim, D.texto(b, { em: q, x, w: meio })) }); D.y = fim;
    if (d.achados.length) { D.titulo("O que encontramos", { antes: 6 + 10 * ar }); for (const [tom, t, b, f] of d.achados) { D.cabe(34); const y0 = D.y; D.enfeite(() => sinal(D, tom, M, y0 + 1.6, 5.4)); const l = D.larg(t, "N", 10.8) + 8, fio = D.larg(f, "T", 8.8); D.bloco("P", () => { D.escreve(t, M + 19, y0 + 10.6, "N", 10.8, COR.tinta); if (19 + l + fio < UTIL) D.escreve(f, LARG - M - fio, y0 + 10.6, "T", 8.8, G) }); D.y = y0 + 15; if (b) D.y = D.texto(b, { x: M + 19, w: UTIL - 19, s: 10.5 }); D.y += 5 } }

    /* A prova fica na primeira página quando cabe; senão, fecha o relatório. */
    const lado = 88, xt = M + lado + 20, wt = UTIL - lado - 20, itens = d.prova.itens, mede = 26 + Math.max(lado, itens.reduce((t, [a, b]) => t + D.misto(a, b, { w: wt, s: 9.6, alt: 1.36, em: null }) + 4, 0));
    const provar = () => {
      D.y = D.texto("Este relatório pode ser conferido", { f: "C", s: 15, alt: 1.15, tag: "H2" }) + 8; const yq = D.y, m = qr.gerar(d.prova.url), u = lado / m.length;
      const e = D.bloco("Link", () => { D.op(`0 0 0 rg`); m.forEach((l, j) => { for (let i = 0; i < l.length; i++) if (l[i]) { let k = i; while (l[k + 1]) k++; D.op(`${n2(M + i * u)} ${n2(ALT - yq - (j + 1) * u)} ${n2((k - i + 1) * u + .05)} ${n2(u + .05)} re`); i = k } }); D.op("f") }, { alt: "Código QR que abre a consulta deste imóvel no site" }); D.elo(e, M, yq, lado, lado, d.prova.url);
      let yt = yq - 3; for (const [a, b] of itens) yt = D.misto(a, b, { em: yt, x: xt, w: wt, s: 9.6, alt: 1.36 }) + 4; D.y = Math.max(yt, yq + lado);
    };
    const cedo = D.pags.length < 2 && D.y + 14 + mede <= PE; if (cedo) { D.y = Math.max(D.y + 14, PE - mede); provar() }

    /* a lista inteira, inclusive o que deu "não": quem lê o papel sabe o que foi olhado */
    if (D.pags.length < 2) D.nova(); D.titulo("Tudo o que conferimos", { s: 19, com: 120 }); const col = [M + 19, M + 214, M + 352], lc = [188, 130, UTIL - 352];
    D.grupo("Table", () => {
      D.grupo("TR", () => ["Consulta", "Resultado", "Fonte e data"].forEach((t, i) => D.texto(t, { x: col[i], w: lc[i], s: 8.8, cor: G, tag: "TH" }))); D.y += 15; D.reta(M, D.y, UTIL, COR.tinta, .9);
      for (const [a, b, ok, f] of d.conferidos) { const n = Math.max(...[[a, "N"], [b, "T"], [f, "T"]].map(([t, l], i) => D.quebra(t, l, 10, lc[i]).length)), h = n * 13.4 + 8.5 - (1 - ar) * 5; D.cabe(h); const y0 = D.y + 4 - (1 - ar) * 2.5; D.enfeite(() => sinal(D, typeof ok === "string" ? ok : ok === true ? "ok" : ok === false ? /^Derrubada/.test(a) ? "aviso" : "ruim" : "nada", M, y0 + 1.2, 5.2)); D.grupo("TR", () => { D.texto(a, { em: y0, x: col[0], w: lc[0], s: 10, f: "N", alt: 1.34, tag: "TD" }); D.texto(b, { em: y0, x: col[1], w: lc[1], s: 10, alt: 1.34, tag: "TD" }); D.texto(f, { em: y0, x: col[2], w: lc[2], s: 9.2, cor: G, alt: 1.456, tag: "TD" }) }); D.y += h; D.reta(M, D.y, UTIL) }
    });
    if (d.pontos.length) { D.titulo("Detalhes do que pede atenção"); for (const [a, b] of d.pontos) { D.cabe(48); D.y = D.texto(a, { f: "N", s: S + .3 }); D.y = D.texto(b, { s: S }) + 6 * ar } }
    if (d.historia.length) { D.titulo("O que mudou neste cadastro"); for (const [a, b] of d.historia) { D.cabe(40); D.y = D.texto(a, { f: "N", s: S + .3 }); D.y = D.texto(b, { s: S }) + 6 * ar } }
    if (d.tempo) { D.titulo("A história desta terra", { com: 60 }); for (const [a, b, t] of d.tempo.datas) { D.cabe(38); D.y = D.misto(`${a}.`, b, { s: S + .3 }); D.y = D.texto(t, { s: S }) + 5 * ar } D.cabe(40); D.y = D.texto(d.tempo.nota, { s: 9, cor: G }) + 4 * ar }
    D.titulo("O que este relatório não confere", { com: 80 }); D.grupo("L", () => { for (const [a, b] of d.fora) { D.cabe(D.misto(a, b, { w: UTIL - 12, em: null })); const y0 = D.y; D.enfeite(() => D.op(`${rgb(COR.tinta)} rg ${n2(M + 1)} ${n2(ALT - y0 - 8.4)} 3 3 re f`)); D.y = D.misto(a, b, { x: M + 12, w: UTIL - 12, s: S, tag: "LI" }) + 3 * ar } });

    if (!cedo) { D.y += 22 * ar; D.cabe(mede); provar() }
    return D;
  }

  /* Escreve o arquivo: páginas, letras, fotos, ordem de leitura e o anexo com a prova. */
  async function fecha(D, F, d) {
    const ob = [], novo = () => ob.push(null) && ob.length, poe = (i, s) => (ob[i - 1] = typeof s === "string" ? latin(s) : s, i), fluxo = async (i, dic, b, cru) => { const c = cru ? b : await aperta(b); return poe(i, junta([latin(`<<${dic}${cru ? "" : "/Filter/FlateDecode"}/Length ${c.length}>>\nstream\n`), c, latin("\nendstream")])) };
    const cat = novo(), arv = novo(), rec = novo(), raiz = novo(), pais = novo(), info = novo(), anexo = novo(), ficha = novo(), idp = D.pags.map(() => novo());
    /* rodapé: por último, porque só agora se sabe quantas páginas são */
    for (const p of D.pags) { const [a, b] = p.rodape, l = (t, x, y) => { let h = ""; for (const c of t) { const g = F.T.glifo(c.codePointAt(0)); F.T.usados.set(g, c); h += g.toString(16).padStart(4, "0") } p.ops.push(`BT /T 8 Tf ${rgb(COR.tinta2)} rg ${n2(x)} ${n2(y)} Td <${h}> Tj ET`) }; p.ops.push("/Artifact BMC", `${rgb(COR.fio)} RG .7 w ${M} 44 m ${n2(LARG - M)} 44 l S`); l(a, M, 31); l(b, LARG - M - D.larg(b, "T", 8), 31); p.ops.push("EMC") }
    const idf = {}; for (const [k, f] of Object.entries(F)) {
      const [a, b, c, t, u] = [novo(), novo(), novo(), novo(), novo()], g = [...f.usados.keys()].sort((x, y) => x - y), nome = `NossoCAR+${{ T: "Texto", N: "Forte", C: "Titulo" }[k]}`, mil = v => Math.round(v * 1000); idf[k] = a;
      poe(a, `<</Type/Font/Subtype/Type0/BaseFont/${nome}/Encoding/Identity-H/DescendantFonts[${b} 0 R]/ToUnicode ${u} 0 R>>`); poe(b, `<</Type/Font/Subtype/CIDFontType2/BaseFont/${nome}/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/FontDescriptor ${c} 0 R/CIDToGIDMap/Identity/DW 500/W[${g.map(x => `${x}[${mil(f.lar(x))}]`).join("")}]>>`);
      poe(c, `<</Type/FontDescriptor/FontName/${nome}/Flags 32/FontBBox[${f.caixa.join(" ")}]/ItalicAngle 0/Ascent ${mil(f.sobe)}/Descent ${mil(f.desce)}/CapHeight 700/StemV ${k === "T" ? 80 : 130}/FontFile2 ${t} 0 R>>`); await fluxo(t, `/Length1 ${f.ttf.length}`, f.ttf);
      const h4 = v => v.toString(16).padStart(4, "0"), pares = g.map(x => `<${h4(x)}> <${h4(f.usados.get(x).codePointAt(0))}>`), lotes = []; for (let i = 0; i < pares.length; i += 100) lotes.push(`${Math.min(100, pares.length - i)} beginbfchar\n${pares.slice(i, i + 100).join("\n")}\nendbfchar`);
      await fluxo(u, "", latin(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo <</Registry(Adobe)/Ordering(UCS)/Supplement 0>> def /CMapName/Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <0000> <ffff> endcodespacerange\n${lotes.join("\n")}\nendcmap CMapName currentdict /CMap defineresource pop end end`));
    }
    const idi = []; for (const f of D.fotos) idi.push(await fluxo(novo(), `/Type/XObject/Subtype/Image/Width ${f.w}/Height ${f.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode`, f.jpg, true));
    poe(rec, `<</Font<<${Object.entries(idf).map(([k, i]) => `/${k} ${i} 0 R`).join("")}>>/XObject<<${idi.map((i, k) => `/Im${k} ${i} 0 R`).join("")}>>>>`);
    const numera = e => { e.ob = novo(); e.f?.forEach(numera) }; numera(D.raiz); let extra = D.pags.length; const elosDe = [];
    for (const [k, p] of D.pags.entries()) { const c = await fluxo(novo(), "", latin(p.ops.join("\n"))), an = p.notas.map(a => { a.ob = novo(); a.n = extra++; a.e.nota = a.ob; elosDe.push([a.n, a.e.ob]); return poe(a.ob, `<</Type/Annot/Subtype/Link/Rect[${n2(a.x)} ${n2(ALT - a.y - a.h)} ${n2(a.x + a.w)} ${n2(ALT - a.y)}]/Border[0 0 0]/StructParent ${a.n}/Contents ${utf16(a.e.alt)}/A<</S/URI/URI ${nomeado(a.url)}>>>>`) }); poe(idp[k], `<</Type/Page/Parent ${arv} 0 R/MediaBox[0 0 ${LARG} ${ALT}]/Resources ${rec} 0 R/Contents ${c} 0 R/StructParents ${k}/Tabs/S${an.length ? `/Annots[${an.map(i => `${i} 0 R`).join(" ")}]` : ""}>>`) }
    const pagina = p => idp[D.pags.indexOf(p)], ordena = (e, dono) => { const filhos = e.f ? e.f.map(x => `${x.ob} 0 R`).join(" ") : e.nota ? `${e.id} <</Type/OBJR/Obj ${e.nota} 0 R>>` : e.id; poe(e.ob, `<</Type/StructElem/S/${e.t}/P ${dono} 0 R${e.pg ? `/Pg ${pagina(e.pg)} 0 R` : ""}${e.alt ? `/Alt ${utf16(e.alt)}` : ""}${e.t === "TH" ? "/A<</O/Table/Scope/Column>>" : ""}/K[${filhos}]>>`); e.f?.forEach(x => ordena(x, e.ob)) }; ordena(D.raiz, raiz);
    poe(pais, `<</Nums[${D.pags.map((p, k) => `${k}[${p.elos.map(e => `${e.ob} 0 R`).join(" ")}]`).join("")}${elosDe.map(([n, o]) => ` ${n} ${o} 0 R`).join("")}]>>`); poe(raiz, `<</Type/StructTreeRoot/K ${D.raiz.ob} 0 R/ParentTree ${pais} 0 R/ParentTreeNextKey ${extra}>>`);
    /* a prova vai anexada e marcada, para "Conferir um comprovante" achar dentro do PDF */
    const nome = "nossocar-comprovante.json"; await fluxo(anexo, "/Type/EmbeddedFile/Subtype/application#2Fjson/NossoCAR/Comprovante", new TextEncoder().encode(JSON.stringify(d.prova.dados))); poe(ficha, `<</Type/Filespec/F${nomeado(nome)}/UF${nomeado(nome)}/Desc ${utf16("Prova dos dados deste relatório, para conferir em nossocar.github.io/nossocar")}/AFRelationship/Data/EF<</F ${anexo} 0 R/UF ${anexo} 0 R>>>>`);
    poe(info, `<</Title ${utf16(d.nome)}/Producer(NossoCAR)/Creator(NossoCAR)/CreationDate(D:${d.criado})>>`); poe(arv, `<</Type/Pages/Kids[${idp.map(i => `${i} 0 R`).join(" ")}]/Count ${idp.length}>>`);
    poe(cat, `<</Type/Catalog/Pages ${arv} 0 R/Lang(pt-BR)/MarkInfo<</Marked true>>/StructTreeRoot ${raiz} 0 R/ViewerPreferences<</DisplayDocTitle true>>/Names<</EmbeddedFiles<</Names[${nomeado(nome)} ${ficha} 0 R]>>>>/AF[${ficha} 0 R]>>`);
    const partes = [latin("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")], lugar = []; let t = partes[0].length; ob.forEach((b, i) => { const c = latin(`${i + 1} 0 obj\n`), f = latin("\nendobj\n"); lugar.push(t); partes.push(c, b, f); t += c.length + b.length + f.length });
    partes.push(latin(`xref\n0 ${ob.length + 1}\n0000000000 65535 f \n${lugar.map(x => `${String(x).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${ob.length + 1}/Root ${cat} 0 R/Info ${info} 0 R>>\nstartxref\n${t}\n%%EOF\n`)); return junta(partes);
  }

  /* Acha a prova dentro de um PDF nosso. Devolve o texto dela, ou null. */
  async function prova(bytes) {
    const s = Array.from({ length: Math.ceil(bytes.length / 8192) }, (_, i) => String.fromCharCode(...bytes.subarray(i * 8192, i * 8192 + 8192))).join(""), m = /\/NossoCAR\/Comprovante[^>]*?\/Length (\d+)>>\r?\nstream\r?\n/.exec(s); if (!s.startsWith("%PDF") || !m) return null;
    const a = m.index + m[0].length; return new TextDecoder().decode(await solta(bytes.subarray(a, a + +m[1])));
  }
  return { montar, prova };
})();
if (typeof module !== "undefined") module.exports = Relatorio;
