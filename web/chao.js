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
    const fotos = new Map(), g = Object.fromEntries(Object.entries(telas).map(([a, c]) => [a, c.getContext("2d")])); let w = 1, h = 1, dpr = 1, erros = 0, certas = 0;
    const pede = (ano, z, x, y) => { const k = `${ano}/${z}/${x}/${y}`; let f = fotos.get(k); if (f) return f; const i = new Image(); f = { i, z, x, y, ano, ok: false }; i.decoding = "async"; i.onload = () => { f.ok = true; f.t = performance.now(); certas++; aoChegar() }; i.onerror = () => { erros++; f.falhou = true; if (!certas) setTimeout(() => fotos.delete(k), 4000) }; i.src = Satelite.ladrilho(ano, z, x, y); fotos.set(k, f); return f };
    return {
      medir(a, b, d) { w = a; h = b; dpr = d; for (const c of Object.values(telas)) { c.width = Math.round(w * d); c.height = Math.round(h * d) } },
      /* Pede de uma vez as fotos do fim de uma viagem, da mais larga para a mais próxima. */
      preparar(ano, v, passos = 3) { const z = nivel(v.mpp, dpr); for (let k = passos; k >= 0; k--) { const q = z - k * 2; if (q >= 5) for (const l of cobertura({ ...v, mpp: Math.max(v.mpp, MUNDO / 256 / 2 ** q) }, w, h, q)) pede(ano, ...l) } },
      chegaram(ano, v) { const l = cobertura(v, w, h, nivel(v.mpp, dpr) - 2); return l.length > 0 && l.every(([z, x, y]) => { const f = fotos.get(`${ano}/${z}/${x}/${y}`); return f && (f.ok || f.falhou) }) },
      get semFoto() { return !certas && erros > 3 },
      /* folga: em viagem, usa níveis de dois em dois para pedir menos. Devolve true se algum ladrilho ainda está clareando. */
      pintar(ano, v, viagem) {
        const q = g[ano], agora = performance.now(); let z = nivel(v.mpp, viagem ? 1 : dpr), vivo = false; if (viagem && z < MAIOR && (z & 1) === 0) z--;
        q.setTransform(dpr, 0, 0, dpr, 0, 0); q.fillStyle = "#0a1a16"; q.fillRect(0, 0, w, h); q.imageSmoothingQuality = "high";
        for (const l of cobertura(v, w, h, z)) pede(ano, ...l);
        const vistas = []; for (const f of fotos.values()) if (f.ok && f.ano === ano && f.z <= z + 1 && f.z >= z - 9) vistas.push(f); vistas.sort((a, b) => a.z - b.z);
        for (const f of vistas) {
          const lado = MUNDO / 2 ** f.z, e = lado / v.mpp, x = v.cx + (f.x * lado - MUNDO / 2 - v.x) / v.mpp, y = v.cy + (v.y - MUNDO / 2 + f.y * lado) / v.mpp; if (x > w || y > h || x + e < 0 || y + e < 0) continue;
          const a = Math.min(1, (agora - f.t) / 220); if (a < 1) vivo = true; q.globalAlpha = a; q.drawImage(f.i, x, y, e + .6, e + .6);
        }
        q.globalAlpha = 1; if (fotos.size > 700) for (const [k, f] of fotos) { if (fotos.size < 500) break; if (f.z !== z) fotos.delete(k) }
        return vivo;
      },
    };
  }
  return { montar, X, Y, LON, LAT, nivel, cobertura, MUNDO };
})();
if (typeof module !== "undefined") module.exports = Chao;
