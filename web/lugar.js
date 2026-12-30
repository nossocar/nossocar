"use strict";
/* Um ponto no mapa: entende a coordenada como a pessoa escreve, cola do celular ou copia do Google Maps, e diz que imóveis cobrem o ponto. */
const Lugar = (() => {
  const noBrasil = (la, lo) => la >= -34.2 && la <= 5.6 && lo >= -74.2 && lo <= -28.6;
  /* Devolve [longitude, latitude] ou null. Aceita a ordem trocada e a falta do sinal: no Brasil só uma leitura faz sentido. */
  function entender(t) {
    t = String(t).trim(); if (/[A-Z]{2}-?\d{7}/i.test(t)) return null;
    const link = /[@=/]\s*(-?\d{1,2}\.\d{2,})\s*(?:,|%2C)\s*\+?(-?\d{1,2}\.\d{2,})/i.exec(t); if (link) return escolhe(+link[1], +link[2]);
    /* graus, minutos e segundos: 26°18'16"S 48°50'55"W, S 26 18 16 W 48 50 55 */
    const L = "[NSLOEW]", num = "\\d{1,3}(?:[.,]\\d+)?", gms = `(${num})\\s*[°º]?\\s*(?:(${num})\\s*['’′]?\\s*)?(?:(${num})\\s*(?:["”″]|'')?\\s*)?`, m = new RegExp(`^\\s*(?:(${L})\\s*${gms}[,;]?\\s*(${L})\\s*${gms}|${gms}(${L})\\s*[,;]?\\s*${gms}(${L}))\\s*$`, "i").exec(t);
    if (m) {
      const f = x => x == null ? 0 : +x.replace(",", "."), v = (l, a, b, c) => { const g = f(a) + f(b) / 60 + f(c) / 3600; return /[SOW]/i.test(l) ? -g : g }, [l1, a, l2, b] = m[1] ? [m[1], v(m[1], m[2], m[3], m[4]), m[5], v(m[5], m[6], m[7], m[8])] : [m[12], v(m[12], m[9], m[10], m[11]), m[16], v(m[16], m[13], m[14], m[15])];
      if (/[NS]/i.test(l1) === /[NS]/i.test(l2)) return null; return /[NS]/i.test(l1) ? escolhe(a, b, true) : escolhe(b, a, true);
    }
    /* dois números: -26.30, -48.84   -26,30 -48,84   -26.30;-48.84 */
    const d = /^\s*\(?\s*(-?\d{1,2}(?:\.\d+|,\d+)?)\s*(?:°\s*)?(?:[;/]|,\s+|\s*,\s*(?=-)|\s+)\s*(-?\d{1,2}(?:\.\d+|,\d+)?)\s*°?\s*\)?\s*$/.exec(t) || /^\s*\(?\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,2}\.\d+)\s*\)?\s*$/.exec(t);
    if (!d || !/[.,]\d/.test(d[1]) || !/[.,]\d/.test(d[2])) return null; return escolhe(+d[1].replace(",", "."), +d[2].replace(",", "."));
  }
  function escolhe(a, b, certo) { for (const [la, lo] of certo ? [[a, b]] : [[a, b], [b, a], [-a, -b], [a, -b]]) if (noBrasil(la, lo)) return [lo, la]; return null }

  /* Quem procura pelo documento do dono ou por outro número da terra: explica o que serve. Nada disso sai do aparelho. */
  function numero(t) {
    t = String(t).trim(); const so = t.replace(/\D/g, ""), limpo = !/[a-z]/i.test(t.replace(/^\s*(?:cpf|cnpj|n[ºo°.]*)\s*:?/i, "")) && !/[,;°]|\d\.\d{4,}|^\s*-/.test(t);
    const de = /(?:^|\D)\d{2}\.\d{3}\.\d{3}\/?\d{4}-?\d{2}(?!\d)/.test(t) || limpo && so.length === 14 ? "CNPJ" : /(?:^|\D)\d{3}\.\d{3}\.\d{3}-?\d{2}(?!\d)/.test(t) || limpo && so.length === 11 ? "CPF" : "";
    if (de) return `Isto parece um ${de}. O CAR público não mostra quem é o dono, então não dá para procurar por ${de}. Use o código que está no recibo do CAR.`;
    return limpo && so.length > 4 && so.length < 32 ? "Este número não é o código do CAR. O código começa com a sigla do estado, como PA, e está no recibo do CAR." : "";
  }
  /* "fazenda santa maria" é nome de propriedade; "fazendas em sorriso" e "fazenda rio grande", o município, não. t já vem sem acento e em minúsculas. */
  const fazenda = t => /^(?:[ao] )?(?:fazenda|faz|sitio|chacara|estancia|rancho|haras)\.? +\S/.test(t.trim()) && !/ (?:em|no|na|acima|abaixo|ate|maior|menor|entre|com|sem|de mais|de ate) /.test(t);

  const noAnel = (x, y, a) => { let d = false; for (let i = 0, j = a.length - 1; i < a.length; j = i++) if (a[i][1] > y !== a[j][1] > y && x < (a[j][0] - a[i][0]) * (y - a[i][1]) / (a[j][1] - a[i][1]) + a[i][0]) d = !d; return d };
  const dentro = (pols, x, y) => pols.some(p => noAnel(x, y, p[0]) && !p.slice(1).some(b => noAnel(x, y, b)));
  /* metros até a borda */
  function distancia(pols, x, y) { const ky = 110574, kx = 111320 * Math.cos(y * Math.PI / 180); let m = Infinity; for (const p of pols) for (const a of p) for (let i = 1; i < a.length; i++) { const x1 = (a[i - 1][0] - x) * kx, y1 = (a[i - 1][1] - y) * ky, dx = (a[i][0] - x) * kx - x1, dy = (a[i][1] - y) * ky - y1, q = dx * dx + dy * dy, t = q ? Math.max(0, Math.min(1, -(x1 * dx + y1 * dy) / q)) : 0; m = Math.min(m, Math.hypot(x1 + t * dx, y1 + t * dy)) } return m }
  /* As posições dos municípios que têm imóvel no quadrado do ponto e nos vizinhos. indice: onde.json de um estado (ver nossocar/credito.py). */
  function municipios(indice, x, y, vizinhos = 0) { const i = Math.floor(x / indice.passo + 1e-9), j = Math.floor(y / indice.passo + 1e-9), r = new Set(); for (const [a, b, ...m] of indice.cel) if (Math.abs(a - i) <= vizinhos && Math.abs(b - j) <= vizinhos) m.forEach(k => r.add(k)); return [...r] }
  const perto = (caixa, passo, x, y) => !!caixa && x / passo >= caixa[0] - 1 && x / passo <= caixa[2] + 2 && y / passo >= caixa[1] - 1 && y / passo <= caixa[3] + 2;
  return { entender, numero, fazenda, dentro, distancia, municipios, perto };
})();
if (typeof module !== "undefined") module.exports = Lugar; else if (typeof Deno !== "undefined") globalThis.Lugar = Lugar;
