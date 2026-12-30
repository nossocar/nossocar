"use strict";
/* O chão visto de cima: as mesmas fotos da ficha (ver FOTO em satelite.js), desenhadas em duas telas, 2025 e 2018, para comparar.
   Enquanto a foto certa não chega, aparece a mais larga que já está no aparelho. */
const Chao = (() => {
  const MUNDO = 40075016.68557849, MAIOR = 14;
  const X = lon => lon * MUNDO / 360, Y = lat => { const s = Math.sin(lat * Math.PI / 180); return Math.log((1 + s) / (1 - s)) * MUNDO / (4 * Math.PI) };
  const LON = x => x * 360 / MUNDO, LAT = y => Math.atan(Math.sinh(y * 2 * Math.PI / MUNDO)) * 180 / Math.PI;
  /* Aproximação dos ladrilhos para uma escala, em metros por ponto. */
  const nivel = (mpp, nitidez = 1) => Math.max(3, Math.min(MAIOR, Math.round(Math.log2(MUNDO / 256 / mpp) + Math.log2(nitidez) * .5)));

  /* Ladrilhos que cobrem a tela: [z, x, y]. v: centro (x, y) em metros, mpp, e onde ele cai na tela (cx, cy). */
  function cobertura(v, w, h, z) {
    const lado = MUNDO / 2 ** z, n = 2 ** z, a = Math.floor((v.x - v.cx * v.mpp + MUNDO / 2) / lado), b = Math.floor((v.x + (w - v.cx) * v.mpp + MUNDO / 2) / lado), c = Math.floor((MUNDO / 2 - v.y - v.cy * v.mpp) / lado), d = Math.floor((MUNDO / 2 - v.y + (h - v.cy) * v.mpp) / lado), r = [];
    for (let i = Math.max(0, a); i <= Math.min(n - 1, b); i++) for (let j = Math.max(0, c); j <= Math.min(n - 1, d); j++) r.push([z, i, j]);
    return r;
  }

  function montar(telas, aoChegar) {
    const fotos = new Map(), g = Object.fromEntries(Object.entries(telas).map(([a, c]) => [a, c.getContext("2d")])); let w = 1, h = 1, dpr = 1, erros = 0, certas = 0, andando = false;
    const pede = (ano, z, x, y) => { const k = `${ano}/${z}/${x}/${y}`; let f = fotos.get(k); if (f) return f; const i = new Image(); f = { i, z, x, y, ano, ok: false }; i.decoding = "async"; i.onload = () => { f.ok = true; f.t = performance.now(); certas++; aoChegar() }; i.onerror = () => { erros++; f.falhou = true; if (!certas) setTimeout(() => fotos.delete(k), 4000) }; i.src = Satelite.ladrilho(ano, z, x, y); fotos.set(k, f); return f };
    return {
      medir(a, b, d) { w = a; h = b; dpr = d; for (const c of Object.values(telas)) { c.width = Math.round(w * d); c.height = Math.round(h * d) } },
      /* Pede de uma vez as fotos do fim de uma viagem, da mais larga para a mais próxima. ate: até que altura da tela o mapa fica à vista. */
      preparar(ano, v, ate = h, saltos = [6, 4, 2, 0]) { const z = nivel(v.mpp, dpr), h0 = h; h = Math.min(h, ate); for (const k of saltos) { const q = z - k; if (q >= 5) for (const l of cobertura({ ...v, mpp: Math.max(v.mpp, MUNDO / 256 / 2 ** q) }, w, h, q)) pede(ano, ...l) } h = h0 },
      chegaram(ano, v, ate = h) { const l = cobertura(v, w, Math.min(h, ate), nivel(v.mpp, dpr) - 2); return l.length > 0 && l.every(([z, x, y]) => { const f = fotos.get(`${ano}/${z}/${x}/${y}`); return f && (f.ok || f.falhou) }) },
      get semFoto() { return !certas && erros > 3 },
      /* Em viagem não pede nada: mostra as fotos que preparar() já pediu. Com todas as fotos certas na tela, as mais largas não são pintadas por baixo.
         tela: em qual tela pintar. antes: o ano que estava à vista, que fica por baixo enquanto o novo clareia (k vai de 0 a 1).
         Devolve true se algum ladrilho ainda está clareando. */
      /* andando: a tela está em movimento, e a foto pode ser reduzida do jeito rápido. Parada, é pintada de novo com capricho. */
      andar(sim) { andando = sim },
      pintar(ano, v, viagem, ate = h, tela = ano, antes = null, k = 1) {
        const q = g[tela], agora = performance.now(); const z = nivel(v.mpp, dpr), alto = Math.min(h, ate); let vivo = false;
        q.setTransform(dpr, 0, 0, dpr, 0, 0); q.fillStyle = "#0a1a16"; q.fillRect(0, 0, w, h); q.imageSmoothingQuality = andando ? "low" : "high";
        /* na viagem, a foto mais próxima entra clareando conforme a altura cai, em vez de surgir como um remendo no meio da tela */
        const zc = Math.log2(MUNDO / 256 / v.mpp) + Math.log2(dpr) * .5, firme = fz => viagem ? Math.max(0, Math.min(1, (zc - fz + 1.1) / .6)) : 1;
        for (const [de, forca] of antes != null && antes !== ano && (k < 1 || !cobertura(v, w, alto, z).every(l => fotos.get([ano, ...l].join("/"))?.ok)) ? [[antes, 1], [ano, k]] : [[ano, 1]]) {
        const certo = viagem || de !== ano ? [] : cobertura(v, w, alto, z).map(l => pede(ano, ...l)); let vistas = [];
        if (certo.length && certo.every(f => f.ok && agora - f.t > 220)) vistas = certo;
        else for (const f of fotos.values()) if (f.ok && f.ano === de && f.z <= z + 1 && f.z >= z - 9 && firme(f.z) > 0) vistas.push(f); vistas.sort((a, b) => a.z - b.z);
        for (const f of vistas) {
          const lado = MUNDO / 2 ** f.z, e = lado / v.mpp, x = v.cx + (f.x * lado - MUNDO / 2 - v.x) / v.mpp, y = v.cy + (v.y - MUNDO / 2 + f.y * lado) / v.mpp; if (x > w || y > alto || x + e < 0 || y + e < 0) continue;
          const a = Math.min(1, (agora - f.t) / 220); if (a < 1) vivo = true; q.globalAlpha = a * firme(f.z) * forca; q.drawImage(f.i, x, y, e + .6, e + .6);
        }
        }
        q.globalAlpha = 1; if (fotos.size > 700) for (const [k, f] of fotos) { if (fotos.size < 500) break; if (f.z !== z) fotos.delete(k) }
        return vivo;
      },
    };
  }
  const puxa = (src, cors, ms) => new Promise((ok, no) => { const i = new Image(), t = setTimeout(() => { i.src = ""; no(Error("demorou")) }, ms); if (cors) i.crossOrigin = "anonymous"; i.onload = () => { clearTimeout(t); ok(i) }; i.onerror = () => { clearTimeout(t); no(Error("sem imagem")) }; i.src = src });
  /* A foto antiga às vezes tem um véu de neblina azulada. O que há de mais escuro na cena (mata fechada, água) é quase igual nos dois anos:
     a diferença ali é o véu, não a paisagem, e é só ela que se desconta. Uma derrubada continua aparecendo como derrubada. */
  function veu(antes, depois) {
    const faixa = p => [0, 1, 2].map(c => { const l = []; for (let i = c; i < p.length; i += 4 * 7) l.push(p[i]); l.sort((a, b) => a - b); return [l[Math.floor(l.length * .05)], l[Math.floor(l.length * .95)]] }), a = faixa(antes), d = faixa(depois), r = a.map(([e, claro], i) => {
      const novo = e + Math.max(-48, Math.min(12, d[i][0] - e)), k = Math.max(1, Math.min(1.6, (claro - novo) / Math.max(1, claro - e))); return [k, novo - e * k, novo - e] });      // o véu também tira contraste: o que era claro fica como estava
    return Math.max(...r.map(x => Math.abs(x[2]))) < 8 ? null : r.map(x => x.slice(0, 2));
  }
  async function medirVeu(v, w, h) {
    const z = Math.max(4, Math.min(12, Math.round(Math.log2(MUNDO / 256 / v.mpp)) - 2)), l = cobertura(v, w, h, z).slice(0, 9), t = document.createElement("canvas"), g = t.getContext("2d", { willReadFrequently: true }); t.width = 256 * l.length; t.height = 256;
    const um = async ano => { const im = await Promise.all(l.map(q => puxa(Satelite.ladrilho(ano, ...q), true, 15000))); im.forEach((i, k) => g.drawImage(i, k * 256, 0)); return g.getImageData(0, 0, t.width, 256).data }; const a = await um(2018), d = await um(2025); return veu(a, d);
  }
  return { montar, X, Y, LON, LAT, nivel, cobertura, MUNDO, veu, medirVeu };
})();
if (typeof module !== "undefined") module.exports = Chao;
