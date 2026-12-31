"use strict";
/* A entrada do site: uma pergunta, o Brasil à noite e a queda até o lugar procurado. Quatro destinos: um imóvel, um município, um estado
   ou uma lista de códigos. Lê os mesmos arquivos do painel (ver nossocar/empacotar.py) e confere cada um antes de responder. */
{
const $ = s => document.querySelector(s), corpo = document.body, N = Nucleo, C = Credito, R = Resposta;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), num = n => Math.round(n).toLocaleString("pt-BR"), dia = d => d ? d.split("-").reverse().join("/") : "não informada";
const calmo = matchMedia("(prefers-reduced-motion: reduce)").matches, espera = ms => new Promise(r => setTimeout(r, ms));
const lim = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mist = (a, b, t) => a + (b - a) * t, suave = (a, b, v) => { const t = lim((v - a) / (b - a)); return t * t * (3 - 2 * t) };
const vaivem = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, freia = t => 1 - (1 - t) ** 3;
const plural = (n, um, varios) => `${num(n)} ${n === 1 ? um : varios}`;

/* ---------- dados: os sites das regiões ---------- */
const REGIOES = { norte: "ac am ap pa ro rr to", nordeste: "al ce ma pb pe pi rn se", bahia: "ba", "centro-oeste": "df go ms mt", sudeste: "es mg rj sp", sul: "pr rs sc" };
const NOME_UF = { ac: "Acre", al: "Alagoas", am: "Amazonas", ap: "Amapá", ba: "Bahia", ce: "Ceará", df: "Distrito Federal", es: "Espírito Santo", go: "Goiás", ma: "Maranhão", mg: "Minas Gerais", ms: "Mato Grosso do Sul", mt: "Mato Grosso", pa: "Pará", pb: "Paraíba", pe: "Pernambuco", pi: "Piauí", pr: "Paraná", rj: "Rio de Janeiro", rn: "Rio Grande do Norte", ro: "Rondônia", rr: "Roraima", rs: "Rio Grande do Sul", sc: "Santa Catarina", se: "Sergipe", sp: "São Paulo", to: "Tocantins" };
const baseDe = uf => `../dados-${Object.keys(REGIOES).find(r => REGIOES[r].split(" ").includes(uf))}/${uf}/`;
const feitos = new Map(), junto = (k, f) => { if (!feitos.has(k)) feitos.set(k, f().catch(e => { feitos.delete(k); throw e })); const p = feitos.get(k); feitos.delete(k); feitos.set(k, p); return p };
async function busca(url, como = "json") {
  for (let t = 0; ; t++) try {
    const r = await fetch(url); if (!r.ok) throw Error(`${url}: ${r.status}`); const x = url.split("?")[0].endsWith(".gz") ? await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text() : await r.text(); return como === "txt" ? x : JSON.parse(x);
  } catch (e) { if (t >= 2 || /: 4\d\d$/.test(e.message)) throw e; await espera(400 * 2 ** t) }
}
const indices = () => junto("indices", async () => { const l = (await Promise.all(Object.keys(REGIOES).map(r => busca(`../dados-${r}/indice.json`).then(l => l.filter(e => REGIOES[r].includes(e.uf.toLowerCase()))).catch(() => [])))).flat(); if (!l.length) throw Error("sem índice"); return l.map(e => ({ ...e, uf: e.uf.toLowerCase() })) });
const estado = uf => junto("e" + uf, async () => {
  const b = baseDe(uf), atual = await busca(b + "atual.json"), [txt, cred, prob, diario] = await Promise.all([busca(`${b}publicacoes/${String(atual.publicacao).padStart(6, "0")}.json`, "txt"), busca(b + "credito.json").catch(() => null), busca(b + "problemas.json").catch(() => null), busca(b + "diario.txt", "txt").catch(() => "")]);
  return { uf, b, atual, txt, man: JSON.parse(txt), cred, prob, diario };
});
/* O arquivo de crédito do município, conferido contra a impressão digital do índice do estado. */
const creditoDe = (E, ibge) => junto("c" + E.uf + ibge, async () => { const i = E.cred ? E.cred.municipios.findIndex(m => m[0] === ibge) : -1; if (i < 0) return null; const h = E.cred.municipios[i][1], t = await busca(`${E.b}c/${i}.json.gz?h=${h.slice(0, 12)}`, "txt"); if (N.sha256(t) !== h) throw Error("arquivo alterado"); return { ...JSON.parse(t), ibama: E.cred.total.ibama_em, medido: E.cred.total.medido, app: !!E.cred.total.recompor } });
const municipio = (uf, ibge) => junto("m" + uf + ibge, async () => {
  const velhos = [...feitos.keys()].filter(k => /^m[a-z]{2}\d/.test(k)); for (const k of velhos.slice(0, -4)) feitos.delete(k);           // cada município pode pesar alguns megabytes: guardamos os últimos
  const E = await estado(uf), i = E.man.municipios.findIndex(m => m.ibge === ibge); if (i < 0) return null; const [d, c] = await Promise.all([busca(`${E.b}d/${i}.json.gz`), creditoDe(E, ibge).catch(() => null)]); return { E, i, m: E.man.municipios[i], r: d[`municipios/${ibge}.json`], d, c };
});
const bloco = (M, cod) => { const p = N.particao(cod, M.r.particoes); return [p, M.d[`imoveis/${M.m.ibge}/${p.toString(16).padStart(3, "0")}.json`] || []] };
async function imovel(cod) {
  const ibge = cod.slice(3, 10), acha = async uf => { const M = NOME_UF[uf] && await municipio(uf, ibge), reg = M && bloco(M, cod)[1].find(x => x[0] === cod); return reg ? { uf, M, reg, cod, x: M.c && C.achar(M.c, cod), pols: reg[8] ? N.decodificar(reg[8]) : null } : null };
  const uf = cod.slice(0, 2).toLowerCase(), D = await acha(uf); if (D) return D; const f = (await indices().catch(() => [])).find(e => e.fora?.includes(cod)); return f && f.uf !== uf ? acha(f.uf) : null;      // o limite do estado foi corrigido
}
const lido = E => { const q = N.quando(E.atual.lido); return q ? `<p class="nota">Cadastro lido do Sicar ${q}.</p>` : "" };      // só aparece quando a base publicada diz a hora
/* Refaz as contas do registro até o diário público, neste aparelho. */
async function verdadeiro({ M, cod, reg }) {
  const [p, regs] = bloco(M, cod), { man, atual, txt, diario, cred } = M.E, sha = N.hex(await N.sha(txt)); if (N.hex(await N.raizParticao(regs)) !== M.r.raizes[p] || sha !== atual.manifesto || !diario.includes(sha)) return { ok: false };
  const c = await N.comprovante(reg, regs, M.r, man, sha); if (!await N.conferir(c)) return { ok: false };
  /* o selo do dia: cobre também a conferência com as listas públicas, com a hora assinada por uma autoridade externa (nossocar/selo.py) */
  const s = await junto("s" + M.E.uf, () => busca(M.E.b + "selo.json").catch(() => null)), elo = s && JSON.parse(s.linha); if (!elo || !cred || elo.raiz !== man.raiz || elo.credito !== await N.raizCredito(cred.municipios)) return { ok: true, c };
  const hora = s.tsr ? await N.lerCarimbo(N.de64(s.tsr), s.linha) : null; return { ok: !s.tsr || hora === s.quando, c, s, hora };
}
const hora_ = h => { const [d, t] = new Date(h).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).split(/,? /); return `${d}, às ${t.replace(/^0?(\d+):(\d+)$/, "$1h$2")}` };

/* ---------- a cena ---------- */
let W = innerWidth, H = innerHeight, largo = W >= 860, dpr = 1, globo = null, luzes = [], soma = [], celula = new Map(), LUZ = null;
const mundo = $("#mundo"), chaoEl = $("#chao"), traco = $("#traco"), t2 = traco.getContext("2d"), chao = Chao.montar({ 2018: $("#antes"), 2025: $("#hoje") }, () => sujo = true);
/* v: onde olha (lo, la), metros de mapa por ponto da tela, inclinação, onde o alvo cai na tela a partir do centro, e a força das torres. */
const v = { lo: 26, la: 4, mpp: 14000, inc: 8, ox: 0, oy: 0, torre: 1 }; let arr = { lo: 0, la: 0 }, op = 0, troca = 1300;
let modo = "abrindo", anima = null, varre = null, corte = 0, tracado = 1, sujo = true, rodando = false, ultimo = 0, inicio = 0, mexendo = 0;
let virada = 1;             // de uma data da história para outra, de 0 a 1
let cena = null;            // o que está desenhado no chão: {tipo: "imovel" ou "municipio", ...}
/* no celular a folha cobre a parte de baixo: ali o mapa não é pedido nem pintado */
const aVista = () => largo || !corpo.classList.contains("folha-aberta") ? H : Math.ceil(livre()[3]) + 22, saltos = () => largo ? [6, 4, 2, 0] : [7, 5, 2, 0];      // a mais larga cobre a tela inteira na troca do globo pela foto
const pe = () => corpo.classList.contains("na-historia") ? largo ? 92 : 80 : 0;        // o que a barra das datas cobre
const livre = () => largo ? [0, 0, W - Math.min(520, W * .42) - 24, H] : [0, 0, W, H * .43];
const casa = () => largo ? { lo: -53.5, la: -14.5, mpp: .86 * 6378137 / H / Math.cos(14.5 * Math.PI / 180), inc: 40, ox: W * .2, oy: H * .05, torre: 1 } : { lo: -54, la: -14, mpp: Math.max(.82 / W, .62 / H) * 6378137 / Math.cos(14 * Math.PI / 180), inc: 30, ox: 0, oy: -H * .22, torre: 1 };
/* enquadra uma caixa [oeste, sul, leste, norte] na parte livre da tela */
function enquadra([a, b, c, d], folga = .86, minimo = 0) { const [x0, y0, x1, y] = livre(), y1 = y - pe(), topo = pe() ? largo ? 60 : 40 : largo ? 0 : 20, lx = Chao.X(c) - Chao.X(a), ly = Chao.Y(d) - Chao.Y(b); return { lo: (a + c) / 2, la: Chao.LAT((Chao.Y(b) + Chao.Y(d)) / 2), mpp: Math.max(lx / ((x1 - x0) * folga), ly / ((y1 - y0 - topo) * folga), minimo), ox: (x0 + x1) / 2 - W / 2, oy: (y0 + y1 + topo) / 2 - H / 2 } }
const visao = () => ({ x: Chao.X(v.lo), y: Chao.Y(v.la), mpp: v.mpp, cx: W / 2 + v.ox, cy: H / 2 + v.oy });

function medir() {
  W = innerWidth; H = innerHeight; largo = W >= 860; dpr = Math.min(devicePixelRatio || 1, largo ? 2 : 1.75); globo?.medir(W, H, largo ? dpr : Math.min(dpr, 1.5)); chao.medir(W, H, dpr); traco.width = Math.round(W * dpr); traco.height = Math.round(H * dpr); posto = null; sujo = true;
  if (!anima && modo !== "abrindo") Object.assign(v, alvoAtual()); guia();
}
const alvoAtual = () => modo === "casa" ? casa() : cena?.alvo ? cena.alvo() : ultimoAlvo?.() || casa(); let ultimoAlvo = null;
function desenhar() {
  let vivo = false; if (op < 1 && globo) { const a = { ...v, lo: v.lo + arr.lo, la: v.la + arr.la }; globo.u.noite.value = noite(); globo.u.torre.value = v.torre * suave(900, desceDe ? Math.min(2600, desceDe) : 1500, v.mpp); globo.u.esc.value = lim(v.mpp / casa().mpp, .3, 1); globo.desenhar(a) }
  chaoEl.style.opacity = op; corpo.classList.toggle("no-chao", op > .5); if (op > 0) { const a = visao(); const y = aVista(); chao.andar(!!anima || !!mexendo); const p = !anima && cena?.passo; vivo = p ? chao.pintar(p.foto, a, false, y, 2025, cena.fotoAntes, vaivem(virada)) : chao.pintar(2025, a, !!anima, y); if (corte > 0) vivo = chao.pintar(2018, a, false, y) || vivo; riscar() } return vivo;
}
let amanhece = 1, desceDe = 0; const noite = () => modo === "abrindo" ? amanhece : desceDe ? suave(Math.log(650), Math.log(desceDe), Math.log(v.mpp)) : suave(1050, 1400, v.mpp);      // na descida o dia nasce aos poucos, não de uma vez
function laco(t) {
  if (!rodando) return; const dt = Math.min(60, t - ultimo); ultimo = t; let vivo = false;
  if (anima) { vivo = true; const a = anima; a.t = Math.min(a.teto?.() ?? 1, a.t + dt / a.ms); a.passo(a.t); if (a.t >= 1 && anima === a) { anima = null; sujo = true; a.fim?.() } }
  /* o globo volta ao lugar e descansa: no computador balança uma vez, no celular fica parado */
  if (modo === "casa" && !calmo && !anima) {
    if (!puxa && (arr.lo || arr.la)) { vivo = true; arr.lo *= .96; arr.la *= .96; if (Math.abs(arr.lo) + Math.abs(arr.la) < .02) arr = { lo: 0, la: 0 } }
    if (largo && t - inicio < BALANCO) { vivo = true; v.lo = casa().lo + Math.sin((t - inicio) / BALANCO * 2 * Math.PI) * 2.6 }
  }
  if (varre) { vivo = true; varre.t = lim(varre.t + dt / varre.ms); corte = mist(varre.de, varre.ate, vaivem(varre.t)); guia(); if (varre.t >= 1) varre = null }
  if (virada < 1 && cena?.passo && !anima) { vivo = true; virada = lim(virada + dt / 800) }
  if (tracado < 1 && cena && !anima) { vivo = true; tracado = lim(tracado + dt / 1100) }
  if (vivo || sujo) { sujo = false; quieto = 0; if (desenhar()) sujo = true } else quieto += dt;
  /* sem nada para mostrar, olha só dez vezes por segundo: o celular descansa */
  if (quieto > 1200) soneca = setTimeout(() => requestAnimationFrame(laco), 100); else requestAnimationFrame(laco);
}
const BALANCO = 32000; let quieto = 0, soneca = 0; const acorda = () => { quieto = 0; if (soneca && rodando) { clearTimeout(soneca); requestAnimationFrame(laco) } soneca = 0 };
for (const n of ["pointerdown", "pointermove", "wheel", "keydown"]) addEventListener(n, acorda, { capture: true, passive: true });
const ligar = () => { if (rodando || document.hidden) return; rodando = true; ultimo = performance.now(); requestAnimationFrame(laco) };
document.addEventListener("visibilitychange", () => document.hidden ? rodando = false : ligar());
const animar = (ms, passo, fim, teto) => anima = { t: 0, ms: calmo ? 1 : ms, passo, fim, teto };

/* ---------- a viagem ---------- */
/* De qualquer lugar para qualquer lugar: sobe o bastante para enxergar os dois, anda enquanto está alto e desce. */
function voar(para, { ms, noChao = false, pronto, fim } = {}) {
  const de = { ...v, lo: v.lo + arr.lo, la: v.la + arr.la }, daqui = op >= 1; arr = { lo: 0, la: 0 }; const b = { torre: 1, inc: 0, ...para }, xa = Chao.X(de.lo), ya = Chao.Y(de.la), xb = Chao.X(b.lo), yb = Chao.Y(b.la), longe = Math.hypot(xb - xa, yb - ya), la = Math.log(de.mpp), lb = Math.log(b.mpp), alto = Math.log(Math.max(1, longe / Math.min(W, H) / .9)), sobe = Math.max(0, alto - Math.max(la, lb));
  const altura = t => mist(la, lb, vaivem(t)) + sobe * Math.sin(Math.PI * t) ** 2, PASSOS = 60, ande = [0]; for (let i = 1; i <= PASSOS; i++) ande[i] = ande[i - 1] + Math.exp(altura((i - .5) / PASSOS)); const andou = t => { const k = t * PASSOS, i = Math.min(PASSOS - 1, Math.floor(k)); return (ande[i] + (ande[i + 1] - ande[i]) * (k - i)) / ande[PASSOS] };
  /* inclinação: cai a zero antes de tocar o chão e volta depois de sair dele */
  const giro = t => noChao || daqui ? (daqui ? 0 : de.inc * (1 - suave(.04, .4, t))) + (noChao ? 0 : b.inc * suave(.6, 1, t)) : mist(de.inc, b.inc, vaivem(t));
  troca = Math.max(1300, daqui ? de.mpp * 2.2 : 0, noChao ? b.mpp * 2.2 : 0); const op0 = op, dura = ms ?? (noChao || daqui ? 2600 + 420 * Math.min(6, Math.abs(la - lb) + sobe) : 1700) * (voos++ && noChao ? .75 : 1), alvo = { x: xb, y: yb, mpp: b.mpp, cx: W / 2 + b.ox, cy: H / 2 + b.oy }, saiu = performance.now();
  if (noChao) chao.preparar(2025, alvo, aVista(), saltos()); desceDe = noChao && !daqui && de.mpp > 1500 ? Math.min(3600, de.mpp) : 0;
  const passo = t => {
    const g = andou(t); v.lo = Chao.LON(mist(xa, xb, g)); v.la = Chao.LAT(mist(ya, yb, g)); v.mpp = Math.exp(altura(t)); v.inc = giro(t); const s = suave(.03, .62, t); v.ox = mist(de.ox, b.ox, s); v.oy = mist(de.oy, b.oy, s); v.torre = mist(de.torre, b.torre, s);
    const c = suave(0, 1, (Math.log(troca) - Math.log(v.mpp)) / Math.log(noChao && !daqui ? 4.5 : 1.75)); const ja = suave(0, .15, t); op = !globo ? 1 : t >= 1 ? +noChao : !noChao ? Math.min(c, op0) * (1 - suave(.45, .95, t)) : daqui ? c : Math.max(c * ja, op0 * (1 - ja));
  };
  /* a queda espera no alto até haver foto para mostrar, no máximo alguns segundos */
  const teto = () => !noChao || chao.semFoto || performance.now() - saiu > 6000 || chao.chegaram(2025, alvo, aVista()) ? 1 : .55;
  animar(dura, passo, fim, teto); if (calmo) { anima = null; passo(1); fim?.(); sujo = true }
}
let voos = 0, falado = 0; function falar(t, fica) { const l = $("#lugar"); if (l.textContent === t && !fica) return; l.classList.remove("vem", "fica"); void l.offsetWidth; l.textContent = t; falado = performance.now(); if (t) l.classList.add(fica ? "fica" : "vem") }

