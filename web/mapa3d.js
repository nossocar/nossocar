/* Mapa 3D próprio, em WebGL puro: sem biblioteca, sem servidor de mapas, funciona sem internet.
   Cada imóvel é um bloco; a altura são os anos de espera por análise.
   Sem WebGL (computador antigo, máquina virtual, navegador travado pela empresa), o mesmo mapa é pintado plano, em canvas 2D:
   mesmos imóveis, mesmas cores, mesmos gestos, e a espera vira claridade no lugar de altura. */
function Mapa3D(tela, rotulos, aviso, semGL = false) {
  const gl = semGL ? null : tela.getContext("webgl", { antialias: true, stencil: true, alpha: false, preserveDrawingBuffer: false }), pincel = gl ? null : tela.getContext("2d");
  if (!gl && !pincel) return null;
  const VS = `attribute vec3 p;attribute vec3 n;attribute vec2 h;attribute vec4 d;attribute vec4 id;
uniform mat4 m;uniform vec3 olho;uniform float alt,cresce,flash,sombra,pick,foco,linha;uniform vec3 cor[4];uniform vec3 terra,ceu;varying vec4 c;
void main(){float sel=d.x,fl=d.y*flash;float viva=mix(.16,1.,sel);
float z=p.z*alt*(.35+max(h.x,0.)*cresce*viva+fl*7.);vec3 q=vec3(p.xy,z);
if(sombra>.5){q=vec3(p.xy+vec2(.62,-.5)*z,0.);c=vec4(0.,0.,0.,.42);gl_Position=m*vec4(q,1.);return;}
gl_Position=m*vec4(q,1.);if(linha>.5)gl_Position.z-=.0006*gl_Position.w;if(pick>.5){c=id;return;}
int s=int(d.z*255.+.5);vec3 b=s==0?cor[0]:s==1?cor[1]:s==2?cor[2]:cor[3];
float luz=n.z>.5?1.06:.5+.34*max(dot(n.xy,normalize(vec2(-.62,.5))),0.)+.16*p.z;b=mix(b,vec3(1.),n.z*.05*clamp(h.x*.4,0.,5.));
b=mix(terra*1.55,b,mix(.2,1.,sel));if(linha>.5)b=mix(b,terra,.62);b*=luz;b=mix(b,ceu,min(1.,fl*.95));
float neblina=clamp((distance(olho,q)/foco-1.35)*.55,0.,.72);c=vec4(mix(b,terra,neblina),1.);}`;
  const FS = `precision mediump float;varying vec4 c;void main(){gl_FragColor=c;}`;
  const A = {}, U = {};
  if (gl) {
    const comp = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(o)); return o };
    const pr = gl.createProgram(); gl.attachShader(pr, comp(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, comp(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
    for (const k of ["p", "n", "h", "d", "id"]) A[k] = gl.getAttribLocation(pr, k); for (const k of ["m", "olho", "alt", "cresce", "flash", "sombra", "pick", "foco", "linha", "cor", "terra", "ceu"]) U[k] = gl.getUniformLocation(pr, k);
  }
  const est = { cam: null, alvo: null, cresce: 0, flash: 0, muns: [], F: 1, foco: null, desloc: [0, 0], pedido: 0, base: null, cores: null, giro: false, plano: !gl };
  const rx = rotulos.getContext("2d"), parado = matchMedia("(prefers-reduced-motion:reduce)").matches;
  let nv = 0, nl = 0, dV, dL, donos, faixas = [], faixasL = [], buf = {}, imoveis = [], grade = null;

  /* Corta o polígono em triângulos, uma orelha por vez. Se o desenho cruza a si mesmo e não sobra orelha, para: repetir a volta não acharia outra. */
  function triangular(p) {
    const v = Array.from({ length: p.length }, (_, i) => i), r = [];
    corta: while (v.length > 3) {
      const m = v.length;
      volta: for (let i = 0; i < m; i++) {
        const a = v[i ? i - 1 : m - 1], b = v[i], c = v[i + 1 < m ? i + 1 : 0], [ax, ay] = p[a], [bx, by] = p[b], [cx, cy] = p[c]; if ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax) <= 0) continue;
        for (let j = 0; j < m; j++) { const k = v[j]; if (k === a || k === b || k === c) continue; const x = p[k][0], y = p[k][1]; if ((bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0 && (cx - bx) * (y - by) - (cy - by) * (x - bx) >= 0 && (ax - cx) * (y - cy) - (ay - cy) * (x - cx) >= 0) continue volta }
        r.push(a, b, c); v.splice(i, 1); continue corta;
      }
      break;
    }
    if (v.length === 3) r.push(v[0], v[1], v[2]); return r;
  }
  const areaDe = a => { let s = 0; for (let i = 0, j = a.length - 1; i < a.length; j = i++) s += a[j][0] * a[i][1] - a[i][0] * a[j][1]; return Math.abs(s) };
  const contorno = (t, casas) => { if (typeof t !== "string") return t; const p = Nucleo.decodificar(t, casas).map(x => x[0]); return p.length > 1 ? p.reduce((m, x) => areaDe(x) > areaDe(m) ? x : m) : p[0] };
  /* O mapa do estado traz os maiores imóveis; ao entrar num município, detalhar() troca a lista dele pela completa. */
  let base0 = null;
  function detalhar(ibge, lista) { const [pan, man] = base0, foco = est.foco?.ibge; carregar({ ...pan, [ibge]: lista }, man, true); est.foco = foco ? est.muns.find(m => m.ibge === foco) || null : null }
  function carregar(pan, man, detalhe) {
    if (!detalhe) base0 = [pan, man];
    const ms = man.municipios.filter(m => m.x != null && pan[m.ibge]), lat0 = ms.reduce((s, m) => s + m.y, 0) / ms.length, lon0 = ms.reduce((s, m) => s + m.x, 0) / ms.length, lar = (f, k) => (Math.max(...ms.map(f)) - Math.min(...ms.map(f))) * k, k = Math.min(1, 640 / Math.max(lar(m => m.x, 105), lar(m => m.y, 111), 1)), kx = 111.32 * Math.cos(lat0 * Math.PI / 180) * k, ky = 110.8 * k;
    est.brasil = !!man.brasil; est.kx = kx; est.ky = ky; est.lat0 = lat0; est.lon0 = lon0;
    est.muns = ms.map(m => { const it = pan[m.ibge].map(([t, s, e, mk, i, casas]) => ({ a: contorno(t, casas || 4).slice(0, -1).map(([x, y]) => [(x - m.x) * kx, (y - m.y) * ky]), s, e, mk, i })); const ds = it.map(o => Math.hypot(...o.a[0])).sort((a, b) => a - b); return { ibge: m.ibge, nome: m.nome, n: m.n, x: (m.x - lon0) * kx, y: (m.y - lat0) * ky, r: Math.min(ds[Math.floor(ds.length * .97)], 3 * ds[ds.length >> 1]) || 1, it } });
    /* Com a base completa os municípios se tocam e F = 1. Com poucos, ampliamos cada conjunto para ser legível. */
    if (!detalhe) { let F = 3; for (const a of est.muns) for (const b of est.muns) if (a !== b) F = Math.min(F, Math.hypot(a.x - b.x, a.y - b.y) / (a.r + b.r)); est.F = Math.max(1, F * .97) }
    imoveis = []; faixas = []; faixasL = []; nv = nl = 0;
    /* as listas já nascem do tamanho certo: n - 2 triângulos no teto, 2 por parede e uma linha por lado */
    const lados = gl ? est.muns.reduce((s, m) => m.it.reduce((q, o) => q + o.a.length, s), 0) : 0, MV = lados * 9, ML = lados * 2, P = new Float32Array(MV * 3), Nn = new Float32Array(MV * 3), H = new Float32Array(MV * 2), I = new Uint8Array(MV * 4), dono = new Uint32Array(MV), LP = new Float32Array(ML * 3), LN = new Float32Array(ML * 3), LH = new Float32Array(ML * 2), LI = new Uint8Array(ML * 4), donoL = new Uint32Array(ML);
    for (const m of est.muns) {
      const i0 = nv, l0 = nl;
      for (const o of m.it) {
        let a = o.a.map(([x, y]) => [m.x + x * est.F, m.y + y * est.F]); let ar = 0; for (let i = 0, j = a.length - 1; i < a.length; j = i++) ar += a[j][0] * a[i][1] - a[i][0] * a[j][1]; if (ar < 0) a.reverse();
        if (a.length < 3) continue; const id = imoveis.length, h = o.e < 0 ? 0 : o.e / 10, c0 = id + 1 & 255, c1 = id + 1 >> 8 & 255, c2 = id + 1 >> 16 & 255; imoveis.push({ m, i: o.i, s: o.s & 3, porte: o.s >> 2, mk: o.mk, e: o.e, sel: 1 }); if (!gl) { Object.assign(imoveis[id], { a, x0: Math.min(...a.map(p => p[0])), y0: Math.min(...a.map(p => p[1])), x1: Math.max(...a.map(p => p[0])), y1: Math.max(...a.map(p => p[1])) }); continue }
        const pv = (x, y, z, nx, ny, nz) => { const j = nv * 3, q = nv * 4; P[j] = x; P[j + 1] = y; P[j + 2] = z; Nn[j] = nx; Nn[j + 1] = ny; Nn[j + 2] = nz; H[nv * 2] = h; I[q] = c0; I[q + 1] = c1; I[q + 2] = c2; I[q + 3] = 255; dono[nv++] = id };
        for (const k of triangular(a)) pv(a[k][0], a[k][1], 1, 0, 0, 1);
        for (let i = 0; i < a.length; i++) { const u = a[i], v = a[(i + 1) % a.length], l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1, nx = (v[1] - u[1]) / l, ny = (u[0] - v[0]) / l; pv(u[0], u[1], 0, nx, ny, 0); pv(v[0], v[1], 0, nx, ny, 0); pv(v[0], v[1], 1, nx, ny, 0); pv(u[0], u[1], 0, nx, ny, 0); pv(v[0], v[1], 1, nx, ny, 0); pv(u[0], u[1], 1, nx, ny, 0); for (let e = 0; e < 2; e++) { const q = e ? v : u, j = nl * 3, w = nl * 4; LP[j] = q[0]; LP[j + 1] = q[1]; LP[j + 2] = LN[j + 2] = 1; LH[nl * 2] = h; LI[w] = c0; LI[w + 1] = c1; LI[w + 2] = c2; LI[w + 3] = 255; donoL[nl++] = id } }
      }
      faixas.push([i0, nv - i0]); faixasL.push([l0, nl - l0]);
    }
    donos = [dono.subarray(0, nv), donoL.subarray(0, nl)]; dV = new Uint8Array(nv * 4); dL = new Uint8Array(nl * 4);
    const B = (k, arr, uso) => { if (!gl) return; uso ??= gl.STATIC_DRAW; gl.bindBuffer(gl.ARRAY_BUFFER, buf[k] ??= gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, arr, uso) };
    B("p", P.subarray(0, nv * 3)); B("n", Nn.subarray(0, nv * 3)); B("h", H.subarray(0, nv * 2)); B("id", I.subarray(0, nv * 4)); B("lp", LP.subarray(0, nl * 3)); B("ln", LN.subarray(0, nl * 3)); B("lh", LH.subarray(0, nl * 2)); B("lid", LI.subarray(0, nl * 4));
    if (!detalhe) { const xs = est.muns.flatMap(m => [m.x - m.r * est.F, m.x + m.r * est.F]), ys = est.muns.flatMap(m => [m.y - m.r * est.F, m.y + m.r * est.F]); est.base = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] }
    const G = [], q = [.5, 1, 2, 2.5, 5].find(v => v * ky > 40) || 5; est.passo = q < 1 ? 1 : q; for (let i = Math.ceil((lon0 - 620 / kx) / q); (i * q - lon0) * kx <= 620; i++) { const x = (i * q - lon0) * kx; G.push(x, -560, 0, x, 560, 0) } for (let i = Math.ceil((lat0 - 560 / ky) / q); (i * q - lat0) * ky <= 560; i++) { const y = (i * q - lat0) * ky; G.push(-620, y, 0, 620, y, 0) }
    grade = G.length / 3; est.grade = G; B("g", new Float32Array(G)); B("gz", new Float32Array(grade * 3)); B("gd", new Uint8Array(grade * 4));
    marcar();
  }
  let mudou = null;
  function marcar(sel, bit) {
    if (sel !== undefined) for (const o of imoveis) o.sel = !sel || sel(o) ? 1 : 0; mudou = bit ?? null;
    if (!gl) { camadas(); pede(); return }
    donos.forEach((d, k) => { const a = k ? dL : dV; for (let i = 0; i < d.length; i++) { const o = imoveis[d[i]], j = i * 4; a[j] = o.sel * 255; a[j + 1] = mudou != null && o.mk >> mudou & 1 ? 255 : 0; a[j + 2] = o.s } gl.bindBuffer(gl.ARRAY_BUFFER, buf[k ? "ld" : "d"] ??= gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, a, gl.DYNAMIC_DRAW) }); pede();
  }

  /* ---------- plano, em canvas 2D ---------- */
  let tintas = [], novos = null; const CLAREIA = [0, .2, .42], espera = o => o.e < 0 ? 0 : o.e >= 80 ? 2 : o.e >= 40 ? 1 : 0;      // até 4 anos, de 4 a 8, mais de 8
  /* Um caminho por cor: milhares de imóveis viram no máximo 24 preenchimentos. */
  function camadas() {
    const m = new Map(); novos = null;
    for (const o of imoveis) {
      const k = o.sel * 100 + espera(o) * 10 + o.s; let c = m.get(k); if (!c) m.set(k, c = { sel: o.sel, claro: CLAREIA[espera(o)], s: o.s, via: new Path2D() });
      const alvos = [c.via]; if (mudou != null && o.mk >> mudou & 1) alvos.push(novos ??= new Path2D()); for (const v of alvos) { o.a.forEach((p, i) => i ? v.lineTo(p[0], p[1]) : v.moveTo(p[0], p[1])); v.closePath() }
    }
    tintas = [...m.entries()].sort((a, b) => a[0] - b[0]).map(x => x[1]);
  }
  const rgbDe = (c, a = 1) => `rgba(${c.map(v => Math.round(Math.max(0, Math.min(1, v)) * 255))},${a})`, mistura = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  /* Visto de cima, a projeção é uma transformação plana: três pontos bastam para achá-la. */
  function afim() { est.cam.p = 0; mvp = matriz(); const o = projeta(0, 0), u = projeta(1, 0), v = projeta(0, 1); return [u[0] - o[0], u[1] - o[1], v[0] - o[0], v[1] - o[1], o[0], o[1]] }
  function pintar() {
    const d = tamanho(); if (!tela.width || !imoveis.length) return; const t = afim(), { terra, ceu, sit } = est.cores, um = 1 / Math.hypot(t[0], t[1]);
    pincel.setTransform(1, 0, 0, 1, 0, 0); pincel.fillStyle = rgbDe(terra); pincel.fillRect(0, 0, tela.width, tela.height); pincel.setTransform(...t.map(v => v * d));
    pincel.beginPath(); for (let i = 0; i < est.grade.length; i += 6) { pincel.moveTo(est.grade[i], est.grade[i + 1]); pincel.lineTo(est.grade[i + 3], est.grade[i + 4]) } pincel.lineWidth = um; pincel.strokeStyle = rgbDe(terra.map(v => v * 1.7)); pincel.stroke();
    for (const c of tintas) { const b = c.sel ? mistura(sit[c.s], [1, 1, 1], c.claro) : mistura(terra.map(v => v * 1.55), sit[c.s], .2); pincel.fillStyle = rgbDe(b); pincel.fill(c.via); if (est.cam.d < 420) { pincel.lineWidth = um * .8; pincel.strokeStyle = rgbDe(mistura(b, terra, .62)); pincel.stroke(c.via) } }
    if (novos && est.flash > .01) { pincel.fillStyle = rgbDe(ceu, Math.min(1, est.flash)); pincel.fill(novos); pincel.lineWidth = um * 3; pincel.strokeStyle = rgbDe(ceu, Math.min(1, est.flash)); pincel.stroke(novos) }
    escrever(d);
  }
  /* O imóvel tocado, ou o mais perto até 5 pontos da tela, como no mapa em 3D. */
  function tocado(x, y) {
    const [a, b, c, d, e, f] = afim(), det = a * d - b * c, X = (d * (x - e) - c * (y - f)) / det, Y = (a * (y - f) - b * (x - e)) / det, folga = 5 / Math.hypot(a, b); let melhor = null, md = folga;
    for (let k = imoveis.length; k--;) {
      const o = imoveis[k]; if (X < o.x0 - folga || X > o.x1 + folga || Y < o.y0 - folga || Y > o.y1 + folga) continue; let dentro = false;
      for (let i = 0, j = o.a.length - 1; i < o.a.length; j = i++) {
        const [px, py] = o.a[i], [qx, qy] = o.a[j]; if (py > Y !== qy > Y && X < (qx - px) * (Y - py) / (qy - py) + px) dentro = !dentro;
        const l = (qx - px) ** 2 + (qy - py) ** 2 || 1, k = Math.max(0, Math.min(1, ((X - px) * (qx - px) + (Y - py) * (qy - py)) / l)), dist = Math.hypot(px + k * (qx - px) - X, py + k * (qy - py) - Y); if (dist < md) { md = dist; melhor = o }
      }
      if (dentro) return o;
    }
    return melhor;
  }

  /* ---------- câmera ---------- */
  const TAN = Math.tan(17.5 * Math.PI / 180);
  function enquadra([x0, y0, x1, y1], pitch, giro, folga = 1.08) {
    const w = tela.clientWidth, h = tela.clientHeight, W = w - est.margem[1] - est.margem[3], Hh = h - est.margem[0] - est.margem[2], c = Math.abs(Math.cos(giro)), s = Math.abs(Math.sin(giro)), lx = (x1 - x0) * c + (y1 - y0) * s, ly = ((x1 - x0) * s + (y1 - y0) * c) * Math.cos(pitch) + (x1 - x0) * .09 * Math.sin(pitch);
    return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, d: folga * Math.max(lx / (2 * TAN * W / h), ly / (2 * TAN * Hh / h)), p: pitch, b: giro };
  }
  est.margem = [0, 0, 0, 0];
  const inicio = () => { const c = enquadra(est.base, est.plano ? 0 : .8, est.plano ? 0 : -.2, .94); if (tela.clientWidth < 700 && !est.plano) { const perto = est.muns.length < 40 && !est.brasil; c.d *= perto ? .7 : .9; c.x += (est.base[2] - est.base[0]) * (perto ? .13 : .01); c.y += (est.base[3] - est.base[1]) * (perto ? .04 : 0) } return c };
  const caixa = m => [m.x - m.r * est.F, m.y - m.r * est.F, m.x + m.r * est.F, m.y + m.r * est.F];
  function voar(ibge, dur = 1500) { est.foco = ibge ? est.muns.find(m => m.ibge === ibge) || null : null; est.giro = false; ir(est.foco ? enquadra(caixa(est.foco), est.plano ? 0 : .8, est.plano ? 0 : -.35, 1.02) : inicio(), dur) }
  let anim = null;
  function ir(c, dur) { if (!est.cam || parado || !dur) { est.cam = c; anim = null; pede(); return } anim = { a: { ...est.cam }, b: c, t: performance.now(), dur }; pede() }
  const suave = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  let metaC = 1, tF = 0;
  function pede() { if (!est.pedido) est.pedido = requestAnimationFrame(quadro) }
  let antes = 0;
  function quadro(t) {
    est.pedido = 0; const dt = Math.min(50, t - antes); antes = t; if (!est.cam) return;
    if (anim) { const k = Math.min(1, (t - anim.t) / anim.dur), s = suave(Math.max(0, k)), { a, b } = anim, arco = 1 + .35 * Math.sin(Math.PI * s) * Math.min(1, Math.hypot(a.x - b.x, a.y - b.y) / 200); est.cam = { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s, d: Math.exp(Math.log(a.d) + (Math.log(b.d) - Math.log(a.d)) * s) * arco, p: a.p + (b.p - a.p) * s, b: a.b + (b.b - a.b) * s }; if (k >= 1) anim = null }
    if (est.giro && !anim) est.cam.b += dt * .00004;
    const dif = metaC - est.cresce; if (Math.abs(dif) > .002) est.cresce = parado ? metaC : est.cresce + dif * Math.min(1, dt * .0035); else est.cresce = metaC;
    if (tF) { const k = (t - tF) / 2200; est.flash = k >= 1 ? est.fixo ? .8 : 0 : Math.max(est.fixo && k > .4 ? .8 : 0, Math.sin(Math.PI * k) ** .7); if (k >= 1) tF = 0 }
    desenhar(); if (anim || est.giro && !parado || est.cresce !== metaC || tF) pede();
  }
  let mvp = null, olho = null;
  function matriz() {
    const { x, y, d, p, b } = est.cam, w = tela.clientWidth, h = tela.clientHeight, sb = Math.sin(b), cb = Math.cos(b), sp = Math.sin(p), cp = Math.cos(p), R = [cb, -sb, 0], Up = [sb * cp, cb * cp, sp], K = [-sb * sp, -cb * sp, cp]; olho = [x + K[0] * d, y + K[1] * d, K[2] * d];
    const dot = v => v[0] * olho[0] + v[1] * olho[1] + v[2] * olho[2], f = 1 / TAN, n = d * .05, F = d * 6, ox = (est.margem[3] - est.margem[1]) / w, oy = (est.margem[2] - est.margem[0]) / h, A1 = (F + n) / (n - F), B1 = 2 * F * n / (n - F), L = [R, Up, K], T = [-dot(R), -dot(Up), -dot(K)], m = new Float32Array(16);
    for (let c = 0; c < 4; c++) { const v = c < 3 ? [L[0][c], L[1][c], L[2][c], 0] : [...T, 1]; m[c * 4] = f * h / w * v[0] - ox * v[2]; m[c * 4 + 1] = f * v[1] - oy * v[2]; m[c * 4 + 2] = A1 * v[2] + B1 * v[3]; m[c * 4 + 3] = -v[2] } return m;
  }
  const projeta = (x, y, z = 0) => { const m = mvp, w = m[3] * x + m[7] * y + m[11] * z + m[15]; return w <= 0 ? null : [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2 * tela.clientWidth, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2 * tela.clientHeight] };
  const liga = (l, b, n, t, nm) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, t, nm, 0, 0) };
  const liga3 = k => { liga(A.p, buf[k + "p"], 3, gl.FLOAT, false); liga(A.n, buf[k + "n"], 3, gl.FLOAT, false); liga(A.h, buf[k + "h"], 2, gl.FLOAT, false); liga(A.d, buf[k + "d"], 4, gl.UNSIGNED_BYTE, true); liga(A.id, buf[k + "id"], 4, gl.UNSIGNED_BYTE, true) };
  function uniformes() {
    mvp = matriz(); gl.uniformMatrix4fv(U.m, false, mvp); gl.uniform3fv(U.olho, olho); gl.uniform1f(U.alt, est.cam.d * (.0034 - .0021 * Math.min(1, Math.max(0, (est.cam.d - 160) / 340)))); gl.uniform1f(U.cresce, est.cresce); gl.uniform1f(U.flash, est.flash); gl.uniform1f(U.foco, est.cam.d); gl.uniform1f(U.sombra, 0); gl.uniform1f(U.pick, 0); gl.uniform1f(U.linha, 0);
    gl.uniform3fv(U.cor, est.cores.sit.flat()); gl.uniform3fv(U.terra, est.cores.terra); gl.uniform3fv(U.ceu, est.cores.ceu);
  }
  function tamanho() { const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(tela.clientWidth * d), h = Math.round(tela.clientHeight * d); if (tela.width !== w || tela.height !== h) { tela.width = rotulos.width = w; tela.height = rotulos.height = h } return d }
  function desenhar() {
    if (!gl) return pintar();
    const d = tamanho(); if (!tela.width || !nv) return; gl.viewport(0, 0, tela.width, tela.height); const [r, g, b] = est.cores.terra; gl.clearColor(r, g, b, 1); gl.clearStencil(0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT); uniformes();
    /* grade de coordenadas */
    liga(A.p, buf.g, 3, gl.FLOAT, false); liga(A.d, buf.gd, 4, gl.UNSIGNED_BYTE, true); for (const k of ["n", "h", "id"]) gl.disableVertexAttribArray(A[k]); gl.vertexAttrib3f(A.n, 0, 0, 1); gl.vertexAttrib2f(A.h, 0, 0); gl.vertexAttrib4f(A.id, 0, 0, 0, 1); gl.disable(gl.DEPTH_TEST); gl.uniform1f(U.flash, 0); gl.drawArrays(gl.LINES, 0, grade); gl.uniform1f(U.flash, est.flash);
    /* sombra projetada: o estêncil evita escurecer duas vezes */
    liga3(""); if (est.cam.p > .05) { gl.uniform1f(U.sombra, 1); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR); gl.drawArrays(gl.TRIANGLES, 0, nv); gl.disable(gl.STENCIL_TEST); gl.disable(gl.BLEND); gl.uniform1f(U.sombra, 0) }
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.drawArrays(gl.TRIANGLES, 0, nv); liga3("l"); if (est.cam.d < 420) { gl.uniform1f(U.linha, 1); gl.drawArrays(gl.LINES, 0, nl) }
    escrever(d);
  }
  function escrever(d) {
    const w = tela.clientWidth, h = tela.clientHeight; rx.setTransform(d, 0, 0, d, 0, 0); rx.clearRect(0, 0, w, h); const fam = getComputedStyle(document.body).fontFamily, cx = []; rx.textAlign = "center"; rx.lineJoin = "round";
    const livre = b => b[0] > 4 && b[2] < w - 4 && b[1] > est.margem[0] * .6 && b[3] < h - est.margem[2] && !cx.some(c => c[0] < b[2] && c[2] > b[0] && c[1] < b[3] && c[3] > b[1]);
    const texto = (t, x, y, tam, peso, cor, borda) => { rx.font = `${peso} ${tam}px ${fam}`; const l = rx.measureText(t).width / 2, g = peso > 500 && est.muns.length > 60 && est.cam.d > 160 ? 34 : 0, b = [x - l - 5 - g, y - tam - g, x + l + 5 + g, y + 5 + g]; if (!livre(b)) return false; cx.push(b); rx.lineWidth = 4; rx.strokeStyle = borda; rx.strokeText(t, x, y); rx.fillStyle = cor; rx.fillText(t, x, y); return true };
    const css = c => `rgb(${c.map(v => Math.round(v * 255))})`, terra = css(est.cores.terra);
    if (!est.foco) for (const m of [...est.muns].sort((a, b) => b.n - a.n)) { const v = est.brasil ? 0 : m.r * est.F, q = projeta(m.x - Math.sin(est.cam.b) * v, m.y - Math.cos(est.cam.b) * v); if (q) texto(m.nome, q[0], q[1] + (v ? 16 : -8), 14, 620, est.cores.texto, terra) }
    else for (const m of est.muns) if (m !== est.foco) { const q = projeta(m.x, m.y); if (q) texto(m.nome, q[0], q[1], 13, 560, est.cores.fraco, terra) }
    if (!est.foco && est.cam.p < 1.2) { const p = est.passo, B = est.base, cada = (a, b, o, k, f) => { for (let i = Math.ceil((a / k + o) / p); i * p <= b / k + o; i++) f(i * p) }, gr = (v, a, b) => `${String(Math.abs(v)).replace(".", ",")}°${v ? " " + (v < 0 ? a : b) : ""}`; cada(B[0] - 20, B[2] + 20, est.lon0, est.kx, lo => { const q = projeta((lo - est.lon0) * est.kx, B[1] - 34); if (q) texto(gr(lo, "O", "L"), q[0], q[1], 13, 420, est.cores.fraco, terra) }); cada(B[1] - 20, B[3] + 20, est.lat0, est.ky, la => { const q = projeta(B[0] - 40, (la - est.lat0) * est.ky); if (q) texto(gr(la, "S", "N"), q[0], q[1], 13, 420, est.cores.fraco, terra) }) }
  }
  function apontar(x, y) {
    if (!gl) return tocado(x, y) || municipioPerto(x, y);
    const d = tamanho(), px = Math.round(x * d), py = tela.height - 1 - Math.round(y * d); gl.viewport(0, 0, tela.width, tela.height); uniformes(); gl.uniform1f(U.pick, 1); liga3(""); gl.enable(gl.DEPTH_TEST); gl.enable(gl.SCISSOR_TEST); const s = 5; gl.scissor(px - s, py - s, 2 * s + 1, 2 * s + 1); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, nv);
    const n = 2 * s + 1, q = new Uint8Array(n * n * 4); gl.readPixels(px - s, py - s, n, n, gl.RGBA, gl.UNSIGNED_BYTE, q); gl.disable(gl.SCISSOR_TEST); desenhar(); let melhor = null, md = 1e9;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const k = (j * n + i) * 4, id = q[k] + q[k + 1] * 256 + q[k + 2] * 65536; const di = (i - s) ** 2 + (j - s) ** 2; if (id && di < md) { md = di; melhor = imoveis[id - 1] } }
    return melhor || municipioPerto(x, y);
  }
  function municipioPerto(x, y) {
    if (est.foco) return null; let m0 = null, md = 34; for (const m of est.muns) { const q = projeta(m.x, m.y); if (q && Math.hypot(q[0] - x, q[1] - y) < md) { md = Math.hypot(q[0] - x, q[1] - y); m0 = m } } return m0 && { m: m0 };
  }

  /* ---------- gestos ---------- */
  const dedos = new Map(); let g0 = null, andou = false;
  const chao = (dx, dy) => { const e = 2 * TAN * est.cam.d / tela.clientHeight, sb = Math.sin(est.cam.b), cb = Math.cos(est.cam.b), v = dy / Math.max(.35, Math.cos(est.cam.p)); return [(-dx * cb + v * sb) * e, (dx * sb + v * cb) * e] };
  const limite = () => { const b = est.base; est.cam.x = Math.max(b[0], Math.min(b[2], est.cam.x)); est.cam.y = Math.max(b[1], Math.min(b[3], est.cam.y)); est.cam.d = Math.max(12, Math.min(1900, est.cam.d)); est.cam.p = Math.max(0, Math.min(1.25, est.cam.p)) };
  tela.addEventListener("pointerdown", e => { tela.setPointerCapture(e.pointerId); dedos.set(e.pointerId, [e.clientX, e.clientY]); andou = dedos.size > 1; est.giro = false; anim = null; g0 = null });
  tela.addEventListener("pointermove", e => {
    if (!dedos.has(e.pointerId) || !est.cam) return; const a = dedos.get(e.pointerId), dx = e.clientX - a[0], dy = e.clientY - a[1]; if (dedos.size === 1) { if (!andou && Math.hypot(dx, dy) < 7) return; andou = true; dedos.set(e.pointerId, [e.clientX, e.clientY]);
      if (e.buttons & 2 || e.shiftKey) { est.cam.b -= dx * .006; est.cam.p = gl ? Math.max(0, Math.min(1.25, est.cam.p - dy * .005)) : 0 } else { const [x, y] = chao(dx, dy); est.cam.x += x; est.cam.y += y } }
    else { dedos.set(e.pointerId, [e.clientX, e.clientY]); const [p, q] = [...dedos.values()], n = { d: Math.hypot(p[0] - q[0], p[1] - q[1]), a: Math.atan2(q[1] - p[1], q[0] - p[0]), x: (p[0] + q[0]) / 2, y: (p[1] + q[1]) / 2 }; if (g0) { est.cam.d *= g0.d / n.d; let da = n.a - g0.a; if (Math.abs(da) < 1) est.cam.b += da; const [x, y] = chao(n.x - g0.x, n.y - g0.y); est.cam.x += x; est.cam.y += y } g0 = n }
    limite(); pede();
  });
  const solta = e => { const tinha = dedos.delete(e.pointerId); g0 = null; if (tinha && !andou && e.type === "pointerup") { const b = tela.getBoundingClientRect(), o = apontar(e.clientX - b.left, e.clientY - b.top); if (o) aviso(o) } };
  tela.addEventListener("pointerup", solta); tela.addEventListener("pointercancel", solta); tela.addEventListener("contextmenu", e => e.preventDefault());
  tela.addEventListener("wheel", e => { e.preventDefault(); if (!est.cam) return; est.giro = false; anim = null; est.cam.d *= Math.exp(e.deltaY * .0012); limite(); pede() }, { passive: false });
  tela.addEventListener("webglcontextlost", e => { e.preventDefault(); aviso({ perdeu: true }) });

  return {
    carregar, detalhar, marcar, voar, est, chapa: !gl,
    cores(c) { est.cores = c; pede() },
    margem(m, dur) { est.margem = m; if (est.base && tela.clientWidth) voar(est.foco?.ibge, dur) },
    zoom(f) { est.giro = false; const c = { ...est.cam, d: Math.max(12, Math.min(1900, est.cam.d * f)) }; ir(c, 350) },
    plano(v) { if (!gl) return; est.plano = v; metaC = v ? 0 : 1; voar(est.foco?.ibge, 1100) },
    crescer() { est.cresce = parado ? 1 : 0; metaC = est.plano ? 0 : 1; antes = performance.now(); pede() },
    girar(v) { est.giro = v && !!gl; antes = performance.now(); pede() },
    pulsar(bit, fixo = false) { marcar(undefined, bit); est.fixo = fixo; if (bit == null) { est.flash = 0; tF = 0; pede(); return 0 } tF = performance.now(); antes = tF; pede(); return imoveis.reduce((s, o) => s + (o.mk >> bit & 1), 0) },
    redesenha: pede, agora() { if (est.cam) { cancelAnimationFrame(est.pedido); est.pedido = 0; anim = null; est.cresce = metaC; desenhar() } },
  };
}
