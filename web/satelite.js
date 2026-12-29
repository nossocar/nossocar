"use strict";
/* O imóvel sobre a foto de satélite, em dois momentos: antes de 31/07/2019 e hoje. Por cima, a vegetação que o INPE viu cair depois do
   marco, com os mesmos polígonos que entram na conta do crédito rural (ver manchas em nossocar/credito.py).
   As fotos são mosaicos Sentinel-2 sem nuvens da EOX, de uso livre sem fins comerciais e com crédito. Trocar de fonte é trocar FOTO. */
const Satelite = (() => {
  const FOTO = [{ ano: 2018, dados: "2017 & 2018", botao: "Antes, 2018" }, { ano: 2025, dados: "2025", botao: "Agora, 2025" }];
  const ladrilho = (ano, z, x, y) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless${ano > 2016 ? "-" + ano : ""}_3857/default/g/${z}/${y}/${x}.jpg`;
  const QUADRO = .25, ZMAX = 14, PERTO = 16.6;       // a foto tem 10 m por ponto: além de PERTO só haveria borrão
  /* Mundo de 0 a 1, na projeção dos ladrilhos. */
  const X = lon => (lon + 180) / 360, Y = lat => { const s = Math.sin(lat * Math.PI / 180); return .5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
  const LAT = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;

  function limites(pols) { let a = 999, b = 999, c = -999, d = -999; for (const p of pols) for (const [x, y] of p[0]) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y) } return [a, b, c, d] }
  /* Centro e aproximação para o imóvel caber com folga, sem ficar atrás dos botões: [em cima, embaixo] são os pontos já ocupados. */
  function enquadrar([a, b, c, d], w, h, [topo, pe] = [0, 0]) {
    const lx = Math.max(X(c) - X(a), 1e-9), ly = Math.max(Y(b) - Y(d), 1e-9), z = Math.max(3, Math.min(PERTO - .8, Math.log2(Math.min(w * .8 / lx, (h - topo - pe) * .84 / ly) / 256)));
    return { x: (X(a) + X(c)) / 2, y: (Y(b) + Y(d)) / 2 + (pe - topo) / 2 / (256 * 2 ** z), z };
  }
  /* Ladrilhos que cobrem a tela: [z, x, y]. */
  function ladrilhos(v, w, h, nitidez = 1) {
    const z = Math.max(2, Math.min(ZMAX, Math.round(v.z + Math.log2(nitidez) / 2))), n = 2 ** z, e = 256 * 2 ** v.z, r = [];
    for (let i = Math.floor((v.x - w / 2 / e) * n); i <= Math.floor((v.x + w / 2 / e) * n); i++) for (let j = Math.floor((v.y - h / 2 / e) * n); j <= Math.floor((v.y + h / 2 / e) * n); j++) if (i >= 0 && j >= 0 && i < n && j < n) r.push([z, i, j]);
    return r;
  }
  function quadros([a, b, c, d]) { const r = []; for (let i = Math.floor(a / QUADRO); i <= Math.floor(c / QUADRO); i++) for (let j = Math.floor(b / QUADRO); j <= Math.floor(d / QUADRO); j++) r.push(`${i}_${j}`); return r }
  const cruza = (p, q) => p[0] < q[2] && p[2] > q[0] && p[1] < q[3] && p[3] > q[1];

  /* Desenhos perto do imóvel: [rótulo, polígonos]. desmate/ tem o ano, embargos/ o termo e o dia, e florestas/ nada. Um quadrado sem arquivo é um lugar sem registro. */
  async function manchas(pols, decodificar, base = "desmate/") {
    const cx = limites(pols), q = quadros(cx); if (q.length > 60) return [];
    const partes = await Promise.all(q.map(async n => { const r = await fetch(`${base}${n}.json.gz`); if (r.status === 404) return []; if (!r.ok) throw Error(r.status); return JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text()) }));
    const vistos = new Set(), r = [];
    for (const [ano, t, dia] of partes.flat()) { if (vistos.has(t)) continue; vistos.add(t); const p = decodificar(t, 5); if (cruza(limites(p), cx)) r.push([ano, p, dia]) }
    return r;
  }

  /* Monta a vista em el. op.auto = false espera a pessoa pedir a foto, porque o servidor da foto fica sabendo que área ela olha. */
  function montar(el, pols, op) {
    const cx = limites(pols), ox = X((cx[0] + cx[2]) / 2), oy = Y((cx[1] + cx[3]) / 2), E = 2 ** 24, via = ps => ps.map(p => p.map(a => "M" + a.map(([x, y]) => `${((X(x) - ox) * E).toFixed(1)} ${((Y(y) - oy) * E).toFixed(1)}`).join("L") + "Z").join("")).join("");
    const d = via(pols), id = "s" + (montar.vez = (montar.vez || 0) + 1);
    el.classList.remove("com-foto"); el.innerHTML = `<div class="s-fotos" aria-hidden="true"></div><svg class="s-traco" role="img" aria-label="${op.rotulo || "Contorno do imóvel"}"><defs><clipPath id="${id}"><path d="${d}" clip-rule="evenodd"/></clipPath></defs><g><path class="s-fora" fill-rule="evenodd"/><path class="s-dentro" d="${d}" fill-rule="evenodd" style="fill:${op.cor}"/><g clip-path="url(#${id})" class="s-manchas"></g><path class="s-sombra" d="${d}"/><path class="s-linha" d="${d}"/></g></svg>
    <div class="s-zoom"><button data-z="1" aria-label="Aproximar">+</button><button data-z="-1" aria-label="Afastar">−</button></div>
    <div class="s-legendas"></div>
    <div class="s-base"><div class="s-anos" role="group" aria-label="Data da foto"></div><p class="s-aviso" role="status" hidden></p><div class="s-pe"><span class="s-escala"><i></i><b></b></span><span class="s-credito"></span></div></div>`;
    const Q = s => el.querySelector(s), fotos = Q(".s-fotos"), g = Q("svg>g"), camadas = {}; let w = 1, h = 1, v, ano = null, pedido = 0, erros = 0, certos = 0;
    const folga = () => w < 700 ? [46, 92] : [0, 60];
    const medir = () => { w = el.clientWidth || 1; h = el.clientHeight || 1 };
    const por = (i, [z, x, y]) => { const e = 256 * 2 ** v.z, t = e / 2 ** z; i.style.transform = `translate(${(x * t - v.x * e + w / 2).toFixed(2)}px,${(y * t - v.y * e + h / 2).toFixed(2)}px) scale(${((t + .6) / 256).toFixed(5)})` };
    function pintar() {
      const e = 256 * 2 ** v.z, k = e / E; g.setAttribute("transform", `translate(${(ox - v.x) * e + w / 2} ${(oy - v.y) * e + h / 2}) scale(${k})`);
      const a = ((v.x - ox) * e - w) / k, b = ((v.y - oy) * e - h) / k; Q(".s-fora").setAttribute("d", `M${a} ${b}h${2 * w / k}v${2 * h / k}h${-2 * w / k}Z${d}`);
      const m = 40075016.7 * Math.cos(LAT(v.y) * Math.PI / 180) / e, s = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000].filter(x => x / m <= Math.min(150, w * .3)).at(-1) || 10; Q(".s-escala i").style.width = s / m + "px"; Q(".s-escala b").textContent = s < 1000 ? s + " m" : s / 1000 + " km";
      if (ano == null) return;
      const c = camadas[ano], quero = ladrilhos(v, w, h, Math.min(devicePixelRatio || 1, 2)), nomes = new Set(quero.map(String));
      for (const [n, i] of c.i) por(i, i.lugar);
      for (const l of quero) if (!c.i.has(String(l))) { const i = new Image(); i.alt = ""; i.decoding = "async"; i.draggable = false; i.lugar = l; i.onload = () => { i.className = "ok"; certos++; faxina(c) }; i.onerror = () => { c.i.delete(String(l)); i.remove(); if (++erros > 3 && !certos) avisar("A foto não chegou agora. O contorno e os dados ao lado continuam valendo.") }; c.i.set(String(l), i); por(i, l); c.el.append(i); i.src = ladrilho(ano, ...l) }
      c.nomes = nomes; faxina(c);
    }
    const faxina = c => { if ([...c.nomes].every(n => !c.i.has(n) || c.i.get(n).className)) for (const [n, i] of c.i) if (!c.nomes.has(n)) { i.remove(); c.i.delete(n) } };
    const avisar = t => { const a = Q(".s-aviso"); a.hidden = !t; a.textContent = t || "" };
    function foto(n) {
      ano = n; el.classList.add("com-foto"); if (!camadas[n]) { const c = document.createElement("div"); fotos.append(c); camadas[n] = { el: c, i: new Map(), nomes: new Set() } }
      for (const k in camadas) camadas[k].el.classList.toggle("vez", +k === n); const f = FOTO.find(x => x.ano === n);
      Q(".s-credito").innerHTML = `Foto: <a href="https://cloudless.eox.at" target="_blank" rel="noopener">EOxCloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data ${f.dados})`; botoes(); pintar();
    }
    function botoes() {
      const b = Q(".s-anos"); b.innerHTML = ano == null ? `<button class="forte" data-a="${FOTO.at(-1).ano}">Ver na foto de satélite</button>` : FOTO.map(f => `<button data-a="${f.ano}" aria-pressed="${f.ano === ano}">${f.botao}</button>`).join("");
      for (const x of b.children) x.onclick = () => { avisar(""); foto(+x.dataset.a) };
    }
    const zoom = (dz, px = w / 2, py = h / 2) => { const z = Math.max(3, Math.min(PERTO, v.z + dz)), e = 256 * 2 ** v.z, f = 256 * 2 ** z; v = { x: v.x + (px - w / 2) * (1 / e - 1 / f), y: v.y + (py - h / 2) * (1 / e - 1 / f), z }; pedir() };
    const pedir = () => { if (!pedido) pedido = requestAnimationFrame(() => { pedido = 0; if (el.isConnected) pintar() }) };
    for (const b of el.querySelectorAll(".s-zoom button")) b.onclick = () => zoom(+b.dataset.z * .8);
    const dedos = new Map(); let vao = 0; el.onwheel = e => { e.preventDefault(); const r = el.getBoundingClientRect(); zoom(-Math.sign(e.deltaY) * Math.min(.5, Math.abs(e.deltaY) / 240), e.clientX - r.left, e.clientY - r.top) };
    el.onpointerdown = e => { if (e.target.closest("button,a")) return; dedos.set(e.pointerId, [e.clientX, e.clientY]); el.setPointerCapture(e.pointerId); vao = 0 };
    el.onpointermove = e => {
      const a = dedos.get(e.pointerId); if (!a) return; const s = 256 * 2 ** v.z, n = dedos.size; v = { ...v, x: v.x - (e.clientX - a[0]) / s / n, y: v.y - (e.clientY - a[1]) / s / n }; dedos.set(e.pointerId, [e.clientX, e.clientY]);
      if (n === 2) { const [p, q] = [...dedos.values()], t = Math.hypot(p[0] - q[0], p[1] - q[1]), r = el.getBoundingClientRect(); if (vao) zoom(Math.log2(t / vao), (p[0] + q[0]) / 2 - r.left, (p[1] + q[1]) / 2 - r.top); vao = t } pedir();
    };
    el.onpointerup = el.onpointercancel = e => { dedos.delete(e.pointerId); vao = 0 };
    medir(); v = enquadrar(cx, w, h, folga()); botoes(); pintar(); if (op.auto) foto(FOTO.at(-1).ano); else if (op.nota) avisar(op.nota);
    const olho = new ResizeObserver(() => { if (!el.isConnected || !el.clientWidth) return; const antes = [w, h]; medir(); if (antes[0] !== w || antes[1] !== h) { v = enquadrar(cx, w, h, folga()); pedir() } }); olho.observe(el);
    return {
      foto,
      /* tipo: reserva, app, floresta, desmate ou embargo. Cada camada tem a própria legenda, que também a reduz a contorno para deixar ver a foto. */
      camada(tipo, lista, texto) {
        if (!lista.length || Q(`.s-${tipo}`)) return; const g = document.createElementNS("http://www.w3.org/2000/svg", "g"), grupos = tipo === "desmate" ? [...new Set(lista.map(x => x[0]))].sort() : [null]; g.setAttribute("class", `s-camada s-${tipo}`);
        g.innerHTML = grupos.map(a => `<path fill-rule="${tipo === "desmate" ? "evenodd" : "nonzero"}" d="${lista.filter(x => a == null || x[0] === a).map(([, p]) => via(p)).join("")}"/>`).join("");
        const ordem = ["reserva", "app", "floresta", "desmate", "embargo"], caixa = Q(".s-manchas"), depois = [...caixa.children].find(c => ordem.findIndex(o => c.classList.contains("s-" + o)) > ordem.indexOf(tipo)); caixa.insertBefore(g, depois || null);
        const b = document.createElement("button"); b.className = `s-legenda s-l-${tipo}`; b.setAttribute("aria-pressed", true); b.title = "Mostrar ou esconder"; b.innerHTML = `<i></i><span>${texto}</span>`; b.onclick = () => { b.setAttribute("aria-pressed", !g.classList.toggle("so-traco")) }; Q(".s-legendas").append(b);
      }, fechar() { olho.disconnect() },
    };
  }
  return { FOTO, X, Y, LAT, limites, enquadrar, ladrilhos, quadros, manchas, montar, ladrilho };
})();
if (typeof module !== "undefined") module.exports = Satelite;