/* ---------- o que se risca por cima da foto ---------- */
const verdes = Verde.mosaico(() => sujo = true); let refeitas = 0;
const COR = { brasa: "232,84,52", sol: "244,184,72", ok: "116,214,160", claro: "255,241,204" };       // claro: quem ficou depois de um filtro
/* anéis em metros, a partir do centro: as contas ficam pequenas e o desenho não treme */
const relativo = (pols, x0, y0) => pols.map(p => p.map(a => a.map(([x, y]) => [Chao.X(x) - x0, Chao.Y(y) - y0])));
const via = (p, pols) => { for (const pol of pols) for (const a of pol) { a.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath() } return p };
/* O mesmo desenho sem os vértices que a tela não mostra: folga é a distância, em metros, que cabe em menos de um ponto. */
const viaLeve = (p, pols, folga) => {
  const f2 = folga * folga; for (const pol of pols) for (const a of pol) {
    const n = a.length; let [x, y] = a[0]; p.moveTo(x, y); if (n < 6) for (let i = 1; i < n; i++) p.lineTo(a[i][0], a[i][1]);
    else { const meio = n >> 1; for (let i = 1; i < n - 1; i++) { const [u, w] = a[i], dx = u - x, dy = w - y; if (dx * dx + dy * dy < f2 && i !== meio) continue; p.lineTo(u, w); x = u; y = w } } p.closePath();
  } return p;
};
/* De longe, o município inteiro já montado. De perto, só quem está na tela, com o detalhe que ela mostra. */
function vistos(a) {
  if (a.mpp > cena.alvo().mpp * .6) return cena.vias; const x0 = a.x - a.cx * a.mpp - cena.x0, x1 = x0 + W * a.mpp, y1 = a.y + a.cy * a.mpp - cena.y0, y0 = y1 - H * a.mpp, r = { brasa: new Path2D(), sol: new Path2D(), ok: new Path2D() };
  for (const t of cena.itens) { const c = t.cx; if (c && !t.fora && cena.ligados[t.g] && c[0] < x1 && c[2] > x0 && c[1] < y1 && c[3] > y0) viaLeve(r[t.g], t.pols, a.mpp * .5) } return r;
}
/* Os traços já pintados ficam guardados como uma folha só. Enquanto o dedo anda, ela desliza; quando ele para, tudo é refeito no lugar novo.
   Escolher um imóvel também não refaz os outros: a folha volta e só ele ganha o contorno. */
let folhaMun = null, posto = null; const plano = a => t2.setTransform(dpr / a.mpp, 0, 0, -dpr / a.mpp, (a.cx + (cena.x0 - a.x) / a.mpp) * dpr, (a.cy - (cena.y0 - a.y) / a.mpp) * dpr);
const limpa = () => { t2.setTransform(1, 0, 0, 1, 0, 0); t2.clearRect(0, 0, traco.width, traco.height) };
function guarda() { if (posto.folha) return; const f = folhaMun ??= document.createElement("canvas"); f.width = traco.width; f.height = traco.height; f.getContext("2d").drawImage(traco, 0, 0); posto.folha = true }
function escolhido(a) { posto.sel = cena.sel; if (cena.sel == null) return; guarda(); plano(a); const p = via(new Path2D(), cena.itens[cena.sel].pols); t2.lineWidth = 5.5 * a.mpp; t2.strokeStyle = "rgba(5,18,23,.7)"; t2.stroke(p); t2.lineWidth = 2.6 * a.mpp; t2.strokeStyle = "#fff"; t2.stroke(p) }
function desliza(a) {
  guarda(); const b = posto.vista, k = b.mpp / a.mpp; limpa(); t2.setTransform(k, 0, 0, k, (a.cx + (b.x - a.x) / a.mpp - k * b.cx) * dpr, (a.cy - (b.y - a.y) / a.mpp - k * b.cy) * dpr); t2.drawImage(folhaMun, 0, 0); posto.chave = "-"; escolhido(a);
}
/* Derrubada e embargo: só a linha da borda, para a foto continuar à vista por dentro. A mesma linha aparece nas duas fotos, a de antes e a de hoje. */
function marcado(linha, m) { if (!cena.ver?.marcas) return; for (const [tipo, cor] of [["desmate", "rgba(255,200,74,"], ["embargo", "rgba(255,92,56,"]]) { const p = cena.camadas[tipo]; if (!p) continue; linha(4.6); t2.strokeStyle = `rgba(5,18,23,${.5 * m})`; t2.stroke(p); linha(2.4); t2.strokeStyle = `${cor}${m})`; t2.stroke(p) } }
function botaoMarcas() { const b = $("#marcas"), v = cena?.ver?.marcas; b.hidden = !(cena?.camadas?.desmate || cena?.camadas?.embargo); b.setAttribute("aria-pressed", !!v); b.textContent = v ? "Esconder marcas" : "Mostrar marcas" }
$("#marcas").addEventListener("click", () => { if (!cena?.ver) return; cena.ver.marcas = !cena.ver.marcas; botaoMarcas(); sujo = true });
function riscar() {
  const a = visao(), mun = cena?.tipo === "municipio" ? cena : null; traco.style.opacity = mun && tracado < 1 ? suave(0, .5, tracado) : ""; if (mun && mexendo && posto?.cena === mun) return desliza(a);
  /* a foto pode ainda estar clareando por baixo: sem nada novo para riscar, os traços ficam como estão */
  const chave = mun && !anima && !mun.verdes ? [a.x, a.y, a.mpp, a.cx, a.cy, traco.width, traco.height, mun.realce, mun.feita, ...Object.values(mun.ligados)].join() : "";
  if (chave && tracado && posto?.cena === mun && posto.chave === chave) { if (posto.sel !== mun.sel) { if (posto.folha) { limpa(); t2.drawImage(folhaMun, 0, 0) } escolhido(a) } return }
  posto = null; limpa(); if (!cena || anima || !tracado) return;
  const k = dpr / a.mpp, s = mun ? 1 : suave(0, .5, tracado), m = suave(.35, 1, tracado), base = () => plano(a), linha = w => t2.lineWidth = w * a.mpp; t2.lineJoin = "round";
  if (cena.tipo === "municipio") {
    if (cena.verdes) { t2.setTransform(dpr, 0, 0, dpr, 0, 0); const l = livre(); cena.diz?.(...verdes.pintar(t2, a, l[2], largo ? H : l[3])) }
    base(); const vias = vistos(a); for (const g of ["ok", "sol", "brasa"]) { if (!cena.ligados[g]) continue; const p = vias[g], claro = g === "ok" && cena.realce, cor = claro ? COR.claro : COR[g], fraco = g === "ok" && !claro; t2.fillStyle = `rgba(${cor},${cena.verdes ? 0 : (fraco ? .13 : .3) * s})`; if (!cena.verdes) t2.fill(p); linha(fraco ? .7 : 1.1); t2.strokeStyle = `rgba(${cor},${(fraco ? .6 : .95) * s})`; t2.stroke(p) }
    posto = { cena, vista: a, chave, folha: false, sel: null }; return escolhido(a);
  }
  if (cena.passo) return riscarPasso(a, base, linha);
  const xc = corte * livre()[2];
  /* a propriedade fica clara, a volta escurece */
  base(); t2.save(); t2.beginPath(); const F = 9e6; t2.rect(-F, -F, 2 * F, 2 * F); via(t2, cena.contorno); t2.fillStyle = `rgba(5,18,23,${.4 * s})`; t2.fill("evenodd"); t2.restore();
  if (corte > 0) {               // sobre 2018, só o contorno da reserva e da APP: elas não têm data, e a foto antiga continua à vista
    t2.save(); t2.setTransform(dpr, 0, 0, dpr, 0, 0); t2.beginPath(); t2.rect(0, 0, xc, H); t2.clip(); base(); t2.beginPath(); via(t2, cena.contorno); t2.clip("evenodd");
    for (const [tipo, borda] of [["reserva", "rgba(196,255,120,"], ["app", "rgba(140,220,255,"]]) { const p = cena.camadas[tipo]; if (!p || !cena.ver?.[tipo]) continue; linha(1.6); t2.strokeStyle = `${borda}${.9 * m})`; t2.stroke(p) } marcado(linha, m); t2.restore();
  }
  if (corte < 1) {
    t2.save(); t2.setTransform(dpr, 0, 0, dpr, 0, 0); t2.beginPath(); t2.rect(xc, 0, W, H); t2.clip(); base(); t2.beginPath(); via(t2, cena.contorno); t2.clip("evenodd"); const so = !cena.camadas.embargo;
    const f = cena.figura; if (f) { t2.setTransform(dpr, 0, 0, dpr, 0, 0); t2.globalAlpha = .5 * m; for (const g of ["reserva", "app"]) if (cena.ver[g]) t2.drawImage(f.t[g], a.cx + (cena.x0 + f.x - a.x) / a.mpp, a.cy - (cena.y0 + f.y - a.y) / a.mpp, f.l / a.mpp, f.h / a.mpp); t2.globalAlpha = 1; base() }
    const pinta = tipos => { for (const [tipo, cheio, borda] of tipos) {
      const p = cena.camadas[tipo]; if (!p || cena.ver?.[tipo] === false) continue; t2.fillStyle = `${cheio}${(tipo === "app" ? .34 : tipo === "reserva" ? .24 : so ? .26 : .12) * m})`; t2.fill(p, "nonzero"); linha(1.2); t2.strokeStyle = `${borda}${.9 * m})`; t2.stroke(p);
    } }, TINTAS = [["reserva", "rgba(166,240,74,", "rgba(196,255,120,"], ["app", "rgba(56,189,248,", "rgba(140,220,255,"], ["floresta", "rgba(206,32,64,", "rgba(255,132,152,"]];
    pinta(TINTAS); marcado(linha, m);
    if (cena.velho) {            // a terra que ficou de fora: o que havia nela continua à vista
      t2.restore(); t2.save(); t2.setTransform(dpr, 0, 0, dpr, 0, 0); t2.beginPath(); t2.rect(xc, 0, W, H); t2.clip(); base(); t2.beginPath(); via(t2, cena.velho); t2.clip("evenodd"); t2.beginPath(); t2.rect(-F, -F, 2 * F, 2 * F); via(t2, cena.contorno); t2.clip("evenodd"); marcado(linha, m);
    }
    t2.restore();
  }
  if (cena.velho) { base(); const q = via(new Path2D(), cena.velho); linha(4.4); t2.strokeStyle = `rgba(5,18,23,${.5 * m})`; t2.stroke(q); linha(2.2); t2.setLineDash([9 * a.mpp, 7 * a.mpp]); t2.strokeStyle = `rgba(255,214,120,${m})`; t2.stroke(q); t2.setLineDash([]) }
  base(); const p = via(new Path2D(), cena.contorno), c = cena.comprimento; if (tracado < 1) t2.setLineDash([c * freia(tracado), c]); linha(6); t2.strokeStyle = "rgba(5,18,23,.55)"; t2.stroke(p); linha(2.6); t2.strokeStyle = "#fff"; t2.stroke(p); t2.setLineDash([]);
}

/* Uma data da história: o contorno que valia naquele dia, o embargo riscado, a derrubada recente cheia e a terra que saiu em amarelo. */
let risca = null; const risco = () => { if (risca) return risca; const c = document.createElement("canvas"); c.width = c.height = 22; const g = c.getContext("2d"); g.strokeStyle = "rgba(255,92,56,.9)"; g.lineWidth = 2; for (const d of [-22, 0, 22]) { g.beginPath(); g.moveTo(d - 2, 24); g.lineTo(d + 24, -2); g.stroke() } return risca = t2.createPattern(c, "repeat") };
function riscarPasso(a, base, linha) {
  const { formas: f, passo: p } = cena, m = calmo ? 1 : suave(.15, .9, virada), F = 9e6, tela = () => t2.setTransform(dpr, 0, 0, dpr, 0, 0), cheio = (alvo, tinta) => { t2.save(); t2.clip(alvo, "nonzero"); tela(); t2.fillStyle = tinta; t2.fillRect(0, 0, W, H); t2.restore(); base() }, traca = (alvo, cor, l) => { linha(l + 2.8); t2.strokeStyle = `rgba(5,18,23,${.5 * m})`; t2.stroke(alvo); linha(l); t2.strokeStyle = cor; t2.stroke(alvo) };
  base(); if (f.dentro) { t2.save(); t2.beginPath(); t2.rect(-F, -F, 2 * F, 2 * F); for (const x of [f.contorno, f.velho]) if (x) { const q = new Path2D(); q.rect(-F, -F, 2 * F, 2 * F); q.addPath(x); t2.clip(q, "evenodd") } t2.fillStyle = "rgba(5,18,23,.42)"; t2.fillRect(-F, -F, 2 * F, 2 * F); t2.restore() }
  if (f.velho) { t2.save(); const q = new Path2D(); q.rect(-F, -F, 2 * F, 2 * F); q.addPath(f.contorno); t2.clip(q, "evenodd"); t2.fillStyle = `rgba(255,207,92,${.2 * m})`; t2.fill(f.velho, "evenodd"); t2.restore() }
  t2.globalAlpha = m; for (const alvo of f.dentro || [null]) { t2.save(); if (alvo) t2.clip(alvo, "evenodd"); if (f.embargo) { cheio(f.embargo, risco()); linha(1.6); t2.strokeStyle = "rgba(255,92,56,.95)"; t2.stroke(f.embargo) } if (f.desmate) { t2.fillStyle = "rgba(255,174,26,.82)"; t2.fill(f.desmate, "nonzero"); linha(1.8); t2.strokeStyle = "rgb(255,190,70)"; t2.stroke(f.desmate) } t2.restore(); base() } t2.globalAlpha = 1;
  if (f.velho) { t2.setLineDash([9 * a.mpp, 7 * a.mpp]); traca(f.velho, `rgba(255,214,120,${m})`, 2.2); t2.setLineDash([]) } if (f.contorno) traca(f.contorno, "#fff", 2.8);
  tela(); t2.font = `600 ${largo ? 18 : 15}px "Texto",sans-serif`; t2.textAlign = "center"; t2.textBaseline = "middle"; t2.lineWidth = 4.5; t2.strokeStyle = `rgba(5,18,23,${.85 * m})`;
  for (const [t, x, y, c] of p.nomes) { const l = t2.measureText(t).width / 2 + 10, X = lim(a.cx + (Chao.X(x) - a.x) / a.mpp, l, livre()[2] - l), Y = a.cy - (Chao.Y(y) - a.y) / a.mpp; t2.strokeText(t, X, Y); t2.fillStyle = { embargo: `rgba(255,190,176,${m})`, saiu: `rgba(255,224,154,${m})`, derrubada: `rgba(255,214,120,${m})` }[c] || `rgba(255,255,255,${m})`; t2.fillText(t, X, Y) }
}

/* ---------- antes e depois ---------- */
const barra = $("#barra"), ano1 = $("#ano1"), ano2 = $("#ano2");
function guia() {
  const [, , l, h] = livre(), x = corte * l; barra.style.transform = `translateX(${x}px)`; barra.style.height = h + "px"; barra.setAttribute("aria-valuenow", Math.round(corte * 100)); corpo.classList.toggle("comparando", corte > .02 && corte < .98); $("#antes").style.clipPath = `inset(0 ${Math.max(0, W - x)}px 0 0)`;
  ano1.style.opacity = suave(70, 130, x); ano2.style.opacity = suave(70, 130, l - x); ano2.style.left = l + "px"; ano1.style.top = ano2.style.top = (largo ? 28 : 18) + "px"; sujo = true;
}
let segura = false; const corta = e => { varre = null; corte = lim(e.clientX / livre()[2]); guia() }, naFoto = e => e.clientX < livre()[2] && e.clientY < livre()[3];
barra.addEventListener("pointerdown", e => { segura = true; varre = null; barra.setPointerCapture(e.pointerId) }); barra.addEventListener("pointermove", e => segura && corta(e)); for (const n of ["pointerup", "pointercancel"]) barra.addEventListener(n, () => segura = false);
barra.addEventListener("keydown", e => { const d = { ArrowLeft: -.05, ArrowRight: .05 }[e.key]; if (d) { e.preventDefault(); varre = null; corte = lim(corte + d); guia() } });
$("#comparar").addEventListener("click", () => varre = { t: 0, ms: calmo ? 1 : 1100, de: corte, ate: corte > .02 && corte < .98 ? 0 : .5 });

