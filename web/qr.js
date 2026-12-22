"use strict";
/* Gera um QR Code (modo byte, correção M, versões 1 a 15) sem biblioteca. Devolve uma matriz de 0 e 1. */
const QR = (() => {
  const EC = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24], NB = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];
  const exp = new Uint8Array(512), log = new Uint8Array(256); for (let i = 0, x = 1; i < 255; i++) { exp[i] = exp[i + 255] = x; log[x] = i; x <<= 1; if (x & 256) x ^= 0x11d }
  const vezes = (a, b) => a && b ? exp[log[a] + log[b]] : 0;
  const modulos = v => { let r = (16 * v + 128) * v + 64; if (v > 1) { const n = Math.floor(v / 7) + 2; r -= (25 * n - 10) * n - 55; if (v > 6) r -= 36 } return r };
  function resto(dados, grau) {
    let g = new Uint8Array(grau); g[grau - 1] = 1; for (let i = 0, r = 1; i < grau; i++) { for (let j = 0; j < grau; j++) { g[j] = vezes(g[j], r); if (j + 1 < grau) g[j] ^= g[j + 1] } r = vezes(r, 2) }
    const s = Array(grau).fill(0); for (const d of dados) { const f = d ^ s.shift(); s.push(0); for (let i = 0; i < grau; i++) s[i] ^= vezes(g[i], f) } return s;
  }
  function gerar(texto) {
    const b = new TextEncoder().encode(texto); let v = 1, cap; for (; ; v++) { if (v > 15) throw Error("texto longo demais"); cap = Math.floor(modulos(v) / 8) - EC[v] * NB[v]; if (b.length <= cap - (v < 10 ? 2 : 3)) break }
    const bits = [], poe = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push(x >> i & 1) }; poe(4, 4); poe(b.length, v < 10 ? 8 : 16); for (const x of b) poe(x, 8); poe(0, Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits.push(0); for (let p = 0xec; bits.length < cap * 8; p ^= 0xec ^ 0x11) poe(p, 8);
    const dados = []; for (let i = 0; i < bits.length; i += 8) dados.push(bits.slice(i, i + 8).reduce((a, x) => a << 1 | x, 0));
    const total = Math.floor(modulos(v) / 8), curtos = NB[v] - total % NB[v], tam = Math.floor(total / NB[v]), blocos = []; for (let i = 0, k = 0; i < NB[v]; i++) { const d = dados.slice(k, k += tam - EC[v] + (i < curtos ? 0 : 1)); blocos.push([d, resto(d, EC[v])]) }
    const fim = []; for (let i = 0; i <= tam - EC[v]; i++) for (const [d] of blocos) if (i < d.length) fim.push(d[i]); for (let i = 0; i < EC[v]; i++) for (const [, e] of blocos) fim.push(e[i]);
    const n = v * 4 + 17, m = Array.from({ length: n }, () => Array(n).fill(0)), fixo = Array.from({ length: n }, () => Array(n).fill(false)), pinta = (x, y, c) => { m[y][x] = c ? 1 : 0; fixo[y][x] = true };
    for (let i = 0; i < n; i++) { pinta(6, i, i % 2 === 0); pinta(i, 6, i % 2 === 0) }
    for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy)); if (x >= 0 && x < n && y >= 0 && y < n) pinta(x, y, d !== 2 && d !== 4) }
    const na = v === 1 ? 0 : Math.floor(v / 7) + 2, passo = na < 2 ? 0 : Math.ceil((n - 13) / (2 * na - 2)) * 2, al = na ? [6, ...Array.from({ length: na - 1 }, (_, i) => n - 7 - (na - 2 - i) * passo)] : [];
    for (const [i, x] of al.entries()) for (const [j, y] of al.entries()) if (!(i === 0 && j === 0 || i === 0 && j === na - 1 || i === na - 1 && j === 0)) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) pinta(x + dx, y + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    const formato = k => { let r = k; for (let i = 0; i < 10; i++) r = r << 1 ^ (r >> 9) * 0x537; const f = (k << 10 | r) ^ 0x5412, t = i => f >> i & 1; for (let i = 0; i <= 5; i++) pinta(8, i, t(i)); pinta(8, 7, t(6)); pinta(8, 8, t(7)); pinta(7, 8, t(8)); for (let i = 9; i < 15; i++) pinta(14 - i, 8, t(i)); for (let i = 0; i < 8; i++) pinta(n - 1 - i, 8, t(i)); for (let i = 8; i < 15; i++) pinta(8, n - 15 + i, t(i)); pinta(8, n - 8, 1) };
    formato(0); if (v > 6) { let r = v; for (let i = 0; i < 12; i++) r = r << 1 ^ (r >> 11) * 0x1f25; const f = v << 12 | r; for (let i = 0; i < 18; i++) { const c = f >> i & 1, a = n - 11 + i % 3, q = Math.floor(i / 3); pinta(a, q, c); pinta(q, a, c) } }
    let k = 0; for (let d = n - 1; d > 0; d -= 2) { if (d === 6) d = 5; for (let s = 0; s < n; s++) for (let j = 0; j < 2; j++) { const x = d - j, y = (d + 1 & 2) === 0 ? n - 1 - s : s; if (!fixo[y][x] && k < fim.length * 8) { m[y][x] = fim[k >> 3] >> 7 - (k & 7) & 1; k++ } } }
    const MASC = [(x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3, (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2, (x, y) => x * y % 2 + x * y % 3, (x, y) => (x * y % 2 + x * y % 3) % 2, (x, y) => ((x + y) % 2 + x * y % 3) % 2], aplica = q => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixo[y][x] && MASC[q](x, y) === 0) m[y][x] ^= 1 };
    const custo = () => { let c = 0, pretos = 0; for (const g of [(i, j) => m[i][j], (i, j) => m[j][i]]) for (let i = 0; i < n; i++) { let s = ""; for (let j = 0; j < n; j++) s += g(i, j); for (const r of s.match(/0+|1+/g)) if (r.length > 4) c += r.length - 2; c += 40 * ((`0000${s}0000`.match(/(?=10111010000)/g) || []).length + (`0000${s}0000`.match(/(?=00001011101)/g) || []).length) } for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { pretos += m[y][x]; if (x && y && m[y][x] === m[y - 1][x] && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x - 1]) c += 3 } return c + Math.floor(Math.abs(pretos * 20 - n * n * 10) / (n * n)) * 10 };
    let melhor = 0, menor = Infinity; for (let q = 0; q < 8; q++) { aplica(q); formato(q); const c = custo(); if (c < menor) { menor = c; melhor = q } aplica(q) } aplica(melhor); formato(melhor); return m;
  }
  const svg = t => { const m = gerar(t), n = m.length + 8; let d = ""; m.forEach((l, y) => l.forEach((c, x) => { if (c) d += `M${x + 4} ${y + 4}h1v1h-1z` })); return `<svg viewBox="0 0 ${n} ${n}" role="img" aria-label="QR Code do comprovante" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>` };
  return { gerar, svg };
})();
if (typeof module !== "undefined") module.exports = QR;
