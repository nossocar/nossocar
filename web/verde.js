"use strict";
/* Reserva legal e APP. De longe não aparecem; de perto, a imagem do próprio Sicar, só do pedaço que está na tela; em um imóvel aberto, o desenho completo.
   O desenho vem do acervo (repositório dados-ambientais) ou, se ainda não está lá, da função verde/, que pergunta ao Sicar na hora e guarda a resposta. */
const Verde = (() => {
  const RESERVA = { arl_averbada: "averbada em cartório", arl_aprovada_nao_averbada: "aprovada e não averbada", arl_proposta: "proposta" };
  const APP = { app_rio_ate_10: "rio de até 10 m de largura", app_rio_10_a_50: "rio de 10 a 50 m", app_rio_50_a_200: "rio de 50 a 200 m", app_rio_200_a_600: "rio de 200 a 600 m", app_rio_acima_600: "rio com mais de 600 m",
    app_nascente_olho_dagua: "nascente", app_lago_natural: "lago ou lagoa", app_vereda: "vereda", app_banhado: "banhado", app_manguezal: "manguezal", app_restinga: "restinga",
    app_reservatorio_artificial_decorrente_barramento: "represa", app_reservatorio_geracao_energia_ate_24_08_2001: "represa de usina", app_area_topo_morro: "topo de morro",
    app_area_declividade_maior_45: "encosta com mais de 45°", app_area_altitude_superior_1800: "acima de 1.800 m de altitude", app_borda_chapada: "borda de chapada" };
  const ACERVO = "../dados-ambientais/", FUNCAO = "https://ilkkcruizmtrihkhbbyy.supabase.co/functions/v1/verde/", SICAR = "https://consulta.car.gov.br/geoserver/consulta_publica/wms", MUNDO = 40075016.68557849;
  const CAMADAS = [...Object.keys(RESERVA), ...Object.keys(APP)], feitos = new Map(), junto = (k, f) => { if (!feitos.has(k)) feitos.set(k, f().catch(e => { feitos.delete(k); throw e })); return feitos.get(k) };
  const gz = async r => JSON.parse(await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text());

  /* {carga, em, camadas: [[nome, m², desenho]], antigo} */
  async function noAcervo(cod) {
    const b = ACERVO + cod.slice(0, 2).toLowerCase() + "/", ibge = cod.slice(3, 10), nivel = await junto(b, async () => { const r = await fetch(b + "indice.json"); if (r.status === 404) return {}; if (!r.ok) throw Error(r.status); return r.json() }); if (nivel[ibge] == null) return null;
    const p = `${b}${ibge}-${cod.slice(11, 11 + nivel[ibge])}.json.gz`, l = await junto(p, async () => { const r = await fetch(p); if (r.status === 404) return []; if (!r.ok) throw Error(r.status); return gz(r) }), x = l.find(q => q[0] === cod); return x && { carga: x[1], em: x[2], camadas: x[3] };
  }
  async function naHora(cod) {
    const r = await fetch(`${FUNCAO}${cod}?forceFunctionRegion=sa-east-1`, { signal: AbortSignal.timeout(25000) }), j = await r.json(); if (!r.ok) throw Object.assign(Error(j.erro || r.status), { fora: j.manutencao }); return { carga: j.carga, em: j.em, camadas: j.c, antigo: !!j.antigo };
  }
  /* Os envios anteriores deste cadastro, que o Sicar guarda: [[dia, m², desenho], …]. desde: o dia do último envio que a base conhece. Só é pedido quando a pessoa toca no botão. */
  const historia = (cod, desde) => junto("h" + cod, async () => { const r = await fetch(`${FUNCAO}historia/${cod}?desde=${desde || ""}&forceFunctionRegion=sa-east-1`, { signal: AbortSignal.timeout(25000) }), j = await r.json(); if (!r.ok) throw Object.assign(Error(j.erro || r.status), { fora: j.manutencao }); return j });
  /* O governo às vezes tira o Sicar do ar, com aviso. Então dizemos isso, com a volta prevista, em vez de "tente de novo em um minuto". */
  const MESES = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split(" ");
  const aviso = m => `O Sicar está em manutenção${m.ate ? `, e o governo prevê a volta em ${+m.ate.slice(8, 10) === 1 ? "1º" : +m.ate.slice(8, 10)} de ${MESES[+m.ate.slice(5, 7) - 1]}, às ${+m.ate.slice(11, 13)}h${m.ate.slice(14, 16) === "00" ? "" : m.ate.slice(14, 16)}` : ""}.`;
  let olhou = 0, fora = null; const situacao = async () => { if (Date.now() - olhou > 3e5) { olhou = Date.now(); fora = await fetch(FUNCAO + "situacao?forceFunctionRegion=sa-east-1", { signal: AbortSignal.timeout(20000) }).then(r => r.json()).then(j => j.manutencao || null, () => null) } return fora };
  const buscar = cod => junto(cod, async () => await noAcervo(cod).catch(() => null) || naHora(cod));

  /* Área de vários desenhos que podem se cobrir (uma nascente cai dentro da faixa do rio): conta os pontos pintados. */
  function uniao(pols, X, Y, lat) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; const m = pols.map(p => p.map(n => n.map(([x, y]) => { const q = [X(x), -Y(y)]; a = Math.min(a, q[0]); c = Math.max(c, q[0]); b = Math.min(b, q[1]); d = Math.max(d, q[1]); return q }))), L = 1200, k = L / Math.max(c - a, d - b, 1), w = Math.max(1, Math.ceil((c - a) * k)), h = Math.max(1, Math.ceil((d - b) * k));
    const t = document.createElement("canvas"); t.width = w; t.height = h; const g = t.getContext("2d", { willReadFrequently: true }); for (const p of m) { g.beginPath(); for (const n of p) { n.forEach(([x, y], i) => g[i ? "lineTo" : "moveTo"]((x - a) * k, (y - b) * k)); g.closePath() } g.fill("evenodd") }
    const px = g.getImageData(0, 0, w, h).data; let s = 0; for (let i = 3; i < px.length; i += 4) s += px[i]; return s / 255 / k / k * Math.cos(lat * Math.PI / 180) ** 2;
  }
  /* Junta as camadas em dois grupos. area(pols) mede a união quando há mais de uma camada; com uma só, vale o número do Sicar. */
  function grupos(v, decodificar, area) {
    const um = NOMES => { const l = v.camadas.filter(c => NOMES[c[0]]), pols = l.flatMap(c => decodificar(c[2], 5)); if (!l.length) return null; const soma = l.reduce((s, c) => s + c[1], 0); return { pols, tipos: l.map(c => NOMES[c[0]]), m2: l.length > 1 ? Math.min(soma, area(pols)) : soma, cerca: l.length > 1, partes: l } };
    return { reserva: um(RESERVA), app: um(APP) };
  }
  /* Para baixar: um desenho por camada, com a área que o Sicar informa. */
  const CAMPOS = [["codigo", "texto"], ["tema", "texto"], ["camada", "texto"], ["area_ha", "numero"], ["sicar_de", "texto"]];
  const itens = (cod, v, decodificar) => v.camadas.map(([k, m2, t]) => ({ pols: decodificar(t, 5), p: { codigo: cod, tema: RESERVA[k] ? "Reserva legal" : "APP", camada: RESERVA[k] || APP[k], area_ha: m2 / 1e4, sicar_de: v.carga } }));
  /* A versão do Sicar é anterior à última mudança do contorno? Então a reserva e a APP são do desenho velho, e a conta sobre a área de hoje não vale. mudancas: [{dia, contorno}], ver Resposta.historia. */
  const doAnterior = (mudancas, carga) => !!carga && (mudancas || []).some(m => m.contorno != null && m.dia > carga);
  const lista = l => l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " e " + l.at(-1);

  /* A imagem pronta do Sicar para uma caixa em metros, da reserva ou da APP. Com código, só o que é daquele imóvel. */
  const COR = { reserva: "#a6f04a", app: "#38bdf8" }, DE = { reserva: Object.keys(RESERVA), app: Object.keys(APP) };
  const figura = (grupo, [a, b, c, d], w, h, cod) => `${SICAR}?${new URLSearchParams({ service: "WMS", version: "1.1.1", request: "GetMap", styles: "", srs: "EPSG:3857", format: "image/png", transparent: "true", layers: DE[grupo].map(x => "consulta_publica:" + x).join(","), bbox: [a, b, c, d].map(v => v.toFixed(2)).join(","), width: w, height: h, ...(cod ? { cql_filter: DE[grupo].map(() => `cod_imovel='${cod}'`).join(";") } : {}) })}`;
  /* Pede as duas imagens e troca as cores do Sicar pelas nossas, as mesmas do desenho completo. Devolve {reserva, app}, cada uma uma tela pronta. */
  async function pintadas(caixa, w, h, cod) {
    const uma = g => new Promise((ok, no) => { const i = new Image(); i.onload = () => { const t = document.createElement("canvas"); t.width = w; t.height = h; const q = t.getContext("2d"); q.drawImage(i, 0, 0); q.globalCompositeOperation = "source-in"; q.fillStyle = COR[g]; q.fillRect(0, 0, w, h); ok(t) }; i.onerror = () => no(Error("sem imagem")); i.src = figura(g, caixa, w, h, cod) });
    const [reserva, app] = await Promise.all([uma("reserva"), uma("app")]); return { reserva, app };
  }
  /* Pedaços de 512 pontos que cobrem a tela. v como em chao.js: centro em metros, metros por ponto e onde o centro cai na tela. */
  const PERTO = 20;
  function pedacos(v, w, h) {
    if (!(v.mpp <= PERTO)) return []; const z = Math.max(11, Math.min(16, Math.round(Math.log2(MUNDO / 512 / v.mpp)))), lado = MUNDO / 2 ** z, r = [], i0 = Math.floor((v.x - v.cx * v.mpp + MUNDO / 2) / lado), i1 = Math.floor((v.x + (w - v.cx) * v.mpp + MUNDO / 2) / lado), j0 = Math.floor((MUNDO / 2 - v.y - v.cy * v.mpp) / lado), j1 = Math.floor((MUNDO / 2 - v.y + (h - v.cy) * v.mpp) / lado);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) r.push([z, i, j]); return r;
  }
  /* Guarda as imagens já vistas e pede as que faltam, no máximo dois pedaços por vez e só depois que a pessoa para de mexer. */
  function mosaico(aoChegar) {
    const im = new Map(); let fila = [], andando = 0, relogio = 0;
    const anda = () => { while (andando < 2 && fila.length) { const [z, i, j] = fila.shift(), k = `${z}/${i}/${j}`; if (im.has(k)) continue; const lado = MUNDO / 2 ** z, x = i * lado - MUNDO / 2, y = MUNDO / 2 - (j + 1) * lado, f = { z, i, j, ok: false }; im.set(k, f); andando++; pintadas([x, y, x + lado, y + lado], 512, 512).then(t => { f.ok = true; f.t = t }, () => { f.falhou = true; setTimeout(() => im.delete(k), 15000) }).finally(() => { andando--; aoChegar(); anda() }) } if (im.size > 90) for (const [k, f] of im) { if (im.size < 60) break; if (f.ok) im.delete(k) } };
    return {
      /* devolve [quantas faltam, quantas falharam] do que está na tela */
      pintar(g, v, w, h) {
        const quero = pedacos(v, w, h), faltam = quero.filter(l => !im.has(l.join("/"))), z = quero[0]?.[0]; if (!quero.length) return [0, 0];
        for (const f of [...im.values()].filter(f => f.ok && Math.abs(f.z - z) < 3).sort((a, b) => (a.z === z) - (b.z === z))) { const lado = MUNDO / 2 ** f.z, e = lado / v.mpp, x = v.cx + (f.i * lado - MUNDO / 2 - v.x) / v.mpp, y = v.cy + (v.y - MUNDO / 2 + f.j * lado) / v.mpp; if (x < w && y < h && x + e > 0 && y + e > 0 && (f.z === z || !quero.every(l => im.get(l.join("/"))?.ok))) for (const c of ["reserva", "app"]) { g.globalAlpha = c === "app" ? .6 : .36; g.drawImage(f.t[c], x, y, e, e) } }
        g.globalAlpha = 1; clearTimeout(relogio); if (faltam.length) relogio = setTimeout(() => { fila = faltam; anda() }, 260); return [quero.filter(l => !im.get(l.join("/"))?.ok).length, quero.filter(l => im.get(l.join("/"))?.falhou).length];
      },
    };
  }
  return { RESERVA, APP, CAMADAS, PERTO, CAMPOS, itens, buscar, historia, aviso, situacao, uniao, grupos, doAnterior, lista, COR, figura, pintadas, pedacos, mosaico };
})();
if (typeof module !== "undefined") module.exports = Verde;