/* ---------- mexer no chão: comparar no imóvel; andar, aproximar e tocar no município ---------- */
const dedos = new Map(); let vao = 0, andou = 0;
const aproxima = (f, x, y) => { const a = visao(), m = lim(v.mpp * f, 1.2, cena.alvo().mpp * 1.6), gx = a.x + (x - a.cx) * v.mpp, gy = a.y - (y - a.cy) * v.mpp; v.mpp = m; v.lo = Chao.LON(gx - (x - a.cx) * m); v.la = Chao.LAT(gy + (y - a.cy) * m); mexe() };
const mexe = () => { sujo = true; clearTimeout(mexendo); mexendo = setTimeout(() => { mexendo = 0; sujo = true }, 160) };
traco.addEventListener("pointerdown", e => { if (!cena || anima || !naFoto(e)) return; traco.setPointerCapture(e.pointerId); if (cena.tipo === "imovel") { segura = true; corta(e); return } dedos.set(e.pointerId, [e.clientX, e.clientY]); andou = dedos.size > 1 ? 99 : 0; vao = 0 });
traco.addEventListener("pointermove", e => {
  if (!cena || anima) return; if (cena.tipo === "imovel") { if (segura) corta(e); return }
  const d = dedos.get(e.pointerId); if (!d) { if (e.pointerType === "mouse") marca(naFoto(e) ? alvoEm(e.clientX, e.clientY) : null); return }
  const n = dedos.size, dx = (e.clientX - d[0]) / n, dy = (e.clientY - d[1]) / n; andou += Math.hypot(dx, dy); if (andou > 5) { v.lo = Chao.LON(Chao.X(v.lo) - dx * v.mpp); v.la = Chao.LAT(Chao.Y(v.la) + dy * v.mpp); mexe() } dedos.set(e.pointerId, [e.clientX, e.clientY]);
  if (n === 2) { const [p, q] = [...dedos.values()], t = Math.hypot(p[0] - q[0], p[1] - q[1]); if (vao) aproxima(vao / t, (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); vao = t }
});
const solta = e => { segura = false; if (!dedos.delete(e.pointerId)) return; vao = 0; if (e.type === "pointerup" && andou < 6 && cena?.tipo === "municipio") { const i = alvoEm(e.clientX, e.clientY); if (i != null) { if (e.pointerType === "mouse" || cena.sel === i) ir({ tipo: "imovel", cod: cena.itens[i].cod }); else marca(i, true) } else marca(null) } }; traco.addEventListener("pointerup", solta); traco.addEventListener("pointercancel", solta);
traco.addEventListener("wheel", e => { if (cena?.tipo !== "municipio" || anima) return; e.preventDefault(); aproxima(Math.exp(lim(e.deltaY, -240, 240) / 420), e.clientX, e.clientY) }, { passive: false });
for (const b of document.querySelectorAll("#zoom button")) b.addEventListener("click", () => { if (cena?.tipo !== "municipio" || anima) return; const a = visao(), de = v.mpp, ate = lim(de * +b.dataset.z, 1.2, cena.alvo().mpp * 1.6); animar(260, t => { v.mpp = de * (ate / de) ** freia(t); mexe() }) });
/* o menor imóvel sob o dedo */
function alvoEm(x, y) {
  const a = visao(), gx = a.x + (x - a.cx) * a.mpp - cena.x0, gy = a.y - (y - a.cy) * a.mpp - cena.y0, folga = largo ? 0 : 6 * a.mpp; let m = null, menor = Infinity;
  cena.itens.forEach((t, i) => { const c = t.cx; if (!c || t.fora || !cena.ligados[t.g] || gx < c[0] - folga || gx > c[2] + folga || gy < c[1] - folga || gy > c[3] + folga) return; const area = (c[2] - c[0]) * (c[3] - c[1]); if (area >= menor) return; let dentro = false; for (const p of t.pols) for (const n of p) for (let j = 0, q = n.length - 1; j < n.length; q = j++) if (n[j][1] > gy !== n[q][1] > gy && gx < (n[q][0] - n[j][0]) * (gy - n[j][1]) / (n[q][1] - n[j][1]) + n[j][0]) dentro = !dentro; if (dentro || folga && area < (4 * folga) ** 2) { menor = area; m = i } }); return m;
}
function marca(i, toque) {
  if (cena?.sel === i && !toque) return; if (cena) cena.sel = i; sujo = true; traco.classList.toggle("toca", i != null); if (i == null) { dica.hidden = true; return }
  const t = cena.itens[i], [, texto] = R.curta(t.r, true), a = visao(), c = t.cx; mostrarDica(`<b>${R.hec(t.m2)}</b>, final ${t.cod.slice(-6)}<br>${esc(texto)} <u>Abrir</u>`, a.cx + (cena.x0 + (c[0] + c[2]) / 2 - a.x) / a.mpp, a.cy - (cena.y0 + c[3] - a.y) / a.mpp, () => ir({ tipo: "imovel", cod: t.cod }));
}

/* ---------- tocar nas luzes ---------- */
let puxa = null, aoTocarDica = null; const dica = $("#dica");
function mostrarDica(html, x, y, f) { dica.innerHTML = html; dica.hidden = false; aoTocarDica = f; const w = dica.offsetWidth, h = dica.offsetHeight, [, , lx, ly] = modo === "casa" ? [0, 0, W, H] : livre(); dica.style.transform = `translate(${Math.round(lim(x - w / 2, 12, Math.max(12, lx - w - 12)))}px,${Math.round(lim(y - h - 14, 12, ly - h - 12))}px)` }
dica.addEventListener("click", () => { const f = aoTocarDica; dica.hidden = true; f?.() });
function luzEm(x, y) {
  const p = globo?.embaixo({ ...v, lo: v.lo + arr.lo, la: v.la + arr.la }, x, y); if (!p) return -1; const a = Math.floor(p[0] / LUZ.passo), b = Math.floor(p[1] / LUZ.passo), raio = largo ? 2 : 4; let m = -1, nota = 0;
  for (let i = -raio; i <= raio; i++) for (let j = -raio; j <= raio; j++) { const k = celula.get(`${a + i},${b + j}`); if (k == null) continue; const s = luzes[k].n / (1 + (i * i + j * j) * 3); if (s > nota) { nota = s; m = k } } return m;
}
function apontar(x, y) {
  if (!globo || !["casa", "estado", "lista"].includes(modo)) return; const w = { ...v, lo: v.lo + arr.lo, la: v.la + arr.la };
  if (modo === "lista") { const i = globo.marcaEm(w, x, y); if (i < 0) { dica.hidden = true; return } const g = pontosLista[i], [a, b] = globo.naTela(w, g.lo, g.la); mostrarDica(`<b>${esc(g.nome)} (${g.uf.toUpperCase()})</b><br>${g.itens.length === 1 ? esc(R.curta(g.itens[0].r)[1]) : plural(g.itens.length, "imóvel da lista", "imóveis da lista")} <u>Abrir</u>`, a, b, () => g.itens.length === 1 ? ir({ tipo: "imovel", cod: g.itens[0].codigo }) : ir({ tipo: "municipio", uf: g.uf, ibge: g.ibge })); return }
  const k = luzEm(x, y); globo.u.sel.value = k; sujo = true; if (k < 0) { dica.hidden = true; return }
  const l = luzes[k], [, nome, uf] = /^(.*) (..)$/.exec(LUZ.nomes[l.m]), [a, b] = globo.naTela(w, l.lo, l.la, 1 + l.h * globo.u.esc.value); mostrarDica(`<b>${plural(l.n, "imóvel", "imóveis")}</b> perto de ${esc(nome)}, ${uf} <u>Ver todos</u>`, a, b, () => irLuz(k));
}
const irLuz = async k => { const [, nome, uf] = /^(.*) (..)$/.exec(LUZ.nomes[luzes[k].m]), e = (await indices()).find(x => x.uf === uf.toLowerCase()), i = e?.nomes.indexOf(nome) ?? -1; if (i >= 0) ir({ tipo: "municipio", uf: e.uf, ibge: String(e.ibges[i]) }) };
const gira = () => modo === "casa" || modo === "estado" || modo === "lista";
mundo.addEventListener("pointerdown", e => { if (!gira() || anima) return; puxa = { x: e.clientX, y: e.clientY, lo: arr.lo, la: arr.la, andou: 0 }; mundo.setPointerCapture(e.pointerId) });
mundo.addEventListener("pointermove", e => {
  if (!puxa) { if (e.pointerType === "mouse" && gira() && !anima) apontar(e.clientX, e.clientY); return }
  const dx = e.clientX - puxa.x, dy = e.clientY - puxa.y, k = v.mpp * 360 / Chao.MUNDO, raio = modo === "casa" ? 26 : 9; puxa.andou = Math.max(puxa.andou, Math.hypot(dx, dy)); if (puxa.andou > 6) dica.hidden = true; arr.lo = lim(puxa.lo - dx * k, -raio, raio); arr.la = lim(puxa.la + dy * k, -raio * .6, raio * .6); sujo = true;
});
const larga = e => { if (puxa && puxa.andou < 6 && e.type === "pointerup") { apontar(e.clientX, e.clientY); if (e.pointerType === "mouse" && !dica.hidden) { dica.hidden = true; aoTocarDica?.() } } puxa = null }; mundo.addEventListener("pointerup", larga); mundo.addEventListener("pointercancel", larga);
mundo.addEventListener("pointerleave", e => { if (!puxa && e.pointerType === "mouse") { dica.hidden = true; if (globo) globo.u.sel.value = -1; sujo = true } });
addEventListener("pointermove", e => corpo.classList.toggle("cursor-fino", e.pointerType === "mouse"), { passive: true });

/* ---------- para onde ir ---------- */
let pilha = [], vez = 0, listaAtual = null, listaNoPonto = false, pontosLista = [];
const endereco = d => !d || d.tipo === "casa" ? "" : d.tipo === "imovel" ? d.cod : d.tipo === "municipio" ? `${d.uf}-${d.ibge}` : d.tipo === "estado" ? d.uf : "lista";
const ler = () => { let h = ""; try { h = decodeURIComponent(location.hash.slice(1)) } catch { /* endereço cortado no meio: abre a entrada */ } const c = N.lerLista(h)[0], m = /^([a-z]{2})(?:-(\d{7}))?$/i.exec(h), uf = m?.[1].toLowerCase(); return c ? { tipo: "imovel", cod: c } : m && NOME_UF[uf] ? m[2] ? { tipo: "municipio", uf, ibge: m[2] } : { tipo: "estado", uf } : h === "lista" && listaAtual ? { tipo: "lista", cods: listaAtual } : { tipo: "casa" } };
/* O nome da aba do navegador: quem abre vários imóveis sabe qual é qual. */
const chamar = t => document.title = t ? `${t} | NossoCAR` : "NossoCAR";
/* O endereço muda junto: dá para voltar com o botão do navegador e mandar o link. Uma lista nunca vai para o endereço. */
function ir(d, anda = true) {
  fechaConto(); pula(); const eu = ++vez, de = pilha.at(-1); if (anda) { if (endereco(de) !== endereco(d) || d.tipo === "lista") { pilha.push(d); history.pushState({ n: pilha.length }, "", location.pathname + location.search + (endereco(d) ? "#" + endereco(d) : "")) } } else { const i = pilha.findLastIndex(x => endereco(x) === endereco(d)); pilha = i >= 0 ? pilha.slice(0, i + 1) : [d] }
  chamar(d.tipo === "estado" ? NOME_UF[d.uf] : d.tipo === "lista" ? "Sua lista" : d.tipo === "comprovante" ? "Comprovante" : ""); dica.hidden = true; varre = null; $("#recado").textContent = ""; fecharOpcoes(); document.activeElement?.blur?.(); if (globo) { globo.u.sel.value = -1; globo.u.uf.value = d.tipo === "estado" ? Object.keys(NOME_UF).indexOf(d.uf) : -1 } if (d.tipo !== "lista" && d.tipo !== "casa") globo?.marcar(null);
  corpo.classList.remove("folha-aberta"); return ({ casa: irCasa, imovel: irImovel, municipio: irMunicipio, estado: irEstado, lista: irLista, comprovante: irComprovante })[d.tipo](d, () => eu !== vez).catch(e => { if (eu !== vez) return; console.error(e); falhar(navigator.onLine === false ? "Você está sem internet, e este lugar ainda não foi visto neste aparelho." : "Não deu para abrir agora. Confira a internet e tente de novo.") });
}
addEventListener("popstate", () => { if (conto) { fechaConto(true); return } if (/^#(c=|(mapa|credito|carteira|amostra|mudancas|auditoria|guia)$)/.test(location.hash)) location.replace("painel.html" + location.hash); else ir(ler(), false) });
const poeModo = (n, extra = "") => { modo = n; corpo.className = [corpo.classList.contains("cursor-fino") && "cursor-fino", corpo.classList.contains("sem3d") && "sem3d", LUZ && "contando", n, extra].filter(Boolean).join(" ") };
function falhar(t) { falar(""); ir({ tipo: "casa" }).then(() => $("#recado").textContent = t) }
function nomeVoltar() { const a = pilha.at(-2), n = !a || a.tipo === "casa" ? "Voltar ao mapa" : a.tipo === "lista" ? "Voltar à lista" : a.tipo === "estado" ? `Voltar: ${NOME_UF[a.uf]}` : a.tipo === "municipio" ? "Voltar ao município" : "Voltar"; $("#voltar span").textContent = n }
$("#voltar").addEventListener("click", () => conto ? history.back() : pilha.length > 1 ? history.back() : ir({ tipo: "casa" }));
addEventListener("keydown", e => { if (e.key === "Escape" && modo !== "casa" && modo !== "abrindo" && !$("#menu").open) $("#voltar").click() });
function abrirFolha(tom, html) { const f = $("#folha"); f.dataset.tom = tom; $("#corpo").innerHTML = html; const h = $("#veredito"); h?.setAttribute("role", "heading"); h?.setAttribute("aria-level", "1"); f.scrollTop = 0; nomeVoltar(); falar(""); corpo.classList.add("folha-aberta"); focaResposta(h) }
/* Quem usa teclado ou leitor de tela vai direto para a resposta. A folha só aceita o foco depois de aparecer: num aparelho lento isso demora, então insiste por 3 segundos. */
const focaResposta = (h, n = 0) => h && setTimeout(() => { if (!h.isConnected || $("#folha").contains(document.activeElement)) return; h.focus({ preventScroll: true }); if (document.activeElement !== h && n < 30) focaResposta(h, n + 1) }, 80 + (n && 20));
/* Enquanto os dados não chegam, o mapa já vai na direção certa. */
async function buscando(p, uf, eu, texto) { let veio = false; p.then(() => veio = true, () => veio = true); await espera(calmo ? 0 : 220); if (eu() || veio) return p; cena = null; poeModo("viajando"); falar(texto, true); const e = await Promise.race([indices().then(l => l.find(x => x.uf === uf)), espera(500)]).catch(() => null); if (!veio && !eu() && e && op < 1) voar({ lo: e.x, la: e.y, mpp: Math.max(2600, casa().mpp * .55), inc: 28, ox: v.ox * .5, oy: v.oy * .5, torre: .8 }, { ms: 1500 }); return p }

async function irCasa() {
  const foi = modo; trazGlobo(); cena = null; corte = 0; guia(); globo?.marcar(null); falar(""); poeModo("casa"); if (foi === "casa") return;
  if (!globo) { op = 0; sujo = true } else voar(casa(), { ms: op > 0 ? 2300 : 1500, fim: () => { inicio = performance.now(); op = 0 } }); $("#cod").value = ""; if (largo) setTimeout(() => modo === "casa" && $("#cod").focus({ preventScroll: true }), 600);
}

/* ---------- um imóvel ---------- */
/* As regras de qualidade que o cadastro não passou. Assentamento com módulos pela média das famílias não é erro de módulos. */
const alertasDe = (M, reg) => (reg[10] || "").split(" ").filter(a => a && !(a === "R6" && N.porFamilia(reg[2], reg[6], reg[7], M.m.mf_ha))), REGRAS = ["R1", "R2", "R3", "R4", "R5", "R6", "R7"];
const doMapa = (r, i, mf) => REGRAS.filter((a, b) => r.alertas[i] >> b & 1 && !(a === "R6" && N.porFamilia(r.tipos[r.tipo[i]], r.area_m2[i], r.mod_e4[i], mf)));
async function irImovel({ cod }, eu) {
  const D = await buscando(imovel(cod), cod.slice(0, 2).toLowerCase(), eu, "Procurando…"); if (eu()) return;
  if (!D) { falhar("Este código não está na base publicada. Confira se ele está completo."); return } const { M, reg, x, pols, uf } = D, s = R.montar(reg, x, alertasDe(M, reg)); chamar(`${M.m.nome}, final ${cod.slice(-6)}`); if (!pols) { cena = null; respondeImovel(D, s, eu); poeModo("estado", "folha-aberta"); sujo = true; return }
  /* Se o contorno já mudou, o de antes entra tracejado e a vista abre para caber os dois. */
  const antes = M.d[`contornos/${M.m.ibge}.json`]?.[cod]?.at(-1), velho = antes && N.decodificar(antes[1]), todos = velho ? [...pols, ...velho] : pols;
  const cx = Satelite.limites(todos), X0 = Chao.X((cx[0] + cx[2]) / 2), Y0 = (Chao.Y(cx[1]) + Chao.Y(cx[3])) / 2, contorno = relativo(pols, X0, Y0), perto = () => enquadra(cx, .66, 1.1);
  const c = { tipo: "imovel", x0: X0, y0: Y0, contorno, velho: velho && relativo(velho, X0, Y0), camadas: {}, formas: {}, pols, comprimento: contorno.flat().reduce((t, a) => t + a.reduce((q, p, i) => q + (i ? Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) : 0), 0), 0), alvo: perto };
  if (x) for (const [tem, tipo, base] of [[x.prodes.length || velho, "desmate", "desmate/"], [x.embargo || x.beira[0] || velho, "embargo", "embargos/"], [x.floresta || x.beira[1], "floresta", "florestas/"]]) if (tem) Satelite.manchas(todos, N.decodificar, base).then(l => { if (l.length) { c.camadas[tipo] = via(new Path2D(), relativo(l.flatMap(q => q[1]), X0, Y0)); c.formas[tipo] = l; botaoMarcas(); sujo = true } }).catch(() => {});
  c.ver = { reserva: true, app: true, marcas: true }; c.verde = pilha.at(-2)?.tipo === "lista" && !listaNoPonto ? null : trazVerde(c, D); c.verde?.catch(() => {});       // de uma lista, o código só sai do aparelho se a pessoa pedir
  tirarVeu(c, perto()); cena = c; botaoMarcas(); corte = 0; guia(); tracado = 0; poeModo("viajando"); respondeImovel(D, s, eu); chao.preparar(2018, { x: X0, y: Y0, mpp: perto().mpp, cx: W / 2 + perto().ox, cy: H / 2 + perto().oy }, aVista(), largo || s.tom === "atencao" ? [2, 0] : [2]);
  /* A resposta não espera o mapa: já está na tela, e a viagem termina atrás dela. */
  voar(perto(), { noChao: true, fim: () => {
    if (eu()) return; poeModo("imovel", "folha-aberta"); op = 1; sujo = true; const f = $("#sem-foto"); if (f) f.hidden = !chao.semFoto;
    if (calmo) tracado = 1; else if (s.tom === "atencao" && !chao.semFoto) setTimeout(() => { if (!eu() && cena === c && !segura && corte === 0) varre = { t: 0, ms: 1500, de: 0, ate: .5 } }, 1500);
  } });
}
/* Desconta o véu azulado da foto de 2018, quando há, e diz que fez isso. */
function tirarVeu(c, p) {
  const f = $("#antes"), poe = r => { f.style.filter = r ? "url(#veu) brightness(1.18) contrast(1.04) saturate(.86)" : ""; $("#ajuste").hidden = !r; if (r) "RGB".split("").forEach((q, i) => { $("#veu" + q).setAttribute("slope", r[i][0].toFixed(3)); $("#veu" + q).setAttribute("intercept", (r[i][1] / 255).toFixed(4)) }) };
  poe(null); Chao.medirVeu({ x: c.x0, y: c.y0, mpp: p.mpp, cx: W / 2 + p.ox, cy: H / 2 + p.oy }, livre()[2], livre()[3]).then(r => { if (cena === c) poe(r) }).catch(() => {});
}
/* Reserva legal e APP: primeiro o desenho completo; se ele não vier, a imagem do Sicar. Ver verde.js. */
async function trazVerde(c, { cod, pols }) {
  const poe = (k, l) => { if (l) { c.camadas[k] = via(new Path2D(), relativo(l.pols, c.x0, c.y0)); sujo = true } };
  try { const v = await Verde.buscar(cod), g = Verde.grupos(v, N.decodificar, p => Verde.uniao(p, Chao.X, Chao.Y, Chao.LAT(c.y0))); poe("reserva", g.reserva); poe("app", g.app); return { ...g, carga: v.carga, cru: v } }
  catch (e) {
    if (e.fora) throw e; const [a, b, d, f] = Satelite.limites(pols), x = Chao.X(a), y = Chao.Y(b), l = Chao.X(d) - x, h = Chao.Y(f) - y, k = 1024 / Math.max(l, h); c.figura = { t: await Verde.pintadas([x, y, x + l, y + h], Math.max(1, Math.round(l * k)), Math.max(1, Math.round(h * k)), cod), x: x - c.x0, y: y + h - c.y0, l, h }; sujo = true; return { figura: true };
  }
}
function mostraVerde(D, c, eu) {
  const el = $("#verde"), { cod, reg } = D; if (!el || !c?.ver) return; const pede = t => { el.innerHTML = `<h3>Reserva legal e APP</h3>${t}`; el.querySelector("button").onclick = () => { c.verde = trazVerde(c, D); mostraVerde(D, c, eu) } };
  if (!c.verde) { pede(`<p>Você abriu este imóvel de uma lista. Para mostrar a mata declarada, o código dele vai para o nosso servidor, que pergunta ao Sicar.</p><div class="acoes"><button type="button">Mostrar</button></div>`); return }
  el.innerHTML = `<h3>Reserva legal e APP</h3><p class="nota" role="status">Buscando no Sicar…</p>`;
  c.verde.then(v => {
    if (eu()) return; const linha = (k, nome, g, extra) => g || v.figura ? `<li><button type="button" data-v="${k}" aria-pressed="true"><i class="${k}" aria-hidden="true"></i><div><b>${nome}${g ? `: ${g.cerca ? "cerca de " : ""}${C.ha(g.m2)}` : ""}</b><span>${extra}</span></div></button></li>` : "", maiuscula = t => t[0].toUpperCase() + t.slice(1), r = v.reserva, novo = v.carga && reg[4] && reg[4] >= v.carga, velho = Verde.doAnterior(historiaDe(D), v.carga);
    if (!v.figura && !r && !v.app) { el.innerHTML = `<h3>Reserva legal e APP</h3><p>${novo ? "Este cadastro é novo, e a consulta pública do Sicar ainda não mostra os desenhos dele." : "A consulta pública do Sicar não mostra reserva legal nem APP desenhada neste cadastro."}</p>`; return }
    el.innerHTML = `<h3>Reserva legal e APP</h3><ul class="verdes">${linha("reserva", "Reserva legal", r, r ? `${velho ? "medida no contorno anterior, " : reg[6] ? `${(r.m2 / reg[6] * 100).toLocaleString("pt-BR", { maximumFractionDigits: r.m2 / reg[6] < .1 ? 1 : 0 })}% do imóvel, ` : ""}${Verde.lista(r.tipos)}` : "A mata que a lei manda manter")}${linha("app", "APP", v.app, v.app ? maiuscula(Verde.lista(v.app.tipos)) : "Beira de rio, nascente, encosta e topo de morro")}</ul>
    <p class="nota">Toque para mostrar ou esconder no mapa. É o que o dono declarou e o Sicar calculou, não uma prova de que a mata está lá. ${r ? "A lei pede de 20% a 80% de reserva, conforme a região e o bioma." : v.figura ? "" : "Não há reserva legal desenhada neste cadastro."}${v.app || v.figura ? "" : " Não há APP desenhada neste cadastro. Isso não quer dizer que não há rio nem nascente: se houver, vale conferir."}${v.figura ? " As medidas não vieram agora, só a imagem do Sicar." : v.carga ? ` Versão do Sicar de ${dia(v.carga)}.` : ""}${velho ? " O contorno mudou depois dela: estes desenhos ainda são do contorno anterior." : ""}</p>${v.cru ? `<details class="verde-baixar"><summary>Baixar estes desenhos</summary><div class="acoes">${Object.entries(Formatos.TIPOS).map(([k, [n]]) => `<button type="button" data-b="${k}">${n}</button>`).join("")}</div></details>` : ""}`;
    for (const b of el.querySelectorAll("[data-b]")) b.onclick = async () => { b.disabled = true; try { salvar(await Formatos.montar(b.dataset.b, Verde.itens(cod, v.cru, N.decodificar), Verde.CAMPOS, `nossocar-reserva-e-app-${cod.toLowerCase()}`, "Reserva legal e APP declaradas no CAR. Consulta Pública do Sicar, lida pelo NossoCAR.")) } catch (e) { console.error(e); b.textContent = "Não deu agora" } finally { b.disabled = false } };
    for (const b of el.querySelectorAll("[data-v]")) b.onclick = () => { const k = b.dataset.v; c.ver[k] = !c.ver[k]; b.setAttribute("aria-pressed", c.ver[k]); if (c.ver[k] && corte > .05) varre = { t: 0, ms: calmo ? 1 : 900, de: corte, ate: 0 }; sujo = true };
  }).catch(e => { if (!eu()) pede(`<p>${e.fora ? `${Verde.aviso(e.fora)} A reserva legal, os rios e as nascentes deste imóvel vêm de lá na hora, por isso ainda não aparecem.` : "Os desenhos não chegaram agora."} O resto da resposta continua valendo.</p><div class="acoes"><button type="button">Tentar de novo</button></div>`) });
}
/* ---------- a história de um imóvel ---------- */
/* Pede ao Sicar os envios anteriores deste cadastro, só quando a pessoa toca no botão ou pede o relatório. As contas são feitas neste aparelho (historia.js). */
let conto = null;            // { cena, passos, i, vez }
async function pegaHistoria({ cod, reg, pols }) {
  const j = await Verde.historia(cod, [reg[4], reg[5]].filter(Boolean).sort().at(-1)), versoes = j.v.map(([d, m2, t]) => [d, m2, t ? N.decodificar(t, 5) : []]), todos = [...pols, ...versoes.flatMap(v => v[2])], cx = Satelite.limites(todos);
  /* se a lista não vier inteira, ela fica de fora da conta, e nada se diz sobre ela */
  const perto = async base => Satelite.quadros(cx).length > 60 ? null : Satelite.manchas(todos, N.decodificar, base).catch(() => null), [embargos, desmate] = await Promise.all([perto("embargos/"), perto("desmate/")]);
  return { ...Historia.montar({ versoes, atual: { criado: reg[4], atualizado: reg[5], m2: reg[6], pols }, embargos, desmate, hoje: new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }) }, R.hec), antigo: j.antigo, listas: !!embargos && !!desmate, cx };
}
async function abreConto(D, c, eu, botao) {
  const nota = $("#n-historia"), diz = t => { if (nota?.isConnected) nota.textContent = t }; $("#ver-historia").disabled = botao.disabled = true; diz("Buscando no Sicar os envios anteriores deste cadastro…");
  try {
    const h = await pegaHistoria(D); if (eu() || cena !== c) return; const p = h.passos;
    if (p.length < 2) { diz(`O Sicar não guarda nenhum envio anterior deste cadastro. ${p[0].dia ? `Ele foi enviado em ${dia(p[0].dia)} e continua igual.` : ""}`); $("#ver-historia").hidden = true; return } diz("");
    const [x0, y0] = [c.x0, c.y0], faz = q => q?.length ? via(new Path2D(), relativo(q, x0, y0)) : null, cenas = p.map(q => { const contorno = faz(q.contorno), velho = faz(q.velho); return { tipo: "imovel", x0, y0, passo: q, alvo: () => enquadra(h.cx, .86, 1.1), formas: { contorno, velho, embargo: faz(q.embargos), desmate: faz(q.desmate), dentro: contorno && [contorno, velho].filter(Boolean) } } });
    varre = null; corte = 0; guia(); conto = { cena: c, cenas, passos: p, h, i: -1, vez: 0 }; corpo.classList.add("na-historia"); history.pushState({ conto: true }, "", location.href); $("#voltar span").textContent = "Voltar à resposta"; $("#folha").scrollTop = 0;
    $("#datas").innerHTML = p.map((q, i) => `<button type="button" data-i="${i}" class="${q.alerta ? "alerta" : ""}" aria-label="${esc(q.rotulo)}: ${esc(q.titulo)}">${q.curto}</button>`).join("");
    $("#conto-l").innerHTML = `<h3>Todas as datas</h3><ul class="linhas sem-cor">${p.map((q, i) => `<li><button type="button" data-i="${i}"><span><b>${esc(q.rotulo)}</b><span>${esc(q.titulo)}</span></span></button></li>`).join("")}</ul>
    <p class="nota">O contorno pode mudar por venda, divisão ou correção de erro. O NossoCAR mostra o que mudou, não o motivo.</p><p class="nota">Envios: versões que o Sicar publica, ${plural(h.envios, "ao todo", "ao todo")}. Elas não dizem quando um cadastro foi suspenso ou cancelado. Embargos: os que estão hoje na lista do Ibama, na data de cada termo. Derrubada: Prodes, do Inpe, que diz o ano do levantamento, e não o dia. A foto é a do ano, ou a mais próxima que existe.${h.listas ? "" : " As listas de embargo e de derrubada não chegaram agora, então não entraram na conta."}${h.antigo ? " O Sicar não respondeu agora: esta é a nossa última cópia." : ""}</p>`;
    voar(cenas[0].alvo(), { ms: 700, noChao: true }); passa(0); filme();
  } catch (e) { console.error(e); if (!eu()) diz(e.fora ? `${Verde.aviso(e.fora)} Os envios anteriores vêm de lá na hora.` : "Os envios anteriores não chegaram agora. Tente de novo em um minuto.") } finally { $("#ver-historia").disabled = botao.disabled = false }
}
function passa(i) {
  const k = conto; if (!k || i === k.i) return; const de = k.cenas[k.i]?.passo.foto ?? 2025, q = k.passos[i]; k.i = i; cena = k.cenas[i]; cena.fotoAntes = de; virada = calmo ? 1 : 0; tracado = 1; sujo = true; acorda(); for (const n of [k.passos[i + 1]?.foto]) if (n) chao.preparar(n, visao(), aVista(), [0]);
  $("#hoje").style.filter = q.foto === 2018 ? $("#antes").style.filter : ""; $("#ajuste").hidden = !$("#hoje").style.filter;      // a foto de 2018 sem a neblina, como na comparação
  const [b, s] = $("#quando").children; b.textContent = q.rotulo; s.textContent = `Foto de satélite de ${q.foto}`; const t = $("#conto-t"); t.textContent = q.titulo; t.classList.toggle("alerta", q.alerta); $("#conto-x").textContent = q.texto;
  $("#conto-n").innerHTML = [[q.numeros[0] == null ? "Nenhum" : R.hec(q.numeros[0]), q.numeros[0] == null ? "cadastro ainda" : "no cadastro"], [q.numeros[1] < 1000 ? "Nada" : R.hec(q.numeros[1]), "com embargo"], [q.numeros[2] < 1000 ? "Nada" : R.hec(q.numeros[2]), "de derrubada recente"]].map(([a, c]) => `<div><b>${a.replace(/ hectares?$/, " ha")}</b><span>${c}</span></div>`).join("");
  for (const x of $("#datas").children) { const e = +x.dataset.i === i; x.setAttribute("aria-pressed", e); if (e) $("#datas").scrollTo({ left: x.offsetLeft - $("#datas").clientWidth / 2 + x.offsetWidth / 2, behavior: calmo ? "auto" : "smooth" }) }
}
async function filme() { const k = conto, eu = ++k.vez; corpo.classList.add("tocando"); $("#toca").setAttribute("aria-label", "Parar"); if (k.i === k.passos.length - 1) passa(0); await espera(calmo ? 0 : 3600); while (conto === k && k.vez === eu && k.i < k.passos.length - 1) { passa(k.i + 1); if (k.i < k.passos.length - 1) await espera(Math.max(3200, k.passos[k.i].texto.length * 42)) } if (conto === k && k.vez === eu) paraFilme() }
function paraFilme() { if (conto) conto.vez++; corpo.classList.remove("tocando"); $("#toca").setAttribute("aria-label", "Ver o filme") }
function fechaConto(volta) { if (!conto) return; paraFilme(); const c = conto.cena; conto = null; corpo.classList.remove("na-historia"); $("#hoje").style.filter = ""; if (!volta) return; $("#ajuste").hidden = !$("#antes").style.filter; cena = c; tracado = 1; nomeVoltar(); $("#folha").scrollTop = 0; voar(c.alvo(), { ms: 700, noChao: true }); sujo = true; $("#abre-historia")?.focus({ preventScroll: true }) }
$("#toca").addEventListener("click", () => corpo.classList.contains("tocando") ? paraFilme() : filme());
for (const n of ["#datas", "#conto-l"]) $(n).addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (!b || !conto) return; paraFilme(); passa(+b.dataset.i); if (n === "#conto-l") { $("#folha").scrollTop = 0; $("#conto-t").focus({ preventScroll: true }) } });
$("#ver-historia").addEventListener("click", () => $("#abre-historia")?.click());

/* Um arquivo só, já com as cores, para quem trabalha no Google Earth. */
function ligarEarth({ cod, M, x }, c, s) {
  const b = $("#corpo [data-earth]"), nota = $("#n-earth"), antes = nota.textContent; b.onclick = async () => {
    b.disabled = true; nota.textContent = "Montando o arquivo…"; try {
      const v = await Promise.race([c.verde?.catch(() => null), espera(26000)]), vs = v?.cru ? Verde.itens(cod, v.cru, N.decodificar) : [], de = t => vs.filter(i => i.p.tema === t).map(i => ({ nome: `${t}: ${i.p.camada}`, texto: `${C.ha(i.p.area_ha * 1e4)}. Declarado no CAR. Sicar de ${dia(i.p.sicar_de)}.`, pols: i.pols }));
      const f = c.formas, camadas = [
        { nome: "Reserva legal", cor: "a6f04a", cheio: .35, itens: de("Reserva legal") }, { nome: "APP", cor: "38bdf8", cheio: .4, itens: de("APP") },
        { nome: "Derrubada depois de julho de 2019", cor: "ffc84a", itens: (f.desmate || []).map(([ano, p]) => ({ nome: `Derrubada vista em ${ano}`, texto: "Prodes, do Inpe. A foto não mostra se havia autorização.", pols: p })) },
        { nome: "Embargo do Ibama", cor: "ff3b1f", largura: 3, itens: f.embargo ? [{ nome: "Área embargada", texto: `Lista do Ibama${x?.ibama ? ` de ${dia(x.ibama)}` : ""}${x?.embargo ? `. Termo ${x.embargo.termos.map(t => t.termo).filter(Boolean).slice(0, 3).join(", ")}` : ""}.`, pols: f.embargo.flatMap(q => q[1]) }] : [] },
        { nome: "Contorno do imóvel", cor: "ffffff", largura: 3, itens: [{ nome: cod, texto: `${s.titulo.replace("\n", " ")}. ${s.resumo} Sicar, base de ${dia(M.E.man.data)}.`, pols: c.pols }] }];
      const n = salvar([`nossocar-${cod.toLowerCase()}.kml`, Formatos.kmlPintado(camadas, `${M.m.nome}, final ${cod.slice(-6)}`, "NossoCAR. Dados públicos do Sicar, do Ibama e do Inpe. Não é decisão de crédito nem documento oficial."), "application/vnd.google-earth.kml+xml"]);
      nota.textContent = `Pronto: ${num(Math.max(1, n / 1024))} KB. ${vs.length ? "" : c.verde ? "A reserva e a APP não vieram agora, então o arquivo saiu sem elas. " : "Toque em Mostrar, ali em cima, se quiser a reserva e a APP no arquivo. "}No celular, abra com o aplicativo Google Earth. No computador, arraste para earth.google.com.`;
    } catch (e) { console.error(e); nota.textContent = "Não deu para montar o arquivo agora. Tente de novo." } finally { b.disabled = false }
  };
}
/* O que já mudou neste cadastro desde que começamos a guardar. */
function historiaDe({ M, cod }) {
  const ib = M.m.ibge, datas = new Map(); for (const l of M.E.diario.split("\n")) if (l) { const x = JSON.parse(l); if (x.resultado === "publicada") datas.set(x.publicacao, x.data) }
  return R.historia(cod, M.d[`historico/${ib}.json`], M.d[`contornos/${ib}.json`]?.[cod], M.d[`cruzamentos/${ib}.json`], datas);
}
function historia(D) {
  const h = historiaDe(D); if (!h.length) return ""; const fora = h.find(x => x.contorno != null);
  return `<h3>O que mudou neste cadastro</h3><ul class="historia">${h.slice(0, 6).map(x => `<li><b>${R.longa(x.dia)}</b>${x.textos.map((t, i) => `<span${x === fora && !i ? ` id="fora" data-n="${x.publicacao}"` : ""}>${esc(t)}</span>`).join("")}</li>`).join("")}</ul>${fora ? `<p class="nota">No mapa, a linha tracejada é o contorno de antes. Ele pode mudar por venda, divisão ou correção de erro: sozinho, isso não é irregularidade.</p>` : ""}`;
}
/* O diário do estado diz quanto embargo havia na terra que saiu. É um arquivo pequeno, pedido só quando o contorno mudou. */
async function foraDe(D) {
  const n = historiaDe(D).find(h => h.contorno != null)?.publicacao, dias = n && (await busca(D.M.E.b + "novidades.json").catch(() => null))?.dias, d = dias?.find(d => d.publicacao === n), l = d?.fora.find(x => x[0] === D.cod), m = v => R.noElipsoide(v, D.uf.toUpperCase(), d.data);
  return l?.[2] ? [n, ` Na terra que saiu, ${R.hec(m(l[2]))} têm embargo do Ibama${l[3] >= 5000 ? `, e outros ${R.hec(m(l[3]))} embargados continuam dentro` : ""}.`] : null;
}
async function embargoFora(D, eu) { const l = await foraDe(D); if (!eu() && l) $("#fora").append(l[1]) }
const SELO = `<svg viewBox="0 0 48 48" width="48" height="48" aria-hidden="true"><path d="M24 2.5l5.2 4 6.5-.7 2.6 6 6 2.6-.8 6.5 4 5.1-4 5.2.8 6.5-6 2.6-2.6 6-6.5-.8-5.2 4-5.1-4-6.5.8-2.6-6-6-2.6.7-6.5-4-5.2 4-5.1-.7-6.5 6-2.6 2.6-6 6.5.7z" fill="currentColor"/><path d="M15.5 25.5l6 6L33 18.8" fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
let contado = null;
function respondeImovel(D, s, eu) {
  const { reg, x, M, uf, cod } = D, al = R.estranhos(alertasDe(M, reg)), F = C.datas(M.E.cred, M.E.atual, M.E.man), de = t => `<small>${esc(C.origem(t, F, x))}</small>`;
  const linhas = [["Código", `${esc(cod)} <button type="button" class="fecha" data-copia="${esc(cod)}" style="text-decoration:underline">Copiar</button>`], ["Situação no cadastro", `${N.NOME_SIT[reg[1]]}. ${esc(reg[3] || "")}`], ["Tamanho", reg[7] == null ? "Sem módulos informados" : `${(reg[7] / 1e4).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} módulos fiscais${reg[2] === "PCT" ? ", valor de referência do Sicar" : N.porFamilia(reg[2], reg[6], reg[7], M.m.mf_ha) ? " por família, em média" : ""}`], ["Enviado em", dia(reg[4])], ...(al.length ? [["Para conferir no cadastro", al.map(a => R.ESTRANHO[a][0]).join(". ")]] : []), ...(x?.embargo ? [["Termos de embargo", x.embargo.termos.map(t => `${esc(t.termo)}${t.dia ? `, de ${dia(t.dia)}` : ""}: ${C.ha(t.m2)}`).join("<br>")]] : []), ...(x ? C.conferidos(x).map(([a, b]) => [a, esc(antigo(D, a) ? `${b}, no contorno anterior` : demais(D, a) ? `${b}, mais que o imóvel, na conta do Sicar` : b)]) : []), ...(x?.pontos?.length ? [["Embargos sem área, só um ponto", x.pontos.map(t => `${esc(t.termo)}${t.dia ? `, de ${dia(t.dia)}` : ""}`).join("<br>")]] : []), ["O que não entra", "Os embargos que o Ibama registrou sem dizer onde e a lista de trabalho escravo, que é por pessoa. A regra do crédito é a do Manual de Crédito Rural, 2-9"]];
  if (contado !== cod) { contado = cod; if (typeof Visita !== "undefined") Visita.consulta() }      /* soma uma consulta, sem dizer qual */
  abrirFolha(s.tom, `<p id="onde">${esc(M.m.nome)} (${uf.toUpperCase()}), ${R.hec(reg[6])}</p><h2 id="veredito" tabindex="-1">${esc(s.titulo)}</h2><p id="resumo">${esc(s.resumo)}</p>${!reg[8] ? `<p class="nota">Este cadastro não tem um desenho válido, então não dá para mostrar no mapa.</p>` : `<p class="nota" id="sem-foto" hidden>A foto de satélite não chegou agora. O contorno e a resposta continuam valendo.</p>`}
  <ul class="achados">${s.achados.map(([c, t, b]) => `<li><i class="${c}" aria-hidden="true"></i><div><b>${esc(t)}</b>${b ? `<span>${esc(b)}</span>` : ""}${de(t)}</div></li>`).join("")}</ul>
  ${reg[8] ? `<div class="acoes"><button type="button" id="abre-historia">Ver a história desta terra</button></div><p class="nota" id="n-historia" role="status">${pilha.at(-2)?.tipo === "lista" && !listaNoPonto ? "Você abriu este imóvel de uma lista. Para mostrar a história, o código dele vai para o nosso servidor, que pergunta ao Sicar." : ""}</p>` : ""}
  <p class="nota">${reg[2] === "IRU" ? "Quem declara o CAR é o próprio dono." : `Este cadastro é de ${reg[2] === "AST" ? "um assentamento" : "um território tradicional"}: é uma terra coletiva, declarada pelo órgão ou pela entidade responsável.`} O cadastro não prova de quem é a terra nem que os dados estão certos.</p>
  <div class="acoes" id="relatorio" hidden><button type="button" data-relatorio>Baixar relatório em PDF</button></div><p class="nota" id="n-relatorio" role="status"></p>
  <section id="selo">${SELO}<div><b class="verdade" id="prova" role="status">Conferindo se o dado é o original…</b><p id="hora"></p><div class="acoes"><button type="button" data-guardar hidden>Guardar o comprovante</button></div></div>
  <details><summary>Como funciona o selo</summary><ul class="historia"><li><b>Impressão digital</b><span>Os dados deste imóvel viram um código curto. Trocar uma letra muda o código inteiro. O seu aparelho acabou de refazer essa conta.</span></li><li><b>Corrente</b><span>Cada publicação leva o código da anterior. Para mexer no passado, seria preciso refazer tudo o que veio depois.</span></li><li><b>Relógio de fora</b><span>Uma autoridade que não é o NossoCAR assina a data e a hora. Nem nós conseguimos criar um selo com data antiga.</span></li></ul><p class="nota">O selo prova o que estava publicado naquele dia. Não prova que o dono declarou certo.</p></details></section>
  ${historia(D)}<section id="verde"></section>${reg[8] ? `<div class="acoes"><button type="button" data-earth>Abrir no Google Earth</button></div><p class="nota" id="n-earth" role="status">Baixa um arquivo já pintado: contorno branco, reserva verde, APP azul, derrubada amarela e embargo vermelho. No celular, abra com o aplicativo Google Earth. No computador, arraste para earth.google.com.</p>` : ""}<h3>O que isso muda</h3><p>${esc(s.muda)}</p><h3>Quem precisa agir</h3><p>${esc(s.quem)}</p>${lido(M.E)}
  <details><summary>Ver detalhes</summary><dl>${linhas.map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd>${a === "O que não entra" ? "" : `<dd>${de(a)}</dd>`}</div>`).join("")}</dl></details>
  ${opcoesDeBaixar("O cadastro, o que achamos nas listas públicas e o desenho deste imóvel.")}<div class="acoes"><a href="painel.html?uf=${uf}&q=${cod}">Ficha completa e comprovante com QR</a><button type="button" data-mun>Ver o município inteiro</button></div>`);
  $("#ver-historia").hidden = !reg[8]; if (reg[8]) { const c = cena, b = $("#abre-historia"); b.onclick = () => abreConto(D, c, eu, b); mostraVerde(D, cena, eu); ligarEarth(D, cena, s) } if ($("#fora")) embargoFora(D, eu);
  ligarBaixar(`nossocar-${cod.toLowerCase()}`, async () => [paraArquivo(M, reg, x)]); $("#corpo [data-mun]").onclick = () => ir({ tipo: "municipio", uf, ibge: M.m.ibge }); $("#corpo [data-copia]").onclick = e => copiar(cod, e.currentTarget);
  verdadeiro(D).catch(() => ({ ok: false })).then(v => {
    const p = $("#prova"), h = $("#hora"), b = $("#corpo [data-guardar]"); if (!p || eu()) return; p.textContent = v.ok ? "Dado original, sem alteração ✓" : "Este dado não confere com o diário"; for (const e of [p, $("#selo")]) e.classList.toggle("falso", !v.ok);
    h.textContent = !v.ok ? "A conta refeita no seu aparelho não bateu com a base publicada. Não use esta resposta sem consultar o Sicar." : v.hora ? `É igual ao que publicamos em ${hora_(v.hora)}. Uma autoridade de fora assinou essa hora, e ninguém consegue trocar o dado depois.` : "É igual ao que está no diário público. A hora assinada entra na próxima publicação.";
    const br = $("#corpo [data-relatorio]"), nr = $("#n-relatorio"); $("#relatorio").hidden = !v.ok || !v.s; br.onclick = async () => { br.disabled = true; nr.textContent = "Montando o relatório…"; try { const n = await fazRelatorio(D, cena?.tipo === "imovel" ? cena : null, s, v); nr.textContent = `Pronto: ${num(Math.max(1, n / 1024))} KB. Foi montado no seu aparelho e a prova vai dentro do arquivo.` } catch (e) { console.error(e); nr.textContent = "Não deu para montar o relatório agora. Tente de novo." } finally { br.disabled = false } };
    b.hidden = !v.ok || !v.s; b.onclick = async () => { b.disabled = true; try { await guardarComprovante(D, s, v); b.textContent = "Comprovante guardado" } catch (e) { console.error(e); b.textContent = "Não deu agora. Tente de novo" } finally { b.disabled = false } };
  });
}
/* O comprovante: uma página que abre sem internet, para a pessoa ler, e dentro dela o que é preciso para refazer todas as contas. */
async function provaDe({ M, uf }, v) {
  const E = M.E, i = E.cred.municipios.findIndex(m => m[0] === M.m.ibge), texto = await busca(`${E.b}c/${i}.json.gz?h=${E.cred.municipios[i][1].slice(0, 12)}`, "txt"), prova = await N.selar({ ...v.c, municipio: M.m.nome, uf: uf.toUpperCase() }, E.cred.municipios, texto, v.s); if (!(await N.conferirSelado(prova)).ok) throw Error("o comprovante não fechou"); return prova;
}
async function guardarComprovante(D, s, v) {
  const { M, reg, uf, cod, pols, x } = D, E = M.E, prova = await provaDe(D, v);
  const cx = pols && Satelite.limites(pols), k = cx && 220 / Math.max((cx[2] - cx[0]) * Math.cos(cx[1] * Math.PI / 180), cx[3] - cx[1]), kx = cx && k * Math.cos(cx[1] * Math.PI / 180), des = pols ? `<svg viewBox="-6 -6 ${((cx[2] - cx[0]) * kx + 12).toFixed(1)} ${((cx[3] - cx[1]) * k + 12).toFixed(1)}" role="img" aria-label="Contorno do imóvel"><path d="${pols.flat().map(a => "M" + a.map(([a, b]) => `${((a - cx[0]) * kx).toFixed(1)} ${((cx[3] - b) * k).toFixed(1)}`).join("L") + "Z").join("")}"/></svg>` : "", quando = v.hora ? hora_(v.hora) : dia(E.man.data), l = (a, b) => `<dt>${a}</dt><dd>${b}</dd>`;
  const pag = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Comprovante NossoCAR, final ${cod.slice(-6)}, ${quando}</title><style>body{font:17px/1.5 system-ui,sans-serif;color:#0e2620;background:#fff;max-width:720px;margin:0 auto;padding:28px 22px}h1{font-size:34px;line-height:1.1;margin:6px 0 10px}h2{font-size:18px;margin:28px 0 6px}dt{color:#49615a;font-size:15px}dd{margin:0 0 9px;overflow-wrap:anywhere}li{margin:0 0 6px}svg{width:200px;max-height:240px;float:right;margin:0 0 14px 18px}path{fill:#dbe7e0;stroke:#0e2620;stroke-width:2;vector-effect:non-scaling-stroke}.t{color:#49615a}.m{display:flex;align-items:center;gap:10px}.m svg{float:none;margin:0}code{overflow-wrap:anywhere;font-size:14px}.s{border:2px solid #17724a;border-radius:12px;padding:12px 16px;margin:20px 0;clear:both}@media print{body{padding:0}}</style></head><body>
<p class="t m"><svg width="34" height="34" viewBox="6 6 244 244" aria-hidden="true" style="width:34px;height:34px;flex:none"><path d="M19 80L77 25L220 50L235 192L218 196L204 64L83 43L20 102Z" style="fill:#7dbb9a;stroke:#7dbb9a;stroke-width:9;stroke-linejoin:round"/><path d="M22 134L91 70L181 86L194 201L177 204L166 100L96 88L23 156Z" style="fill:#17724a;stroke:#17724a;stroke-width:9;stroke-linejoin:round"/><path d="M28 235L25 189L104 115L143 122L152 209Z" style="fill:#e08a00;stroke:#e08a00;stroke-width:9;stroke-linejoin:round"/></svg>Comprovante de consulta ao CAR, feito pelo NossoCAR</p>${des}<h1>${esc(s.titulo)}</h1><p>${esc(s.resumo)}</p><ul>${s.achados.map(([, t, b]) => `<li><b>${esc(t)}</b>${b ? `. ${esc(b)}` : ""}</li>`).join("")}</ul>
<div class="s"><b>${v.hora ? `Hora assinada: ${quando}` : `Publicação de ${quando}`}</b> (horário de Brasília)<br>${v.hora ? "Quem assinou a hora foi uma autoridade de tempo externa, a freetsa.org, e não o NossoCAR." : "A autoridade de tempo externa não respondeu nesse dia."}</div>
<dl>${l("Código do CAR", `<code>${esc(cod)}</code>`)}${l("Município", `${esc(M.m.nome)} (${uf.toUpperCase()})`)}${l("Área declarada", C.ha(reg[6]))}${l("Situação no cadastro", `${N.NOME_SIT[reg[1]]}. ${esc(reg[3] || "")}`)}${l("Base do Sicar", E.atual.lido ? hora_(E.atual.lido) : dia(E.man.data))}${x?.ibama ? l("Lista de embargos do Ibama", dia(x.ibama)) : ""}</dl>
<h2>O que este arquivo prova</h2><p>Que era isto o que estava publicado sobre este imóvel nesse dia. Não prova que o dono declarou certo, nem de quem é a terra, e não é um documento do governo.</p>
<h2>Como conferir</h2><p>Em nossocar.github.io/nossocar, abra Ferramentas e toque em “Conferir um comprovante”. O arquivo não sai do seu aparelho. Sem o site: baixe o código aberto em github.com/nossocar/nossocar e rode <code>python -m nossocar comprovante</code> com este arquivo.</p>
<script type="application/json" id="comprovante">${JSON.stringify(prova).replace(/</g, "\\u003c")}</script></body></html>`;
  salvar([`nossocar-comprovante-${cod.slice(-6).toLowerCase()}-${(v.hora || E.man.data).slice(0, 10)}.html`, new TextEncoder().encode(pag), "text/html"]);
}
/* O relatório em PDF: o que esta folha diz, para guardar no processo, com a mesma prova do comprovante dentro do arquivo (ver relatorio.js). */
const carrega = n => junto("js" + n, () => script(n));
/* O Sicar cruza os mapas de tempos em tempos. Se o contorno mudou depois, a conta dele ainda é a do desenho de antes. */
const contaVelha = ({ M, cod, x, reg }, i) => !!M.d[`contornos/${M.m.ibge}.json`]?.[cod] && x.temas[i] > reg[6] * 1.01, demais = (D, t) => /^Terras da União/.test(t) && !contaVelha(D, 4) && D.x.temas[4] > D.reg[6] * 1.01, antigo = (D, t) => /^Área embargada, no Sicar/.test(t) && contaVelha(D, 3) || /^Terras da União/.test(t) && contaVelha(D, 4);
const pesa = t => /^(Embargo do Ibama$|\d+ embargos do Ibama|Embargo, só no cadastro|Floresta pública sem|Terra indígena|Unidade de conservação|Território quilombola|Cadastro (cancelado|suspenso))/.test(t);
/* A linha do tempo no relatório: as datas que mudam alguma coisa. Os envios iguais entram só na conta, e o que não couber fica no site. */
function linhaDoTempo(h, cabem = 12) {
  const iguais = h.passos.filter(p => p.tipo === "igual").reduce((n, p) => n + (p.vezes || 1), 0), l = h.passos.filter(p => p.tipo !== "igual"), fica = l.length > cabem ? [l[0], ...l.slice(1 - cabem)] : l;
  return { datas: fica.map(p => [p.rotulo, `${p.titulo}.`, p.texto]), nota: `${iguais ? `O cadastro também foi enviado de novo, com o mesmo desenho, ${iguais === 1 ? "uma vez" : `${iguais} vezes`}. ` : ""}${l.length > fica.length ? `Há mais ${plural(l.length - fica.length, "data", "datas")} no site. ` : ""}Envios: versões que o Sicar publica, na data do Sicar. Embargos: os que estão hoje na lista do Ibama. Derrubada: Prodes, do Inpe. ${h.listas ? "" : "As listas de embargo e derrubada não vieram inteiras agora. "}Esta parte foi montada na hora do relatório e não entra na prova. O contorno pode mudar por venda, divisão ou correção de erro.` };
}
async function fazRelatorio(D, c, s, v) {
  /* Os envios anteriores seguem a mesma regra da reserva: só quem já deixou o código ir ao servidor. */
  const linha = !c?.verde || !D.reg[8] ? { nao: "Não foi pedida nesta consulta." } : Promise.race([pegaHistoria(D).then(h => linhaDoTempo(h)).catch(e => ({ nao: e.fora ? "O Sicar está fora do ar, e os envios anteriores vêm de lá." : "Os envios anteriores não vieram do Sicar agora." })), espera(15000).then(() => ({ nao: "Os envios anteriores não vieram do Sicar agora." }))]);
  /* Quem abriu o imóvel de uma lista ainda não deixou o código ir ao servidor da reserva: o relatório também não manda. */
  const mata = c?.verde ? await Promise.race([c.verde.catch(e => ({ nao: e.fora ? "O Sicar está fora do ar" : "Não veio do Sicar agora" })), espera(12000).then(() => ({ nao: "Não veio do Sicar agora" }))]) : { nao: "Não pedida nesta consulta" }, velha = !mata.nao && Verde.doAnterior(historiaDe(D), mata.carga), daMata = (g, pct) => mata.nao ? [mata.nao, null, "Sicar"] : mata.figura ? ["Só a imagem veio, sem a medida", null, "Sicar"] : [g ? `${g.cerca ? "Cerca de " : ""}${C.ha(g.m2)}${velha ? ", no contorno anterior" : pct ? `, ${(g.m2 / pct * 100).toLocaleString("pt-BR", { maximumFractionDigits: g.m2 / pct < .1 ? 1 : 0 })}% do imóvel` : ""}` : "Nenhuma desenhada", g ? "info" : null, mata.carga ? `Sicar, base de ${dia(mata.carga)}` : "Sicar"];
  const { M, reg, uf, cod, x, pols } = D, E = M.E, F = C.datas(E.cred, E.atual, E.man), agora = new Date(), letra = n => fetch(`fontes/${n}.woff`).then(r => r.arrayBuffer()), [prova, titulo, texto, forte, fora] = await Promise.all([provaDe(D, v), letra("titulo"), letra("texto"), letra("forte"), M.d[`contornos/${M.m.ibge}.json`]?.[cod] ? foraDe(D) : null, carrega("relatorio.js"), carrega("qr.js")]);
  const antes = M.d[`contornos/${M.m.ibge}.json`]?.[cod]?.at(-1), cx = pols && Satelite.limites(pols), grau = (g, a, b) => `${Math.abs(g).toLocaleString("pt-BR", { minimumFractionDigits: 5, maximumFractionDigits: 5 })}° ${g < 0 ? a : b}`, marca = N.hex(await N.folha(N.canonico(reg))).slice(0, 32), hist = historiaDe(D);
  const tempo = await linha;
  const pdf = await Relatorio.montar({
    nome: `Relatório NossoCAR, ${M.m.nome} (${uf.toUpperCase()}), final ${cod.slice(-6)}`, criado: agora.toISOString().replace(/\D/g, "").slice(0, 14) + "Z", feito: `${hora_(agora)}, hora do aparelho`, tom: s.tom, titulo: s.titulo, resumo: s.resumo, muda: s.muda, quem: s.quem, pols, velho: antes && N.decodificar(antes[1]), formas: { ...c?.formas, ...(mata.reserva && { reserva: mata.reserva.pols }), ...(mata.app && { app: mata.app.pols }) },
    credito: `Foto: EOxCloudless, by EOX IT Services GmbH (Contains modified Copernicus Sentinel data ${Satelite.FOTO.at(-1).dados}).`,
    dados: [["Código do CAR", cod], ["Município", `${M.m.nome} (${uf.toUpperCase()})`], ["Área declarada", `${R.hec(reg[6])}${reg[7] == null ? "" : `, ${(reg[7] / 1e4).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} módulos fiscais`}`], ["Situação no cadastro", `${N.NOME_SIT[reg[1]]}. ${reg[3] || ""}`], ...(cx ? [["Centro do imóvel", `${grau((cx[1] + cx[3]) / 2, "S", "N")}\n${grau((cx[0] + cx[2]) / 2, "O", "L")}`]] : []), ["Cadastro enviado em", dia(reg[4])], ["Lido do Sicar em", E.atual.lido ? hora_(E.atual.lido) : dia(E.man.data)]],
    achados: s.achados.filter(a => a[0] !== "ok" || s.achados.filter(q => q[0] !== "ok").length < 3).map(([k, t, b]) => [k === "ok" ? "ok" : pesa(t) ? "ruim" : k === "sol" || Object.values(R.ESTRANHO).some(e => e[0] === t) ? "aviso" : "info", t, b, C.origem(t, F, x)]), conferidos: [...(x ? C.conferidos(x).map(([a, b, ok]) => [a, antigo(D, a) ? `${b}, no contorno anterior` : demais(D, a) ? `${b}, mais que o imóvel, na conta do Sicar` : b, ok, C.origem(a, F, x)]) : [["Listas públicas", "Ainda não prontas para este estado", null, ""]]), ...(pols ? [["Reserva legal declarada", ...daMata(mata.reserva, reg[6])], ["APP declarada", ...daMata(mata.app)]] : [])], pontos: x ? C.pontos(x).filter(p => p.quando && p.quando !== "saber").map(p => [p.titulo, p.texto + (antigo(D, p.titulo) ? " O Sicar fez esta conta no contorno anterior, que era maior." : "")]) : [],
    historia: hist.slice(0, 4).map(h => [R.longa(h.dia), h.textos.map((t, i) => t + (!i && fora?.[0] === h.publicacao ? fora[1] : "")).join(" ")]),
    tempo: tempo.nao ? null : tempo, fora: [...(tempo.nao ? [["A história desta terra.", tempo.nao]] : []), ["Trabalho escravo.", "A lista oficial é por CPF ou CNPJ, e o CAR público não diz quem é o dono."], ["Embargos sem desenho.", "Alguns embargos do Ibama não têm mapa, e os dos estados e municípios ficam em outras listas."], ["Autorização para derrubar.", "O satélite mostra a derrubada, não a licença."], ["Se a mata está de pé.", "A reserva legal e a APP são o que o dono declarou e o Sicar calculou."], ["De quem é a terra.", "Quem declara o CAR é o próprio dono. O cadastro não prova a propriedade nem que os dados estão certos."]],
    prova: { dados: prova, url: `https://nossocar.github.io/nossocar/painel.html?uf=${uf}#c=${cod}.${E.man.publicacao}.${marca}`, itens: [
      ["Em papel:", "aponte a câmera para o código. Ele abre a consulta deste imóvel e diz se o cadastro desta folha é o que publicamos."],
      ["No arquivo:", "o PDF leva a prova dentro. Em nossocar.github.io/nossocar, abra Ferramentas e toque em “Conferir um comprovante”."],
      ["Os dados:", `são os publicados em ${v.hora ? `${hora_(v.hora)} (Brasília), hora assinada pela freetsa.org, que não é o NossoCAR` : dia(E.man.data)}. Impressão digital do cadastro: ${marca}.`]] },
    rodape: "Informativo, com dados públicos. Não é documento do governo nem decisão de crédito.", final: `Imóvel ${cod.slice(-6)}`
  }, { letras: { titulo, texto, forte }, satelite: Satelite, qr: QR });
  return salvar([`nossocar-relatorio-${cod.slice(-6).toLowerCase()}-${agora.toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" })}.pdf`, pdf, "application/pdf"]);
}
/* Quem recebe um comprovante confere aqui, no próprio aparelho: as contas são refeitas com o que está dentro do arquivo, não com o que está escrito nele. */
async function irComprovante({ texto }, eu) {
  let c = null, v = { ok: false }; try { const m = /<script type="application\/json" id="comprovante">([\s\S]*?)<\/script>/.exec(texto); c = JSON.parse(m ? m[1] : texto); v = await N.conferirSelado(c) } catch { }
  if (eu()) return; cena = null; corte = 0; guia(); if (!c?.registro) { falhar("Este arquivo não é um comprovante do NossoCAR."); return }
  if (!v.ok) abrirFolha("atencao", `<p id="onde">Comprovante conferido neste aparelho</p><h2 id="veredito" tabindex="-1">Este comprovante\nfoi alterado</h2><p id="resumo">As contas não fecham: algum dado foi trocado depois que o arquivo foi guardado. Não use este documento.</p>`);
  else {
    const reg = c.registro, cod = reg[0], arq = v.texto && { ...JSON.parse(v.texto), ibama: v.elo.ibama_em, medido: v.elo.medido, app: v.elo.app }, x = arq ? C.achar(arq, cod) : null, s = R.montar(reg, x, (reg[10] || "").split(" ").filter(a => a && !(a === "R6" && reg[2] !== "IRU")));
    abrirFolha(s.tom, `<p id="onde">Comprovante verdadeiro ✓</p><h2 id="veredito" tabindex="-1">${esc(s.titulo)}</h2><p id="resumo">Era isto o que estava publicado em <b>${v.hora ? hora_(v.hora) : dia(c.data)}</b>${v.hora ? ", hora assinada por uma autoridade externa" : ""}. ${esc(s.resumo)}</p><ul class="achados">${s.achados.map(([i, t, b]) => `<li><i class="${i}" aria-hidden="true"></i><div><b>${esc(t)}</b>${b ? `<span>${esc(b)}</span>` : ""}</div></li>`).join("")}</ul><h3>Imóvel</h3><p style="overflow-wrap:anywhere">${esc(cod)}<br>${R.hec(reg[6])}. ${N.NOME_SIT[reg[1]]}. ${esc(reg[3] || "")}</p><div class="acoes"><button type="button" data-hoje>Ver como está hoje</button></div><p class="nota">O arquivo não saiu deste aparelho.</p>`); $("#corpo [data-hoje]").onclick = () => ir({ tipo: "imovel", cod });
  }
  poeModo("estado", "folha-aberta"); op = globo ? 0 : op; sujo = true;
}
async function copiar(t, b) { const o = b.textContent; try { await navigator.clipboard.writeText(t); b.textContent = "Copiado" } catch { b.textContent = "Não foi possível copiar" } setTimeout(() => b.textContent = o, 1800) }

/* ---------- muitos imóveis de uma vez ---------- */
const GRUPO = { agora: "brasa", documento: "sol", saber: "ok", nada: "ok", fora: "nao" }, ROTULO = { brasa: "têm algo para conferir já", sol: "vão precisar de documento para o crédito", ok: "sem nada que impeça o crédito", nao: "não estão na base" }, UM = { brasa: "tem algo para conferir já", sol: "vai precisar de documento para o crédito", ok: "sem nada que impeça o crédito", nao: "não está na base" };
const faixa = (c, t = `${c.brasa || 0} para conferir, ${c.sol || 0} com documento a apresentar, ${c.ok || 0} sem impedimento`) => `<div class="faixa" role="img" aria-label="${t}">${["brasa", "sol", "ok"].map(k => c[k] ? `<u class="${k}" style="flex:${c[k]}"></u>` : "").join("")}</div>`;
const contas = (c, botao) => `<ul class="conta">${["brasa", "sol", "ok", "nao"].filter(k => c[k]).map(k => `<li><button type="button" ${botao ? `data-g="${k}" aria-pressed="true"` : "disabled style='cursor:default'"}><i class="${k}" aria-hidden="true"></i><b>${num(c[k])}</b><span>${(c[k] === 1 ? UM : ROTULO)[k]}</span></button></li>`).join("")}</ul>`;
/* O que está na tela vira arquivo de mapa ou planilha aqui mesmo, no aparelho (ver formatos.js). */
const opcoesDeBaixar = nota => `<details class="baixar"><summary>Baixar</summary><div class="acoes">${Object.entries(Formatos.TIPOS).map(([k, [n]]) => `<button type="button" data-f="${k}">${n}</button>`).join("")}</div><p class="nota" role="status">${nota}</p></details>`;
const salvar = ([n, bytes, tipo]) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes], { type: tipo })); a.download = n; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); return bytes.length };
const CAMPOS = [...R.CAMPOS, ["conferir_no_cadastro", "texto", "conferir"]], paraArquivo = (M, reg, r, ana) => ({ pols: reg[8] ? N.decodificar(reg[8]) : null, p: { ...R.linha(reg, r, { municipio: M.m.nome, uf: M.E.uf, dia: M.E.man.data, analisado: ana }), conferir_no_cadastro: R.estranhos(alertasDe(M, reg)).map(k => R.ESTRANHO[k][0]).join("; ") || null } });
const registros = M => { const m = new Map(); for (const k in M.d) if (k.startsWith("imoveis/")) for (const r of M.d[k]) m.set(r[0], r); return m };
function ligarBaixar(nome, pegar) {
  const nota = $("#corpo .baixar .nota"), antes = nota.textContent; for (const b of document.querySelectorAll("#corpo [data-f]")) b.onclick = async () => {
    const bs = [...document.querySelectorAll("#corpo [data-f]")]; bs.forEach(x => x.disabled = true); nota.textContent = "Montando o arquivo…"; await espera(30);
    try { const itens = await pegar(t => nota.textContent = t); if (!itens.length) { nota.textContent = "Não há imóvel à mostra para baixar."; return } const n = salvar(await Formatos.montar(b.dataset.f, itens, CAMPOS, nome, "NossoCAR. Dados públicos do Sicar, do Ibama e do Inpe. Não é decisão de crédito.")); nota.textContent = `Pronto: ${plural(itens.length, "imóvel", "imóveis")}, ${num(Math.max(1, n / 1024))} KB.` } catch (e) { console.error(e); nota.textContent = "Não deu para montar o arquivo. Confira a internet e tente de novo." } finally { bs.forEach(x => x.disabled = false); if (!nota.textContent) nota.textContent = antes }
  };
}
/* linhas que crescem de 12 em 12, para não montar milhares de uma vez */
function listar(el, itens, linha, clique) { let n = 12; const pinta = () => { el.innerHTML = itens.slice(0, n).map(linha).join("") + (itens.length > n ? `<li><button type="button" data-mais style="grid-template-columns:1fr"><b>Mostrar mais</b></button></li>` : ""); el.querySelectorAll("button").forEach((b, i) => b.onclick = b.hasAttribute("data-mais") ? () => { n += 40; pinta() } : () => clique(itens[i], i)) }; pinta() }

/* ---------- um município: todos os imóveis, cada um na cor do que foi achado ---------- */
async function irMunicipio({ uf, ibge }, eu) {
  const E = await buscando(estado(uf), uf, eu, "Procurando…"); if (eu()) return; const k = E.man.municipios.findIndex(x => x.ibge === ibge); if (k < 0) { falhar("Este município não está na base publicada."); return } chamar(`${E.man.municipios[k].nome} ${uf.toUpperCase()}`);
  const resumo = (nome, total, n, c) => `<p id="onde">${NOME_UF[uf]}</p><h2 id="veredito" tabindex="-1">${esc(nome)}</h2><p id="resumo">${plural(total, "imóvel rural", "imóveis rurais")}. ${c ? "No mapa, cada um aparece na cor do que achamos nas listas públicas." : "Os cruzamentos deste estado ainda não estão prontos."}</p>${c ? faixa(n, `${n.brasa} para conferir, ${n.sol} com documento a apresentar, ${n.ok} sem impedimento`) : ""}`;
  /* Os números do município já vieram com o estado: aparecem na hora, enquanto os imóveis dele são baixados. */
  const p = E.prob?.municipios[k], cedo = p && !feitos.has("m" + uf + ibge); if (cedo) {
    const g = E.man.municipios[k], n = { brasa: p[0], sol: p[1], ok: g.n - p[0] - p[1] }; cena = null; corte = 0; guia(); poeModo("viajando"); abrirFolha("neutro", `${resumo(g.nome, g.n, n, true)}${contas(n)}<p class="nota" role="status">Buscando o desenho de cada imóvel…</p>`);
    if (g.x) voar({ lo: g.x, la: g.y, mpp: Math.max(900, casa().mpp * .18), inc: 20, ox: (livre()[0] + livre()[2]) / 2 - W / 2, oy: (livre()[1] + livre()[3]) / 2 - H / 2, torre: .8 }, { ms: 1800 });
  }
  const M = await municipio(uf, ibge); if (eu()) return; if (!M) { falhar("Este município não está na base publicada."); return }
  const { r, d, c, m } = M, mapas = d[`mapas/${ibge}.json`] || [], xs = r.x.filter(x => x != null).sort((a, b) => a - b), ys = r.y.filter(y => y != null).sort((a, b) => a - b), q = (l, p) => l[Math.floor((l.length - 1) * p)] / 1e5, cx = xs.length ? [q(xs, .01), q(ys, .01), q(xs, .99), q(ys, .99)] : [m.x - .2, m.y - .2, m.x + .2, m.y + .2];
  const X0 = Chao.X((cx[0] + cx[2]) / 2), Y0 = (Chao.Y(cx[1]) + Chao.Y(cx[3])) / 2, vias = { brasa: new Path2D(), sol: new Path2D(), ok: new Path2D() }, n = { brasa: 0, sol: 0, ok: 0 };
  const itens = r.cod.map((k, i) => { const cod = N.codigo(ibge, k), x = c && C.achar(c, cod), g = GRUPO[C.grupo(x)] === "nao" ? "ok" : GRUPO[C.grupo(x)]; n[g]++; return { cod, codigo: cod, r: x, g, pols: [], cx: null, m2: r.area_m2[i] } });
  /* os desenhos vêm depois da resposta: em município grande são milhares, e a pessoa já está lendo */
  const desenha = async () => { const novas = { brasa: new Path2D(), sol: new Path2D(), ok: new Path2D() }; let t0 = performance.now(); for (let i = 0; i < itens.length; i++) { if (i % 50 === 49 && performance.now() - t0 > 40) { await espera(0); if (eu()) return; t0 = performance.now() } if (!mapas[i]) continue; const t = itens[i], b = [Infinity, Infinity, -Infinity, -Infinity]; t.pols = relativo(N.decodificar(mapas[i], 5), X0, Y0); for (const p of t.pols) for (const [a, e] of p[0]) { if (a < b[0]) b[0] = a; if (e < b[1]) b[1] = e; if (a > b[2]) b[2] = a; if (e > b[3]) b[3] = e } if (r.sit[i] !== 3) { t.cx = b; viaLeve(novas[t.g], t.pols, folga) } } if (so.recompor || so.ana || so.estranho) return filtra(); Object.assign(vias, novas); cena.feita = ++refeitas; sujo = true };
  const { pubs, desde } = N.recentes(M.E.diario, M.E.man.data), ana = R.analisados(d[`historico/${ibge}.json`], pubs), so = { recompor: false, ana: false, estranho: false }, conta = { recompor: 0, ana: 0, estranho: 0 }; itens.forEach((t, i) => { t.i = i; t.al = R.estranhos(doMapa(r, i, m.mf_ha)); if (t.al.length && r.sit[i] !== 3) conta.estranho++; else t.al = []; t.ana = ana.has(t.cod); t.fora = false; if (t.r?.recompor) conta.recompor++; if (t.ana) conta.ana++ });
  /* os dois filtros que mais pedem a quem trabalha com o CAR: refaz os desenhos só com quem fica */
  const filtra = () => { if (cena) cena.realce = so.recompor || so.ana || so.estranho; for (const g in vias) vias[g] = new Path2D(); for (const t of itens) { t.fora = so.recompor && !t.r?.recompor || so.ana && !t.ana || so.estranho && !t.al.length; if (!t.fora && t.cx) viaLeve(vias[t.g], t.pols, folga) } if (cena) cena.feita = ++refeitas; marca(null); sujo = true };
  const longe = () => enquadra(cx, .92, 6), folga = longe().mpp * .5; cena = { tipo: "municipio", x0: X0, y0: Y0, vias, itens, n: itens.length, ligados: { brasa: true, sol: true, ok: true }, sel: null, alvo: longe }; corte = 0; guia(); tracado = 0; poeModo("viajando");
  const responde = () => {
    const ordem = { brasa: 0, sol: 1, ok: 2 }, peso = t => t.r?.sit === "CA" ? 0 : (t.r?.embargo?.m2 || 0) * 3 + (t.r?.floresta || 0) + (t.r ? R.derrubada(t.r).m2 : 0), lista = itens.map(t => ({ ...t, p: peso(t) })).sort((a, b) => ordem[a.g] - ordem[b.g] || b.p - a.p || b.m2 - a.m2);
    const rolou = cedo ? $("#folha").scrollTop : 0; abrirFolha("neutro", `${resumo(m.nome, itens.length, n, c)}
    ${c ? contas(n, true) + `<p class="nota">Toque em uma cor para mostrar ou esconder. Toque em um imóvel no mapa para abrir.</p><h3>Mostrar só</h3><div class="acoes so"><button type="button" data-so="recompor" aria-pressed="false"${conta.recompor ? "" : " disabled"}>Beira de rio ou nascente a recuperar <b>${num(conta.recompor)}</b></button><button type="button" data-so="ana" aria-pressed="false"${conta.ana ? "" : " disabled"}>Analisados desde ${dia(desde).slice(0, 5)} <b>${num(conta.ana)}</b></button><button type="button" data-so="estranho" aria-pressed="false"${conta.estranho ? "" : " disabled"}>Cadastro com algo estranho <b>${num(conta.estranho)}</b></button></div>` : ""}
    <h3>Mostrar no mapa</h3><div class="acoes so"><button type="button" data-verdes aria-pressed="false">Reserva legal e APP de todos</button></div><p class="nota" id="n-verdes" role="status">A imagem vem direto do Sicar, só do pedaço que está na tela.</p>
    <h3 style="border:0">Para olhar primeiro</h3><ul class="linhas" id="l-itens"></ul>${lido(M.E)}${opcoesDeBaixar("Só os imóveis que estão à mostra, com o desenho completo.")}
    <div class="acoes"><a href="painel.html?uf=${uf}&q=${encodeURIComponent(m.nome)}">Filtrar por tamanho, situação e alerta</a><button type="button" data-uf>Ver ${NOME_UF[uf]}</button></div>`);
    $("#folha").scrollTop = rolou; const refaz = () => listar($("#l-itens"), lista.filter(t => cena.ligados?.[t.g] && !itens[t.i].fora), t => { const [cor, x] = R.curta(t.r, true); return `<li><button type="button"><i class="${cor}" aria-hidden="true"></i><div><b>${esc(so.estranho ? t.al.map(k => R.ESTRANHO[k][0]).join(". ") : x)}</b><span>final ${t.cod.slice(-6)}</span></div><em>${C.ha(t.m2)}</em></button></li>` }, t => ir({ tipo: "imovel", cod: t.cod })); refaz();
    for (const b of document.querySelectorAll("#corpo [data-g]")) b.onclick = () => { const g = b.dataset.g; cena.ligados[g] = !cena.ligados[g]; b.setAttribute("aria-pressed", cena.ligados[g]); marca(null); refaz(); sujo = true };
    for (const b of document.querySelectorAll("#corpo [data-so]")) b.onclick = () => { const k = b.dataset.so; so[k] = !so[k]; b.setAttribute("aria-pressed", so[k]); filtra(); refaz() };
    let parou = ""; const nv = $("#n-verdes"), antes = nv.textContent, LEG = `<i class="reserva mini" aria-hidden="true"></i> Reserva legal <i class="app mini" aria-hidden="true"></i> APP: beira de rio, nascente, encosta e topo de morro.`;
    cena.diz = (faltam, falhou) => { const t = v.mpp > Verde.PERTO ? `${LEG} Aproxime o mapa para ver.` : falhou && falhou === faltam ? (Verde.situacao().then(m => { if (m && !parou) { parou = Verde.aviso(m) + " A imagem vem de lá."; sujo = true } }), parou || "O Sicar não mandou a imagem agora. Tente de novo em um minuto.") : faltam ? `${LEG} Carregando…` : LEG; if (nv.dataset.t !== t) { nv.dataset.t = t; nv.innerHTML = t } };
    $("#corpo [data-verdes]").onclick = e => { cena.verdes = !cena.verdes; e.currentTarget.setAttribute("aria-pressed", cena.verdes); sujo = true; if (!cena.verdes) { nv.dataset.t = ""; nv.textContent = antes; return } if (v.mpp > Verde.PERTO && !anima) { const de = v.mpp, ate = Verde.PERTO * .6; animar(900, t => { v.mpp = de * (ate / de) ** vaivem(t); mexe() }) } };
    ligarBaixar(`nossocar-${uf}-${Pergunta.limpa(m.nome).replace(/[^a-z0-9]+/g, "-")}${so.recompor ? "-recompor" : ""}${so.estranho ? "-estranhos" : ""}`, async () => { const regs = registros(M); return itens.filter(t => cena.ligados?.[t.g] && !t.fora).map(t => paraArquivo(M, regs.get(t.cod), t.r, t.ana)) }); $("#corpo [data-uf]").onclick = () => ir({ tipo: "estado", uf });
  };
  responde(); await espera(30); if (eu()) return; await desenha(); if (eu()) return;
  voar(longe(), { noChao: true, fim: () => { if (eu()) return; poeModo("municipio", "folha-aberta"); op = 1; sujo = true } });
}

/* ---------- um estado: a situação de cada município ---------- */
async function irEstado({ uf }, eu) {
  const I = (await buscando(indices(), uf, eu, "Procurando…")).find(e => e.uf === uf); if (eu()) return; if (!I) { falhar("Este estado ainda não está na base publicada."); return }
  const qs = I.quadros.filter(q => q[2] > 2), cx = [Math.min(...qs.map(q => q[0])) * .25, Math.min(...qs.map(q => q[1])) * .25, Math.max(...qs.map(q => q[0])) * .25 + .25, Math.max(...qs.map(q => q[1])) * .25 + .25], onde = () => ({ ...enquadra(cx, .9, 1450), inc: 24, torre: 1 }); cena = null; corte = 0; guia(); ultimoAlvo = onde; poeModo("viajando"); falar(NOME_UF[uf]);
  let aberta = false; const chega = () => { if (eu()) return; poeModo("estado", aberta ? "folha-aberta" : ""); op = globo ? 0 : 1; sujo = true };
  voar(onde(), { fim: chega }); const E = await estado(uf); if (eu()) return; aberta = true;
  const P = E.prob?.municipios, muns = E.man.municipios.map((m, i) => { const [a, d, , emb, rec, ana] = P?.[i] || [0, 0, 0, 0]; return { m, n: { brasa: a, sol: d, ok: m.n - a - d }, emb, rec, ana, g: E.man.municipios[i].grupo } }), t = muns.reduce((s, x) => ({ brasa: s.brasa + x.n.brasa, sol: s.sol + x.n.sol, ok: s.ok + x.n.ok }), { brasa: 0, sol: 0, ok: 0 }), emb = muns.reduce((s, x) => s + x.emb, 0), grupos = (E.man.grupos || []).map((nome, i) => [i, nome, muns.filter(x => x.g === i).length]).filter(x => x[2]);
  abrirFolha("neutro", `<p id="onde">${plural(muns.length, "município", "municípios")}</p><h2 id="veredito" tabindex="-1">${NOME_UF[uf]}</h2><p id="resumo">${plural(E.man.total, "imóvel rural", "imóveis rurais")}${P ? `. ${num(emb)} têm embargo do Ibama.` : "."}</p>
  ${P ? faixa(t, `${t.brasa} para conferir, ${t.sol} com documento a apresentar, ${t.ok} sem impedimento`) + contas(t) : ""}<h3 style="border:0">Municípios</h3><div class="acoes" style="margin:4px 0 0"><button type="button" data-o="brasa" aria-pressed="true">Mais para conferir</button><button type="button" data-o="emb">Mais embargos</button>${P?.[0]?.length > 5 ? `<button type="button" data-o="rec">Mais beira de rio a recuperar</button><button type="button" data-o="ana">Mais analisados desde ${dia(E.prob.desde).slice(0, 5)}</button>` : ""}<button type="button" data-o="nome">De A a Z</button></div>${grupos.length > 1 ? `<details><summary>Ver só municípios parecidos</summary><div class="acoes" style="margin:4px 0 0">${grupos.map(([i, nome, n]) => `<button type="button" data-p="${i}" aria-pressed="false">${esc(nome)} <b>${num(n)}</b></button>`).join("")}</div><p class="nota">Grupos formados sozinhos, pelo tamanho dos imóveis, pelas pendências e pelos alertas de cada município.</p></details>` : ""}<ul class="linhas sem-cor" id="l-itens"></ul>
  ${lido(E)}<div class="acoes"><a href="painel.html?uf=${uf}">Mapa em três dimensões, com filtros</a></div>`);
  let perfil = null, ordem = P ? "brasa" : "nome"; const refaz = (o = ordem) => { ordem = o; listar($("#l-itens"), muns.filter(x => perfil == null || x.g === perfil).sort((a, b) => o === "nome" ? a.m.nome.localeCompare(b.m.nome, "pt") : o === "brasa" ? b.n.brasa - a.n.brasa : b[o] - a[o]), x => `<li><button type="button"><div><b>${esc(x.m.nome)}</b>${P ? faixa(x.n) : ""}</div><em>${!P ? num(x.m.n) : o === "emb" ? `${num(x.emb)} com embargo` : o === "rec" ? `${num(x.rec)} a recuperar` : o === "ana" ? `${num(x.ana)} ${x.ana === 1 ? "analisado" : "analisados"}` : `${num(x.n.brasa)} de ${num(x.m.n)}`}</em></button></li>`, x => ir({ tipo: "municipio", uf, ibge: x.m.ibge })); for (const b of document.querySelectorAll("#corpo [data-o]")) { b.setAttribute("aria-pressed", b.dataset.o === o); b.style.background = b.dataset.o === o ? "#dbe7e0" : "" } };
  refaz(); for (const b of document.querySelectorAll("#corpo [data-p]")) b.onclick = () => { perfil = perfil === +b.dataset.p ? null : +b.dataset.p; for (const c of document.querySelectorAll("#corpo [data-p]")) { const eu = +c.dataset.p === perfil; c.setAttribute("aria-pressed", eu); c.style.background = eu ? "#dbe7e0" : "" } refaz() }; for (const b of document.querySelectorAll("#corpo [data-o]")) b.onclick = () => refaz(b.dataset.o);
}

/* ---------- uma lista de códigos: a situação de todos ao mesmo tempo, sem mandar a lista a ninguém ---------- */
async function irLista({ cods, ponto = cods === listaAtual && listaNoPonto }, eu) {
  listaAtual = cods; listaNoPonto = ponto; cena = null; corte = 0; guia(); poeModo("viajando"); falar(`Conferindo ${num(cods.length)} imóveis`, true); globo?.marcar(null); if (globo && modo !== "lista") voar({ ...casa(), torre: .35, ox: (livre()[0] + livre()[2]) / 2 - W / 2, oy: (livre()[1] + livre()[3]) / 2 - H / 2 + 10 }, { ms: 1500 });
  const fora = {}; for (const e of await indices().catch(() => [])) for (const c of e.fora || []) fora[c] = e.uf;
  const grupos = new Map(); for (const c of cods) { const uf = fora[c] || c.slice(0, 2).toLowerCase(), k = uf + c.slice(3, 10); if (!grupos.has(k)) grupos.set(k, { uf, ibge: c.slice(3, 10), itens: [] }); grupos.get(k).itens.push({ codigo: c, r: null }) }
  let falhou = 0; const fila = [...grupos.values()], um = async () => { for (let g; g = fila.shift();) { if (eu()) return; try { const E = NOME_UF[g.uf] && await estado(g.uf), m = E && E.man.municipios.find(x => x.ibge === g.ibge); if (!m) continue; Object.assign(g, { nome: m.nome, lo: m.x, la: m.y }); const c = await creditoDe(E, g.ibge); for (const t of g.itens) t.r = c && C.achar(c, t.codigo) } catch { falhou += g.itens.length } } };
  await Promise.all([um(), um(), um(), um(), um(), um()]); if (eu()) return; const gs = [...grupos.values()], itens = gs.flatMap(g => g.itens.map(t => ({ ...t, g, cor: GRUPO[C.grupo(t.r)] }))), pos = new Map(cods.map((c, i) => [c, i])), n = { brasa: 0, sol: 0, ok: 0, nao: 0 }; for (const t of itens) n[t.cor]++;
  const RGB = { brasa: [.87, .27, .15], sol: [.95, .68, .24], ok: [.2, .66, .46] }; pontosLista = gs.filter(g => g.lo && g.itens.some(t => t.r)).map(g => { const cs = g.itens.map(t => GRUPO[C.grupo(t.r)]), pior = ["brasa", "sol", "ok"].find(k => cs.includes(k)); return { ...g, cor: RGB[pior] || RGB.ok, tam: 15 + 5 * Math.min(4, Math.log2(g.itens.length)) } }); globo?.marcar(pontosLista);
  const alvo = () => { const xs = pontosLista.map(p => p.lo), ys = pontosLista.map(p => p.la); return pontosLista.length ? { ...enquadra([Math.min(...xs) - .8, Math.min(...ys) - .8, Math.max(...xs) + .8, Math.max(...ys) + .8], .78, 1450), inc: 12, torre: .2 } : { ...casa(), torre: .2 } }; ultimoAlvo = alvo;
  const mostra = () => {
    const ordem = { brasa: 0, sol: 1, nao: 2, ok: 3 }; itens.sort((a, b) => ordem[a.cor] - ordem[b.cor] || pos.get(a.codigo) - pos.get(b.codigo)); const lig = { brasa: true, sol: true, ok: true, nao: true };
    abrirFolha("neutro", `<p id="onde">${ponto ? gs.filter(g => g.nome).map(g => `${esc(g.nome)} (${g.uf.toUpperCase()})`).join(" e ") : `${plural(gs.length, "município", "municípios")}. A lista não saiu deste aparelho.`}</p><h2 id="veredito" tabindex="-1">${ponto ? `${num(cods.length)} imóveis\nno mesmo ponto` : n.brasa + n.sol ? `${num(n.brasa + n.sol)} de ${num(cods.length)}\nprecisam de atenção` : "Nada para conferir\nna sua lista"}</h2>${ponto ? `<p id="resumo">Os desenhos destes cadastros se cruzam aqui. Toque em um para ver.</p>` : ""}${falhou ? `<p id="resumo">${plural(falhou, "código não pôde", "códigos não puderam")} ser lido agora. Confira a internet e tente de novo.</p>` : ""}
    ${faixa(n)}${contas(n, true)}<ul class="linhas" id="l-itens"></ul>${opcoesDeBaixar(ponto ? "Os imóveis à mostra, com o desenho. O arquivo é montado neste aparelho." : "Os imóveis à mostra, na ordem da sua lista. O arquivo é montado neste aparelho.")}<p class="nota">São fatos públicos, não uma decisão de crédito.${ponto ? "" : " No mapa, cada ponto é um município da lista."}</p>`);
    const refaz = () => listar($("#l-itens"), itens.filter(t => lig[t.cor]), t => { const [cor, x] = R.curta(t.r); return `<li><button type="button"><i class="${cor}" aria-hidden="true"></i><div><b>${esc(x)}</b><span>${esc(t.g.nome || "Município fora da base")} (${t.g.uf.toUpperCase()}), final ${t.codigo.slice(-6)}</span></div><em></em></button></li>` }, t => t.r && ir({ tipo: "imovel", cod: t.codigo })); refaz();
    for (const b of document.querySelectorAll("#corpo [data-g]")) b.onclick = () => { const g = b.dataset.g; lig[g] = !lig[g]; b.setAttribute("aria-pressed", lig[g]); refaz() };
    ligarBaixar(ponto ? "nossocar-no-ponto" : "nossocar-minha-lista", async diz => { const v = itens.filter(t => lig[t.cor] && t.r).sort((a, b) => pos.get(a.codigo) - pos.get(b.codigo)), por = new Map(), feito = new Map(); for (const t of v) (por.get(t.g) || por.set(t.g, []).get(t.g)).push(t); let k = 0; for (const [g, l] of por) { diz(`Buscando os desenhos: ${++k} de ${plural(por.size, "município", "municípios")}`); const M = await municipio(g.uf, g.ibge), regs = registros(M); for (const t of l) if (regs.has(t.codigo)) feito.set(t, paraArquivo(M, regs.get(t.codigo), t.r)) } return v.map(t => feito.get(t)).filter(Boolean) });
  };
  const chega = () => { if (!eu()) { poeModo("lista", "folha-aberta"); sujo = true } }; mostra(); if (globo) voar(alvo(), { ms: 1700, fim: chega }); else chega();
}

/* ---------- um ponto: que imóvel está aqui? ---------- */
const ondeDe = E => junto("o" + E.uf, () => busca(E.b + "onde.json"));
async function noPonto(x, y) {
  const perto = (await indices()).filter(e => Lugar.perto(e.onde, .1, x, y)), cobre = []; let vizinho = null;
  for (const viz of [0, 1]) {
    for (const { uf } of perto) {
      const E = await estado(uf); for (const k of Lugar.municipios(await ondeDe(E), x, y, viz)) {
        const M = await municipio(uf, E.man.municipios[k].ibge), mapas = M.d[`mapas/${M.m.ibge}.json`] || [];
        M.r.cod.forEach((c, i) => {
          if (M.r.sit[i] === 3 || !mapas[i] || M.r.x[i] == null || Math.abs(M.r.x[i] / 1e5 - x) > 1.5 || Math.abs(M.r.y[i] / 1e5 - y) > 1.5) return; const fino = N.decodificar(mapas[i], 5), m = Lugar.distancia(fino, x, y); let d = Lugar.dentro(fino, x, y); const cod = N.codigo(M.m.ibge, c);
          if (m < 60) { const reg = bloco(M, cod)[1].find(r => r[0] === cod); if (reg?.[8]) d = Lugar.dentro(N.decodificar(reg[8]), x, y) }      // o desenho do mapa é simplificado: perto da divisa, vale o completo
          if (d) cobre.push([M.r.area_m2[i], cod]); else if (!vizinho || m < vizinho[0]) vizinho = [m, cod];
        });
      }
    }
    if (cobre.length || vizinho) break;
  }
  return { cobre: [...new Set(cobre.sort((a, b) => a[0] - b[0]).map(c => c[1]))], vizinho };
}
let pontos = 0;
async function irPonto([x, y], aqui) {
  const diz = t => $("#recado").textContent = t, eu = ++pontos; diz(aqui ? "Procurando o imóvel onde você está…" : "Procurando neste ponto…");
  try {
    const { cobre, vizinho } = await noPonto(x, y); if (eu !== pontos || modo !== "casa" && modo !== "abrindo") return; if (cobre.length) return ir(cobre.length > 1 ? { tipo: "lista", cods: cobre, ponto: true } : { tipo: "imovel", cod: cobre[0] });
    diz("Nenhum imóvel do CAR cobre este ponto. "); if (vizinho) { const b = document.createElement("button"); b.type = "button"; b.className = "link"; b.textContent = `Ver o mais próximo, a ${vizinho[0] < 1000 ? plural(Math.max(1, vizinho[0]), "metro", "metros") : (vizinho[0] / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " km"}`; b.onclick = () => ir({ tipo: "imovel", cod: vizinho[1] }); $("#recado").append(b) }
  } catch (e) { console.error(e); if (eu === pontos) diz("Não deu para procurar agora. Confira a internet e tente de novo.") }
}
$("#aqui").addEventListener("click", () => {
  const diz = t => $("#recado").textContent = t; if (!navigator.geolocation) return diz("Este aparelho não informa a localização."); diz("Esperando a sua localização…");
  navigator.geolocation.getCurrentPosition(p => irPonto([p.coords.longitude, p.coords.latitude], true), e => diz(e.code === 1 ? "Você não liberou a localização. Dá para escrever a coordenada ou o município." : "O aparelho não conseguiu achar a sua localização. Tente de novo ao ar livre."), { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
});

/* ---------- a caixa de busca ---------- */
const cod = $("#cod"), opcoes = $("#opcoes"); let lugares = null, escolha = -1, postas = [];
const todos = async () => lugares ??= (await indices()).flatMap(e => [{ tipo: "estado", uf: e.uf, nome: NOME_UF[e.uf], q: Pergunta.limpa(NOME_UF[e.uf]), n: e.total }, ...e.nomes.map((n, i) => ({ tipo: "municipio", uf: e.uf, ibge: String(e.ibges[i]), nome: n, q: Pergunta.limpa(n) }))]).filter(l => l.tipo === "estado" || N.codigo(l.ibge, "").slice(0, 2).toLowerCase() === l.uf);
/* "santarem pa", "Santarém, PA" e "Santarém" procuram o mesmo lugar */
function achar(l, t) { let q = Pergunta.limpa(t).replace(/[.,-]+/g, " ").replace(/\s+/g, " ").trim(); const m = /^(.+?) ([a-z]{2})$/.exec(q), uf = m && NOME_UF[m[2]] ? m[2] : null; if (!q) return []; const nota = (x, p, u) => (u && x.uf !== u ? 0 : x.q === p ? 4 : x.q.startsWith(p) ? 3 : x.q.includes(" " + p) ? 2 : 0) + (x.tipo === "estado" ? .5 : 0); const junta = l.map(x => [Math.max(nota(x, q) , uf ? nota(x, m[1], uf) : 0), x]).filter(x => x[0] >= 1); if (/^[a-z]{2}$/.test(q) && NOME_UF[q]) junta.push([5, l.find(x => x.tipo === "estado" && x.uf === q)]); return junta.sort((a, b) => b[0] - a[0] || a[1].nome.length - b[1].nome.length || a[1].nome.localeCompare(b[1].nome, "pt")).map(x => ({ ...x[1], nota: x[0] })) }
const distancia = (a, b, max = 2) => { if (Math.abs(a.length - b.length) > max) return 9; let p = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const q = [i]; let m = i; for (let j = 1; j <= b.length; j++) { q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); m = Math.min(m, q[j]) } if (m > max) return 9; p = q } return p[b.length] };
function fecharOpcoes() { opcoes.hidden = true; escolha = -1; cod.setAttribute("aria-expanded", false); cod.removeAttribute("aria-activedescendant") }
function mostrarOpcoes(l) { postas = l.slice(0, 6); escolha = -1; if (!postas.length) { fecharOpcoes(); return } opcoes.innerHTML = postas.map((x, i) => `<li role="option" id="op${i}" aria-selected="false"><b style="font-weight:600">${esc(x.nome)}</b><span>${x.tipo === "estado" ? "Estado" : NOME_UF[x.uf]}</span></li>`).join(""); opcoes.hidden = false; cod.setAttribute("aria-expanded", true); [...opcoes.children].forEach((li, i) => { li.onpointerdown = e => e.preventDefault(); li.onclick = () => irLugar(postas[i]) }) }
const irLugar = x => ir(x.tipo === "estado" ? { tipo: "estado", uf: x.uf } : { tipo: "municipio", uf: x.uf, ibge: x.ibge });
let digitou = 0; cod.addEventListener("input", async () => { $("#recado").textContent = ""; const t = cod.value, eu = ++digitou; if (Pergunta.limpa(t).length < 2 || /\d{4}|\d[.,]\d/.test(t)) { fecharOpcoes(); return } try { const l = achar(await todos(), t); if (eu === digitou) mostrarOpcoes(l) } catch { } });
cod.addEventListener("focus", () => indices().catch(() => { })); cod.addEventListener("blur", () => setTimeout(fecharOpcoes, 120));
/* colar uma coluna de planilha: a caixa junta as linhas, e os códigos continuam inteiros */
cod.addEventListener("paste", e => { const t = e.clipboardData?.getData("text") || "", l = N.lerLista(t); if (l.length > 1) { e.preventDefault(); cod.value = plural(l.length, "código", "códigos"); ir({ tipo: "lista", cods: l }) } });
cod.addEventListener("keydown", e => { if (opcoes.hidden) return; const d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d) { e.preventDefault(); escolha = (escolha + d + postas.length) % postas.length; [...opcoes.children].forEach((li, i) => li.setAttribute("aria-selected", i === escolha)); cod.setAttribute("aria-activedescendant", "op" + escolha) } else if (e.key === "Escape") { e.stopPropagation(); fecharOpcoes() } });
$("#busca").addEventListener("submit", e => { e.preventDefault(); if (escolha >= 0) { irLugar(postas[escolha]); return } procurar(cod.value) });
async function procurar(t) {
  const diz = x => $("#recado").textContent = x, l = N.lerLista(t); if (l.length) return ir(l.length > 1 ? { tipo: "lista", cods: l } : { tipo: "imovel", cod: l[0] });
  const ponto = Lugar.entender(t); if (ponto) return irPonto(ponto); const numero = Lugar.numero(t); if (numero) return diz(numero);
  if (!t.trim()) return diz("Cole o código do CAR, escreva um município ou uma coordenada."); if (/^\s*[a-z]{2}-?\d{4,}/i.test(t) || /[0-9a-f]{12}/i.test(t.replace(/[.\s-]/g, ""))) return diz("Este código parece incompleto. Ele tem 2 letras, 7 números e mais 32 letras e números, e está no recibo do CAR.");
  diz("Procurando…"); let L; try { L = await todos() } catch { return diz("Os lugares não carregaram. Confira a internet e tente de novo.") }
  /* um lugar escrito sozinho; depois uma frase com lugar e filtro, que o painel sabe responder; por fim, um nome com erro de digitação */
  const a = achar(L, t), certos = a.filter(x => x.nota >= 4), ms = certos.filter(x => x.tipo === "municipio"); if (certos.length === 1 || certos[0]?.nota >= 4.5 && ms.length === 0) return irLugar(certos[0]); if (certos.length > 1) { mostrarOpcoes(certos); return diz(`Há ${certos.length} lugares com esse nome. Escolha um.`) }
  if (!a.length && Lugar.fazenda(Pergunta.limpa(t))) return diz("Não dá para procurar pelo nome da propriedade: o CAR público não mostra. Use o código que está no recibo do CAR, ou escreva só o município e toque no imóvel no mapa.");
  const f = " " + Pergunta.limpa(t).replace(/[.,]+(?=\s|$)/g, " ").replace(/\s+/g, " ") + " ", dentro = L.filter(x => f.includes(` ${x.q} `) && !(x.uf === "pa" && x.tipo === "estado" && !/\b(em|no|do) para\b/.test(f))), maior = Math.max(0, ...dentro.map(x => x.q.length)), uf = Object.keys(NOME_UF).find(u => new RegExp(`[\\s(]${u}[)\\s]*$`).test(f) && !["se", "to"].includes(u)); let b = dentro.filter(x => x.q.length === maior); if (uf && b.some(x => x.uf === uf)) b = b.filter(x => x.uf === uf);
  if (b.length) {
    const est = dentro.filter(x => x.tipo === "estado"); if (b.length > 1 && est.length) b = b.filter(x => est.some(y => y.uf === x.uf)) .concat(b.filter(x => x.tipo === "estado")).filter((x, i, z) => z.indexOf(x) === i); if (b.length > 1 && b.some(x => x.tipo === "estado") && !/munic/.test(f)) b = b.filter(x => x.tipo === "estado");
    if (b.length > 1) { mostrarOpcoes(b); return diz(`Há ${b.length} municípios com esse nome. Escolha um.`) } const x = b[0], q = Pergunta.entender(t, x.tipo === "municipio" ? [{ nome: x.nome, ibge: x.ibge }] : []); if (q.sit.length || q.porte.length || q.tipo || q.min != null || q.max != null || q.alerta || q.mudou || q.ordem) { location.href = `painel.html?uf=${x.uf}&q=${encodeURIComponent(t)}`; return } return irLugar(x);
  }
  if (a.length) { if (a.length === 1) return irLugar(a[0]); mostrarOpcoes(a); return diz("Escolha o lugar.") }
  const q = Pergunta.limpa(t), quase = L.map(x => [distancia(q, x.q), x]).filter(x => x[0] <= 2).sort((x, y) => x[0] - y[0]); if (quase.length) { mostrarOpcoes(quase.map(x => x[1])); return diz("Você quis dizer:") }
  diz("Não achei um lugar com esse nome. Escreva o município e a sigla do estado, como Santarém PA. Pelo nome do dono ou da fazenda não dá para procurar: o CAR público não mostra.");
}

/* ---------- exemplos, ferramentas e planilha ---------- */
const EX = { embargo: { tipo: "imovel", cod: "MT-5106190-A7AD02098C9F4A97970E91C68D173DBA" }, derrubada: { tipo: "imovel", cod: "BA-2928901-7F6754275A5D4B478183B1C6A3E87C3F" }, limpo: { tipo: "imovel", cod: "ES-3204005-F1706C76EE6C4EC2A1EC4BC26ACB0B5F" }, municipio: { tipo: "municipio", uf: "mt", ibge: "5106190" } };
for (const b of document.querySelectorAll("[data-ex]")) b.addEventListener("click", async () => {
  const e = EX[b.dataset.ex]; if (e) return ir(e); b.disabled = true; try { const l = (await Promise.all(["pa", "ba", "mt", "mg", "sc", "ma", "rs"].map(u => estado(u).then(E => (E.cred?.exemplos || []).filter((_, i) => i % 6 === 1).slice(0, 4), () => [])))).flat(); if (l.length) await ir({ tipo: "lista", cods: l }); else $("#recado").textContent = "O exemplo não carregou. Confira a internet e tente de novo." } finally { b.disabled = false }
});
const menu = $("#menu"), sel = $("#menu-uf"); let ufMenu = "sc"; try { ufMenu = localStorage.getItem("nossocar-uf") || ufMenu } catch { }
sel.innerHTML = Object.entries(NOME_UF).sort((a, b) => a[1].localeCompare(b[1], "pt")).map(([u, n]) => `<option value="${u}">${n}</option>`).join("");
const ligarMenu = () => { for (const a of menu.querySelectorAll("[data-uf]")) a.href = `painel.html?uf=${sel.value}${a.dataset.uf}` }; sel.value = NOME_UF[ufMenu] ? ufMenu : "sc"; ligarMenu(); sel.addEventListener("change", () => { ligarMenu(); try { localStorage.setItem("nossocar-uf", sel.value) } catch { } });
$("#abre-menu").addEventListener("click", () => menu.showModal()); menu.querySelector(".fecha").addEventListener("click", () => menu.close()); menu.addEventListener("click", e => { if (e.target === menu) menu.close() });
$("#menu-conferir").addEventListener("click", e => { e.preventDefault(); $("#comprovante").click() }); $("#comprovante").addEventListener("change", async e => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; menu.close(); const pdf = await f.slice(0, 4).text() === "%PDF"; if (pdf) await carrega("relatorio.js").catch(() => { }); ir({ tipo: "comprovante", texto: pdf ? await Relatorio.prova(new Uint8Array(await f.arrayBuffer())).catch(() => null) || "" : await f.text() }) });
$("#menu-lista").addEventListener("click", e => { e.preventDefault(); $("#planilha").click() }); $("#planilha").addEventListener("change", async e => { const f = e.target.files[0]; e.target.value = ""; if (!f) return; const l = N.lerLista(await f.text()); menu.close(); if (l.length) ir({ tipo: "lista", cods: l }); else $("#recado").textContent = "Não encontrei nenhum código do CAR nesse arquivo." });

/* ---------- começo ---------- */
function acender(t) { if (!globo) return; globo.u.luz.value = t; let a = 0, b = luzes.length; while (a < b) { const m = a + b >> 1; luzes[m].t <= t ? a = m + 1 : b = m } $("#n").textContent = num(t >= 1.05 ? LUZ.total : a ? soma[a - 1] : 0) }
function semMapa() { globo = null; corpo.classList.add("sem3d", "contando"); if (LUZ) $("#n").textContent = num(LUZ.total); if (modo === "abrindo" || modo === "casa") { modo = "casa"; anima = null; op = 0 } else op = cena ? 1 : 0; sujo = true }
const script = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => no(Error(src)); document.head.append(s) });
/* O globo vem depois da página: a busca já responde enquanto ele é baixado. Quem abre o link de um imóvel só o baixa se voltar ao começo. */
let vindo = null; const trazGlobo = () => vindo ??= (async () => {
  const foto = largo ? "img/brasil.webp" : "img/brasil-m.webp"; for (const f of ["img/terra.webp", foto]) new Image().src = f;
  try {
    const [L, linhas] = await Promise.all([busca("luzes.json"), busca("contorno.json"), corpo.dataset.depois.split(" ").reduce((p, s) => p.then(() => script(s)), Promise.resolve())]); LUZ = L; if (L.lido) { $("#fresco").textContent = `Cadastro do Sicar lido ${N.quando(L.lido)}.` } for (let i = 0; i < L.cel.length; i += 4) { const [a, b, n, m] = L.cel.slice(i, i + 4); luzes.push({ a, b, n, m, uf: Object.keys(NOME_UF).indexOf(L.nomes[m].slice(-2).toLowerCase()), lo: (a + .5) * L.passo, la: (b + .5) * L.passo }) }
    /* acendem do litoral para dentro; o contador anda junto */
    luzes.forEach((l, i) => { const s = Math.sin(i * 127.1) * 43758.5453; l.t = lim((-34.5 - l.lo) / 39.5) * .74 + (s - Math.floor(s)) * .26 }); luzes.sort((a, b) => a.t - b.t); luzes.reduce((s, l, i) => soma[i] = s + l.n, 0); luzes.forEach((l, i) => celula.set(`${l.a},${l.b}`, i));
    await new Promise((ok, no) => { try { const prazo = setTimeout(() => no(Error("o mapa demorou")), 20000); globo = Globo.montar(mundo, luzes, linhas, { pronto: () => { clearTimeout(prazo); ok() }, perdeu: () => { no(Error("sem mapa")); semMapa() } }, foto) } catch (e) { no(e) } });
    medir(); mundo.classList.add("aceso"); if (modo !== "abrindo") { acender(1.1); corpo.classList.add("contando"); if (modo === "lista") globo.marcar(pontosLista) }
  } catch (e) { console.warn("sem o globo:", e); semMapa(); medir() }
})();
async function comecar() {
  const destino = ler(); pilha = [destino]; medir(); ligar();
  if (destino.tipo !== "casa") { modo = "casa"; Object.assign(v, casa()); if (destino.tipo === "estado") await trazGlobo(); return ir(destino, false) }
  await trazGlobo(); if (!globo || modo !== "abrindo") return;
  const c = casa(), de = { lo: 26, la: 4, mpp: c.mpp * 1.9, inc: 8, ox: c.ox * .7, oy: c.oy * .7 };
  animar(6200, t => { const k = freia(lim(t / .62)); for (const q in de) v[q] = mist(de[q], casa()[q], k); amanhece = suave(.22, .55, t); acender(lim((t - .34) / .62) * 1.1); if (t > .36) corpo.classList.add("contando") }, () => { if (modo === "abrindo") modo = "casa"; inicio = performance.now(); indices().catch(() => { }) });
}
/* quem não quer esperar a abertura */
function pula() { if (modo !== "abrindo") return; anima = null; modo = "casa"; Object.assign(v, casa()); if (globo) { acender(1.1); corpo.classList.add("contando") } inicio = performance.now() }
addEventListener("resize", medir); comecar();
if ("serviceWorker" in navigator && self === top && location.protocol === "https:") setTimeout(() => navigator.serviceWorker.register("sw.js").catch(() => { }), largo ? 4000 : 12000);      // guarda tudo para usar sem internet, sem disputar a primeira abertura
window.nossoCAR = { ir, v, get modo() { return modo }, get cena() { return cena }, get op() { return op }, terminar() { if (anima) anima.t = 1 } };
}
