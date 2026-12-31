"use strict";
{
const $ = i => document.getElementById(i), N = Nucleo;
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const nf = (v, d = 0) => v.toLocaleString("pt-BR", { maximumFractionDigits: d });
const ha = m2 => { const h = m2 / 1e4; return nf(h, h < 10 ? 2 : h < 100 ? 1 : 0) + " ha" };
const troca = (t, a, b) => t === "area" && ha(a) === ha(b) ? `${nf(a)} m² → ${nf(b)} m²` : `${val(t, a)} → ${val(t, b)}`;
const dia = d => d ? d.split("-").reverse().join("/") : "não informada";
const kb = b => b < 1e6 ? nf(b / 1e3, b < 1e4 ? 1 : 0) + " KB" : nf(b / 1e6, 1) + " MB";
const n6 = n => String(n).padStart(6, "0"), h3 = n => n.toString(16).padStart(3, "0"), espera = ms => new Promise(r => setTimeout(r, ms));
const REGRA = { R1: ["Município não confere", "O município informado é diferente do município do código do imóvel, ou o desenho cai longe dos outros imóveis do município."], R2: ["Código repetido na fonte", "O mesmo código veio mais de uma vez. Publicamos a versão mais recente."], R3: ["Área não bate com o desenho", "A área declarada difere mais de 10% da área calculada pelo desenho."], R4: ["Desenho ausente ou inválido", "O contorno não foi enviado, está aberto, se cruza ou cai fora do Brasil."], R5: ["Data estranha", "Falta a data de cadastro, ela está no futuro ou é anterior à criação do CAR (2012)."], R6: ["O tamanho informado parece errado", "O número de módulos fiscais não combina com a área e o município."], R7: ["Sobreposição grande", "Metade ou mais deste imóvel cai dentro de outros imóveis particulares cadastrados."] };
const REGRAS = Object.keys(REGRA), FAIXAS = ["Menos de 1 ano", "1 a 2 anos", "2 a 5 anos", "5 a 10 anos", "10 anos ou mais"];
const EVENTO = { novo: "Cadastro novo", saiu: "Saiu da base", cancelado: "Cancelado, fora da base", situacao: "Mudou a situação", area: "Mudou a área", desenho: "Mudou o desenho", condicao: "Andou na análise" };
const FRASE = { AT: "O cadastro vale e segue o caminho normal da análise.", PE: "Há algo a corrigir ou explicar ao órgão ambiental do estado.", SU: "O cadastro parou de valer até o problema ser resolvido com o órgão ambiental.", CA: "Este cadastro foi cancelado e não vale mais." };
const RESULTADO = { publicada: "Publicada", bloqueada: "Bloqueada pelo disjuntor", fonte_indisponivel: "Fonte fora do ar", sem_mudanca: "Sem mudança" };
const ABAS = ["mapa", "credito", "carteira", "amostra", "mudancas", "auditoria", "guia"];
const vazio = () => ({ municipio: null, sit: [], porte: [], tipo: null, min: null, max: null, alerta: null, mudou: false, codigo: null, ordem: null, ignorado: [] });
const val = (t, v) => v == null ? "" : t === "situacao" ? N.NOME_SIT[v] : typeof v === "number" ? ha(v) : v;
const cor = k => getComputedStyle(document.documentElement).getPropertyValue("--" + k).trim(), rgb = k => { const h = cor(k); return [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16) / 255) };

let atual, man, manTxt, diario = [], linhas = [], q = vazio(), res = null, mostrar = 30, M = null, aba = "mapa";
const cache = new Map(), mudancas = {}; let baixado = 0;
/* Hospedagem com limite de arquivos: os mesmos blocos vêm juntos, um pacote por município (ver nossocar/empacotar.py). */
const marca = document.querySelector("meta[name=nossocar-pacotes]"), UF = /^[a-z]{2}$/.test(new URLSearchParams(location.search).get("uf") || "") ? new URLSearchParams(location.search).get("uf") : null, REGIOES = { norte: "ac am ap pa ro rr to", nordeste: "al ce ma pb pe pi rn se", bahia: "ba", "centro-oeste": "df go ms mt", sudeste: "es mg rj sp", sul: "pr rs sc" };
const BR = !UF && !!document.querySelector("meta[name=nossocar-brasil]"), regiaoDe = u => `../../dados-${Object.keys(REGIOES).find(r => REGIOES[r].split(" ").includes(u))}/`, BASE = UF ? regiaoDe(UF) + UF + "/" : (marca?.content || "v1") + "/", EMPACOTADO = !!(UF || marca), GZ = UF ? ".gz" : "", pacotes = new Map(); let lotes = marca?.dataset.lotes?.split(" ");
function pega(p, como = "json", amplo) {
  const x = EMPACOTADO && man && /^(?:imoveis|municipios|mapas|historico|contornos|cruzamentos)\/(\d{7})/.exec(p); if (!x) return baixa(p, como);
  const i = man.municipios.findIndex(m => m.ibge === x[1]), l = `l/${lotes[i]}.json${GZ}`, d = `d/${i}.json${GZ}`, n = !pacotes.has(d) && /^[mh][ui]/.test(p) && (amplo || pacotes.has(l)) ? l : d;
  if (!pacotes.has(n)) pacotes.set(n, baixa(n).then(o => (cache.delete(n), o)).catch(e => { pacotes.delete(n); throw e }));
  return pacotes.get(n).then(o => o[p]);
}
/* Guarda em memória, tenta de novo se a rede falhar e soma os bytes trafegados. */
function baixa(p, como = "json") {
  if (!cache.has(p)) cache.set(p, (async () => {
    for (let t = 0; ; t++) try {
      const r = await fetch(BASE + p); if (!r.ok) throw Error(`${p}: ${r.status}`);
      const x = p.endsWith(".gz") ? await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text() : await r.text(), e = performance.getEntriesByName(r.url).at(-1); baixado += e?.encodedBodySize || new Blob([x]).size; return x;
    } catch (e) { if (t >= 2 || /: 4\d\d$/.test(e.message)) throw e; await espera(400 * 2 ** t) }
  })().catch(e => { cache.delete(p); throw e }));
  return cache.get(p).then(t => como === "txt" ? t : JSON.parse(t));
}
const NOME_UF = { ac: "Acre", al: "Alagoas", am: "Amazonas", ap: "Amapá", ba: "Bahia", ce: "Ceará", df: "Distrito Federal", es: "Espírito Santo", go: "Goiás", ma: "Maranhão", mg: "Minas Gerais", ms: "Mato Grosso do Sul", mt: "Mato Grosso", pa: "Pará", pb: "Paraíba", pe: "Pernambuco", pi: "Piauí", pr: "Paraná", rj: "Rio de Janeiro", rn: "Rio Grande do Norte", ro: "Rondônia", rr: "Roraima", rs: "Rio Grande do Sul", sc: "Santa Catarina", se: "Sergipe", sp: "São Paulo", to: "Tocantins" };
const lugar = () => man.recorte ? `${man.municipios.length} municípios de ${NOME_UF[man.uf.toLowerCase()]}` : NOME_UF[man.uf.toLowerCase()];
const noLugar = () => { const u = man.uf.toLowerCase(); return (man.recorte ? "em " : "ba pb".includes(u) ? "na " : "ac am ap ce df es ma pa pi pr rj rn rs to".includes(u) ? "no " : "em ") + lugar() };
/* Alertas que valem de um registro, e o tamanho em palavras: em assentamento os módulos são a média por família. */
const media = r => N.porFamilia(r[2], r[6], r[7], mun(r[0].slice(3, 10))?.mf_ha), alertasDe = r => r[10] ? r[10].split(" ").filter(a => a !== "R6" || !media(r)) : [];
const naLista = (r, i) => { const t = r.tipos[r.tipo[i]], f = N.porFamilia(t, r.area_m2[i], r.mod_e4[i], mun(r.ibge)?.mf_ha); return { mascara: f ? r.alertas[i] & ~(1 << REGRAS.indexOf("R6")) : r.alertas[i], nome: f ? N.TIPOS[t] : N.PORTES[N.porte(r.mod_e4[i])] } };
const siglaDe = ibge => N.codigo(ibge, "").slice(0, 2);
const mun = i => man.municipios.find(m => m.ibge === i);
async function copiar(t, b) { const v = b.textContent; try { await navigator.clipboard.writeText(t); b.textContent = "Copiado" } catch { b.textContent = "Não foi possível copiar" } setTimeout(() => b.textContent = v, 1800) }

/* ---------- consulta ---------- */
function descreve(q) {
  const p = [];
  if (q.sit.length) p.push(q.sit.map(s => N.NOME_SIT[s].toLowerCase() + "s").join(" ou "));
  if (q.porte.length) p.push(q.porte.length === 2 && q.porte[0] === 0 && q.porte[1] === 1 ? "de até 4 módulos fiscais" : "de porte " + q.porte.map(x => N.PORTES[x].toLowerCase()).join(" ou "));
  if (q.tipo) p.push("do tipo " + N.TIPOS[q.tipo].toLowerCase());
  if (q.min != null && q.max != null) p.push(`entre ${ha(q.min)} e ${ha(q.max)}`); else if (q.min != null) p.push("acima de " + ha(q.min)); else if (q.max != null) p.push("até " + ha(q.max));
  if (q.alerta) p.push(q.alerta === "*" ? "com algum alerta" : `com alerta de ${REGRA[q.alerta][0].toLowerCase()}`);
  if (q.mudou) p.push("que mudaram na última publicação");
  return p.join(" ");
}
let rodada = 0, voouPara = null;
async function consultar() {
  const eu = ++rodada, antes = baixado; mostrar = 30; pararTempo();
  if (q.codigo) { const c = q.codigo; q.codigo = null; q.municipio = mun(c.slice(3, 10)) ? c.slice(3, 10) : null; abrir(c) }
  sincroniza(); $("titulo").textContent = "Buscando…";
  if (M && voouPara !== q.municipio) { voouPara = q.municipio; M.voar(q.municipio); if (q.municipio) detalhar(q.municipio) }
  try {
    let itens = null, porMun; const alvos = q.municipio ? [mun(q.municipio)] : man.municipios;
    if (!q.municipio && N.soManifesto(q) && !q.ordem) porMun = alvos.map(m => ({ m, n: N.contaMatriz(m, q) }));
    else {
      const mud = q.mudou ? (await pega(`mudancas/${n6(man.publicacao)}.json`)).municipios : null;
      const cand = alvos.filter(m => (q.min == null || m.area_max >= q.min) && (!q.alerta || m.com_alerta) && (!mud || mud[m.ibge]) && N.contaMatriz(m, q));
      itens = []; let feitos = 0; const fila = [...cand];
      await Promise.all(Array.from({ length: 6 }, async () => { for (let m; m = fila.shift();) {
        const amplo = cand.length > 8, [r, h] = await Promise.all([pega(`municipios/${m.ibge}.json`, "json", amplo), q.mudou ? pega(`historico/${m.ibge}.json`, "json", amplo) : null]), s = h && new Set(h.filter(e => e[0] === man.publicacao).map(e => e[1].slice(11)));
        for (const i of N.filtrar(r, q, REGRAS, s)) if (!q.alerta || naLista(r, i).mascara & (q.alerta === "*" ? -1 : 1 << REGRAS.indexOf(q.alerta))) itens.push([r, i]);
        if (cand.length > 6 && eu === rodada) $("titulo").textContent = `Lendo ${++feitos} de ${cand.length} municípios…`;
      } }));
      itens.sort((a, b) => (b[0].area_m2[b[1]] - a[0].area_m2[a[1]]) * (q.ordem === "menor" ? -1 : 1) || (a[0].cod[a[1]] < b[0].cod[b[1]] ? -1 : 1));
      const c = {}; for (const [r] of itens) c[r.ibge] = (c[r.ibge] || 0) + 1; porMun = man.municipios.map(m => ({ m, n: c[m.ibge] || 0 }));
    }
    if (eu !== rodada) return;
    res = { itens, porMun, total: porMun.reduce((s, x) => s + x.n, 0), gasto: baixado - antes }; pintar(); destacar();
  } catch (e) { if (eu !== rodada) return; $("titulo").textContent = "Não foi possível buscar"; $("detalhe").textContent = navigator.onLine === false ? "Você está sem internet e estes dados ainda não foram vistos neste aparelho." : "Verifique a conexão e tente de novo."; $("lista").innerHTML = $("acoes").innerHTML = "" }
}
let pan = null, detalhado = null;
/* Troca os desenhos do município aberto pela lista completa, se o mapa do estado só trouxe os maiores. */
async function detalhar(ibge) {
  const m = mun(ibge); if (!M || detalhado === ibge || !pan[ibge] || pan[ibge].length >= m.n * .94) return;
  try {
    const [r, d, h] = await Promise.all([pega(`municipios/${ibge}.json`), pega(`mapas/${ibge}.json`), pega(`historico/${ibge}.json`)]); if (q.municipio !== ibge || !M) return;
    const hoje = Math.round((Date.parse(man.data) - Date.UTC(2012, 0, 1)) / 864e5), mk = new Map(); for (const e of h) { const b = man.publicacao - e[0], c = e[1].slice(11); if (b < 30) mk.set(c, mk.get(c) | 1 << b) }
    M.detalhar(ibge, d.map((t, i) => { const fila = /^aguardando an/i.test(r.condicoes[r.cond[i]] || "") && r.sit[i] !== 3; return [t, r.sit[i] + 4 * N.porte(r.mod_e4[i]), !fila ? -1 : r.criado[i] == null ? 0 : Math.max(0, Math.floor((hoje - r.criado[i]) * 10 / 365)), mk.get(r.cod[i]) || 0, i, 5] }).filter(x => x[0])); detalhado = ibge; destacar();
  } catch { /* sem rede: fica o desenho do estado */ }
}
function destacar() {
  if (!M || !res) return; const livre = !descreve(q);
  if (res.itens) { const s = new Map(); for (const [r, i] of res.itens) (s.get(r.ibge) || s.set(r.ibge, new Set()).get(r.ibge)).add(i); M.marcar(livre && !q.municipio ? null : o => s.get(o.m.ibge)?.has(o.i) || false) }
  else M.marcar(livre ? null : o => (!q.sit.length || q.sit.includes(N.SIT[o.s])) && (!q.porte.length || q.porte.includes(o.porte)));
}
function pintar() {
  const { itens, porMun, total } = res, d = descreve(q), perdido = q.ignorado.length && !d && !q.municipio && !q.ordem, onde = q.municipio ? " em " + mun(q.municipio).nome : " " + noLugar(), junta = s => s.replace(/\s+/g, " ");
  $("titulo").textContent = perdido ? "Não entendi a pergunta" : junta(total ? `${nf(total)} ${total === 1 ? "imóvel" : "imóveis"} ${d}${onde}` : `Nenhum imóvel ${d}${onde}`);
  $("detalhe").textContent = perdido ? "Tente dizer a situação, o tamanho em hectares ou o município. Por enquanto, a lista mostra o estado inteiro." : itens ? (total ? `Somam ${ha(itens.reduce((s, [r, i]) => s + r.area_m2[i], 0))} de área declarada.` : "Tente tirar um dos filtros abaixo.") : "Toque em um município para entrar.";
  const chips = []; if (q.municipio) chips.push(["municipio", null, mun(q.municipio).nome]); if (q.sit.length) chips.push(["sit", [], q.sit.map(s => N.NOME_SIT[s]).join(" ou ")]); if (q.porte.length) chips.push(["porte", [], q.porte.map(p => N.PORTES[p]).join(" ou ")]); if (q.tipo) chips.push(["tipo", null, N.TIPOS[q.tipo]]); if (q.min != null) chips.push(["min", null, "a partir de " + ha(q.min)]); if (q.max != null) chips.push(["max", null, "até " + ha(q.max)]); if (q.alerta) chips.push(["alerta", null, q.alerta === "*" ? "Com alerta" : REGRA[q.alerta][0]]); if (q.mudou) chips.push(["mudou", false, "Mudou agora"]);
  $("entendi").innerHTML = chips.map(([k, , t]) => `<button class="chip" data-k="${k}" aria-label="Tirar filtro ${esc(t)}">${esc(t)} ×</button>`).join("") + (q.ignorado.length ? `<span class="sub">Não usei: ${esc(q.ignorado.join(", "))}</span>` : "");
  for (const b of $("entendi").querySelectorAll("button")) b.onclick = () => { const c = chips.find(x => x[0] === b.dataset.k); q[c[0]] = c[1]; q.ignorado = []; consultar() };
  /* números grandes: do estado ou do município aberto */
  const ms = q.municipio ? [mun(q.municipio)] : man.municipios, soma = f => ms.reduce((s, m) => s + f(m), 0), n = soma(m => m.n), fila = soma(m => m.fila.reduce((a, b) => a + b, 0));
  mostraEtapas(); $("k-onde").textContent = d ? `Para comparar, ${q.municipio ? mun(q.municipio).nome : lugar()} no total:` : ""; $("kpis").innerHTML = [[nf(fila / n * 100) + "%", "esperam análise"], [nf(soma(m => m.fila[3] + m.fila[4])), "esperam há 5 anos ou mais"], [(h => h < 1e6 ? nf(h) + " ha" : nf(h / 1e6, 1) + " mi ha")(soma(m => m.area_m2) / 1e4), "de área declarada"], [nf(soma(m => m.com_alerta)), "com algum alerta"]].map(k => `<div><b class="num">${k[0]}</b><span>${k[1]}</span></div>`).join("");
  if (itens) {
    $("lista").innerHTML = itens.slice(0, mostrar).map(([r, i], k) => { const s = N.SIT[r.sit[i]], f = naLista(r, i), na = f.mascara.toString(2).replace(/0/g, "").length; return `<li><button class="linha" data-k="${k}"><b class="num">${ha(r.area_m2[i])}</b><span><i style="background:var(--${s})"></i>${N.NOME_SIT[s]} · ${f.nome}<br><span class="sub">${q.municipio ? "" : esc(r.nome) + " · "}final ${r.cod[i].slice(-6)}</span></span><em>${na ? na + (na > 1 ? " alertas" : " alerta") : ""}</em></button></li>` }).join("");
    for (const b of $("lista").querySelectorAll("button")) b.onclick = () => { const [r, i] = itens[b.dataset.k]; abrir(N.codigo(r.ibge, r.cod[i])) };
  } else {
    $("lista").innerHTML = porMun.filter(x => x.n).sort((a, b) => b.n - a.n).slice(0, mostrar === 30 ? 8 : 999).map(({ m, n }) => `<li><button class="linha" style="grid-template-columns:3.6em 1fr auto" data-i="${m.ibge}"><b class="num">${nf(n)}</b><span>${esc(m.nome)}</span><span class="sub">${ha(m.area_m2)}</span></button></li>`).join("");
    for (const b of $("lista").querySelectorAll("button")) b.onclick = () => { q.municipio = b.dataset.i; consultar(); topo() };
  }
  const a = $("acoes"); a.innerHTML = ""; const botao = (t, f) => { const b = document.createElement("button"); b.textContent = t; b.onclick = () => f(b); a.append(b) };
  if (itens ? itens.length > mostrar : mostrar === 30 && porMun.filter(x => x.n).length > 8) botao("Mostrar mais", () => { mostrar += 60; pintar() });
  if (total && !perdido) botao("Sortear amostra daqui", () => { qa = { ...vazio(), ...structuredClone(q), ignorado: [] }; location.hash = "amostra"; sincronizaAmostra(); sortear() });
  if (itens?.length) { botao("Copiar em CSV", b => copiar(csv(), b)); if (self === top) for (const [k, t] of [["gpkg", "Baixar GeoPackage"], ["shp", "Shapefile"], ["kml", "KML"], ["geojson", "GeoJSON"], ["csv", "Planilha"]]) botao(t, () => baixarMapa(k, itens)) }
  $("custo").textContent = (res.gasto ? `Esta consulta baixou ${kb(res.gasto)}.` : "Esta consulta não precisou baixar nada novo.") + ` A base publicada inteira tem ${kb(man.arquivos.bytes)}.`;
  $("b-estado").hidden = !q.municipio;
}
const topo = () => $("rolagem").scrollTop = 0;
/* O resultado filtrado, com desenho e cruzamentos, montado no aparelho (ver formatos.js). Um pacote por município: por isso o limite. */
async function baixarMapa(tipo, itens) {
  const por = new Map(), c = $("custo"); for (const [r, i] of itens) por.has(r.ibge) ? por.get(r.ibge).push([r, i]) : por.set(r.ibge, [[r, i]]);
  if (itens.length > 40000 || por.size > 60) { c.textContent = `São ${nf(itens.length)} imóveis em ${nf(por.size)} municípios. Um arquivo leva até 40 mil imóveis de até 60 municípios: filtre um pouco mais.`; return }
  const bs = [...$("acoes").querySelectorAll("button")], pubs = N.recentes(linhas.map(l => l.trim()).join("\n"), man.data).pubs, feitos = [], uf = man.uf.toLowerCase(); let n = 0; bs.forEach(b => b.disabled = true);
  try {
    for (const [ibge, l] of por) {
      c.textContent = `Buscando os desenhos: ${++n} de ${nf(por.size)} ${por.size === 1 ? "município" : "municípios"}…`; const m = mun(ibge), cr = await creditoMun(uf, ibge).catch(() => null), ana = Resposta.analisados(await pega(`historico/${ibge}.json`).catch(() => []), pubs), blocos = new Map();
      for (const [r, i] of l) { const cod = N.codigo(ibge, r.cod[i]), k = N.particao(cod, r.particoes); if (!blocos.has(k)) blocos.set(k, new Map((await pega(`imoveis/${ibge}/${h3(k)}.json`)).map(x => [x[0], x]))); const reg = blocos.get(k).get(cod); feitos.push({ pols: reg[8] ? N.decodificar(reg[8]) : null, p: Resposta.linha(reg, cr && Credito.achar(cr, cod), { municipio: m.nome, uf, dia: man.data, analisado: ana.has(cod) }) }) }
    }
    const [nome, bytes, mime] = await Formatos.montar(tipo, feitos, Resposta.CAMPOS, `nossocar-${uf}-publicacao-${man.publicacao}`, "NossoCAR. Dados públicos do Sicar, do Ibama e do Inpe. Não é decisão de crédito."), a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes], { type: mime })); a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    c.textContent = `Pronto: ${nf(feitos.length)} ${feitos.length === 1 ? "imóvel" : "imóveis"}, ${kb(bytes.length)}.`;
  } catch (e) { console.error(e); c.textContent = "Não deu para montar o arquivo. Confira a internet e tente de novo." } finally { bs.forEach(b => b.disabled = false) }
}
const csv = () => ["cod_imovel;municipio;situacao;porte;area_ha;modulos_fiscais;condicao;alertas;publicacao"].concat(res.itens.map(([r, i]) => [N.codigo(r.ibge, r.cod[i]), r.nome, N.NOME_SIT[N.SIT[r.sit[i]]], N.PORTES[N.porte(r.mod_e4[i])], (r.area_m2[i] / 1e4).toFixed(4).replace(".", ","), r.mod_e4[i] == null ? "" : (r.mod_e4[i] / 1e4).toFixed(4).replace(".", ","), r.condicoes[r.cond[i]], REGRAS.filter((_, b) => naLista(r, i).mascara >> b & 1).join(" "), man.publicacao].map(v => /[;"\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v).join(";"))).join("\r\n");
const entende = t => { const x = Pergunta.entender(t, man.municipios), c = x.codigo ? null : N.lerLista(t)[0]; return c ? Pergunta.entender(c, man.municipios) : x };      // o código sem hífens também abre o imóvel
const perguntar = t => { $("q").value = t; q = entende(t); topo(); return consultar() };

/* ---------- linha do tempo ---------- */
let tocando = 0;
function pontosTempo() { $("pontos").innerHTML = diario.map((d, i) => `<button class="${d.resultado === "publicada" || d.resultado === "sem_mudanca" ? "" : "parou"}" data-i="${i}" aria-pressed="false" aria-label="${dia(d.data)}: ${RESULTADO[d.resultado]}">${dia(d.data).slice(0, 5)}</button>`).join(""); for (const b of $("pontos").children) b.onclick = () => { tocando++; momento(+b.dataset.i, true) }; $("narra").textContent = "Toque para ver o que mudou de uma versão para a outra." }
async function momento(i, fixo) {
  const d = diario[i]; for (const b of $("pontos").children) b.setAttribute("aria-pressed", +b.dataset.i === i); $("tempo").classList.add("toca");
  if (d.resultado === "publicada") {
    if (d.publicacao === 1) { M?.pulsar(null); $("narra").textContent = `${dia(d.data)}: primeira publicação, com ${nf(d.lidos)} registros.`; return }
    const m = mudancas[d.publicacao] ??= await pega(`mudancas/${n6(d.publicacao)}.json`); M?.pulsar(man.publicacao - d.publicacao, fixo); $("narra").textContent = `${dia(d.data)}: ${nf(Object.values(m.contas).reduce((a, b) => a + b, 0))} mudanças em ${Object.keys(m.municipios).length} municípios, em azul no mapa.`;
  } else { M?.pulsar(null); $("narra").textContent = `${dia(d.data)}: ${d.resultado === "bloqueada" ? "a leitura veio incompleta e o sistema não publicou" : "a fonte oficial estava fora do ar"}. A versão anterior continuou valendo.` }
}
function pararTempo() { tocando++; if (!$("tempo").classList.contains("toca")) return; $("tempo").classList.remove("toca"); M?.pulsar(null); for (const b of $("pontos").children) b.setAttribute("aria-pressed", false); $("narra").textContent = "Toque para ver o que mudou de uma versão para a outra." }
async function tocar() { const eu = ++tocando; for (let i = 0; i < diario.length; i++) { if (eu !== tocando) return; await momento(i, false); await espera(2300) } if (eu === tocando) pararTempo() }

/* ---------- ficha ---------- */
let vista = null;
const semVista = () => { vista?.fechar(); vista = null; $("ficha").classList.remove("com-vista"); $("f-vista").innerHTML = "" };
/* reservado: a lista veio da carteira, então nada é pedido a outro servidor antes de a pessoa mandar. */
async function abrir(cod, solta, reservado) {
  const f = $("ficha"), c = $("f-corpo"); semVista(); $("f-nome").textContent = "Imóvel final " + cod.slice(-6); c.innerHTML = "<p style='margin-top:20px'>Carregando…</p>"; if (!f.open) solta ? f.show() : f.showModal(); f.scrollTop = $("f-lado").scrollTop = 0;
  const ibge = cod.slice(3, 10), m = mun(ibge);
  try {
    if (!m) throw 0; const r = await pega(`municipios/${ibge}.json`), part = N.particao(cod, r.particoes), regs = await pega(`imoveis/${ibge}/${h3(part)}.json`), reg = regs.find(x => x[0] === cod); if (!reg) throw 0;
    const h = (await pega(`historico/${ibge}.json`)).filter(e => e[1] === cod).reverse(), velhos = m.contornos ? (await pega(`contornos/${ibge}.json`))[cod] : null, sat = m.satelite && velhos ? (await pega(`cruzamentos/${ibge}.json`)).filter(x => x[0] === cod) : [], al = alertasDe(reg), fam = media(reg), pols = reg[8] ? N.decodificar(reg[8]) : null;
    if (pols) { f.classList.add("com-vista"); vista = Satelite.montar($("f-vista"), pols, { cor: cor(reg[1]), auto: !reservado, rotulo: `Contorno do imóvel, com ${ha(reg[6])}, em ${esc(m.nome)}`, nota: reservado && "A foto vem do servidor da EOX, que fica sabendo que área você olhou. Por isso só pedimos se você quiser." }) }
    c.innerHTML = `${velhos && reg[8] ? '<section id="f-filme"><canvas id="f-cine" role="img" aria-label="Contorno antigo e novo do imóvel"></canvas><p id="f-conta" role="status"></p><p id="f-sat" class="satelite" hidden></p><div class="fila"><button class="forte" id="f-toca">Ver de novo</button><span id="f-datas" class="fila"></span></div><p class="sub">Pode ser venda, divisão ou correção. O sistema mostra o que mudou e não acusa ninguém.</p></section>' : ""}<h2 style="margin-top:18px;font-size:32px">${ha(reg[6])} em ${esc(m.nome)}</h2><p style="margin-top:8px">Tem o tamanho de ${nf(Math.max(1, reg[6] / 7140))} campos de futebol. ${FRASE[reg[1]] || ""}</p>
    <dl><dt>Situação</dt><dd>${N.NOME_SIT[reg[1]]}</dd><dt>Análise</dt><dd>${esc(reg[3] || "não informada")}</dd><dt>Tamanho</dt><dd>${fam ? reg[2] === "PCT" ? `${nf(reg[7] / 1e4, 2)} módulos fiscais, valor de referência do Sicar` : `${nf(reg[7] / 1e4, 2)} ${reg[7] < 2e4 ? "módulo fiscal" : "módulos fiscais"} por família, em média` : `${N.PORTES[N.porte(reg[7])]}, ${reg[7] == null ? "sem módulos informados" : nf(reg[7] / 1e4, 2) + " módulos fiscais"}`}</dd><dt>Área do desenho</dt><dd>${reg[9] ? ha(reg[9]) : "sem desenho válido"}</dd><dt>Tipo</dt><dd>${esc(N.TIPOS[reg[2]] || reg[2])}</dd><dt>Enviado em</dt><dd>${dia(reg[4])}</dd>${reg[11] == null ? "" : `<dt>Retificações</dt><dd>${nf(reg[11])}</dd>`}<dt>Código</dt><dd><code>${esc(cod)}</code></dd></dl>
    ${al.map(a => `<div class="nota"><b>${REGRA[a][0]}</b><br>${REGRA[a][1]}</div>`).join("")}
    <div id="f-credito"></div><div id="f-verde"></div>
    <h3 style="margin-top:26px">O que conferimos</h3><dl class="confere" id="f-confere">${confere(dadosConferidos(reg, al), C.datas(null, atual, man))}</dl><p class="sub" id="f-fora">Não entram aqui a lista do Ibama, as florestas públicas sem destinação e a lista de trabalho escravo.</p>
    <h3 id="f-prova" style="margin-top:26px">Este registro é autêntico?</h3><p style="margin-top:4px">O seu aparelho refaz as contas, do registro até o diário público.</p><div class="fila" style="margin-top:12px"><button class="forte" id="v-ok">Conferir autenticidade</button><button id="v-falso">E se mudarem a área?</button><button id="v-qr">Comprovante com QR</button><button id="v-copia">Copiar prova completa</button></div><ol class="passos" id="v-passos"></ol><p id="v-fim" role="status" style="margin-top:12px;font-weight:700"></p>
    <h3 style="margin-top:26px">Histórico</h3>${h.length ? `<ol class="passos">${h.map(e => `<li><span class="m neutro">${e[0]}</span><span>${EVENTO[e[2]]}${e[2] === "novo" || e[3] == null && e[4] == null ? "" : `: ${esc(e[4] == null ? val(e[2], e[3]) : troca(e[2], e[3], e[4]))}`}<br><span class="sub">Publicação ${e[0]}, ${dia(diario.find(d => d.publicacao === e[0])?.data)}</span></span></li>`).join("")}</ol>` : `<p class="sub">Nenhuma mudança desde a primeira publicação, em ${dia(diario[0].data)}.</p>`}`;
    creditoMun(man.uf.toLowerCase(), ibge).then(a => { const x = a && C.achar(a, cod), p = x ? C.pontos(x) : [], d = $("f-credito"); if (!x || !d || !$("f-nome").textContent.endsWith(cod.slice(-6))) return; $("f-confere").insertAdjacentHTML("afterbegin", confere(C.conferidos(x), a.datas, x)); const ali = vista, poe = (tem, tipo, base, texto) => tem && ali && pols && Satelite.manchas(pols, N.decodificar, base).then(l => ali === vista && ali.camada(tipo, l, texto)).catch(() => {}); poe(x.prodes.length, "desmate", "desmate/", "Derrubada depois de julho de 2019, segundo o INPE"); poe(x.embargo || x.beira[0], "embargo", "embargos/", "Embargo do Ibama"); poe(x.floresta || x.beira[1], "floresta", "florestas/", "Floresta pública"); if (x.ibama) $("f-fora").textContent = `Lista do Ibama de ${dia(x.ibama)}. Não entram aqui os embargos que o Ibama registrou sem desenho e a lista de trabalho escravo, que é por pessoa.`; d.innerHTML = `<h3 style="margin-top:26px">Crédito rural: o que o banco vai olhar</h3>${p.length ? `<ol class="passos">${listaPontos(p)}</ol>` : `<p class="sub" style="margin-top:4px">Nada consta nos cruzamentos públicos deste imóvel.</p>`}` }).catch(() => {});
    if (pols) reservaEApp(cod, reg, pols, vista, reservado, (velhos || []).map(v => ({ contorno: 1, dia: diario.find(d => d.publicacao === v[0])?.data || "" })));
    if (velhos && reg[8]) montaFilme(velhos, reg, sat); $("v-qr").onclick = () => folhaQR(reg, m); $("v-ok").onclick = () => provar(reg, regs, r, part, false); $("v-falso").onclick = () => provar(reg, regs, r, part, true); $("v-copia").onclick = async e => { const b = e.currentTarget; copiar(JSON.stringify(await N.comprovante(reg, regs, r, man, atual.manifesto), null, 1), b) };
  } catch (e) { c.innerHTML = `<p style="margin-top:20px">${e ? "Não foi possível carregar este imóvel. Tente de novo." : "Este código não está na publicação atual."}</p><p><code>${esc(cod)}</code></p><p id="f-falta" role="status" style="margin-top:14px"></p>`; if (!e && m) { const i = (await N.acompanhar([cod], pega, man, atual)).itens[0], ok = i.ausencia && await N.conferirAusencia(i.ausencia); if (ok) $("f-falta").innerHTML = `<b style="color:var(--ok)">Ausência provada.</b> Pelo código, ele só poderia estar em um bloco de ${i.ausencia.bloco.length} imóveis. O seu aparelho conferiu que o bloco é o publicado e que ele não está lá.${i.eventos.length ? `<br>${esc(EVENTO[i.eventos.at(-1)[2]])}, na publicação ${i.eventos.at(-1)[0]}.` : ""}` } }
}
/* Reserva legal e APP do imóvel aberto (ver verde.js). Da carteira, o código só sai do aparelho se a pessoa pedir. */
function reservaEApp(cod, reg, pols, ali, espera, mudou = []) {
  const el = $("f-verde"), T = '<h3 style="margin-top:26px">Reserva legal e APP</h3>', botao = (t, n) => { el.innerHTML = `${T}<p class="sub" style="margin-top:4px">${t}</p><div class="fila" style="margin-top:10px"><button>${n}</button></div>`; el.querySelector("button").onclick = () => reservaEApp(cod, reg, pols, ali, false, mudou) }; if (!el) return;
  if (espera) return botao("Para mostrar, o código deste imóvel vai para o nosso servidor, que pergunta ao Sicar. Não guardamos quem pediu.", "Mostrar"); el.innerHTML = `${T}<p class="sub" role="status">Buscando no Sicar…</p>`;
  const Mm = 40075016.68557849, c = Satelite.limites(pols); Verde.buscar(cod).then(v => { const velho = Verde.doAnterior(mudou, v.carga);
    if (!el.isConnected || ali !== vista) return; const g = Verde.grupos(v, N.decodificar, p => Verde.uniao(p, x => Satelite.X(x) * Mm, y => -Satelite.Y(y) * Mm, (c[1] + c[3]) / 2)), q = x => `${x.cerca ? "Cerca de " : ""}${ha(x.m2)}`;
    if (g.reserva) ali.camada("reserva", [[null, g.reserva.pols]], "Reserva legal"); if (g.app) ali.camada("app", [[null, g.app.pols]], "APP: beira de rio, nascente, encosta ou topo de morro");
    el.innerHTML = T + (g.reserva || g.app ? `<dl>${g.reserva ? `<dt>Reserva legal</dt><dd>${q(g.reserva)}${velho ? ", medida no contorno anterior" : reg[6] ? `, ${nf(g.reserva.m2 / reg[6] * 100, 1)}% do imóvel` : ""}: ${Verde.lista(g.reserva.tipos)}</dd>` : "<dt>Reserva legal</dt><dd>Nenhuma desenhada</dd>"}${g.app ? `<dt>APP</dt><dd>${q(g.app)}: ${Verde.lista(g.app.tipos)}</dd>` : "<dt>APP</dt><dd>Nenhuma desenhada. Se passa rio ou há nascente, vale conferir</dd>"}</dl><p class="sub">É o que o dono declarou e o Sicar calculou, não uma prova de que a mata está lá. Versão do Sicar de ${dia(v.carga)}.${velho ? " O contorno mudou depois dela: estes desenhos ainda são do contorno anterior." : ""}</p>` : `<p class="sub" style="margin-top:4px">${reg[4] >= v.carga ? "Este cadastro é novo, e a consulta pública do Sicar ainda não mostra os desenhos dele." : "A consulta pública do Sicar não mostra reserva legal nem APP desenhada neste cadastro."}</p>`);
  }).catch(e => el.isConnected && botao(`${e.fora ? `${Verde.aviso(e.fora)} Os desenhos vêm de lá na hora, por isso ainda não aparecem.` : "Os desenhos não chegaram agora."} O resto da ficha continua valendo.`, "Tentar de novo"));
}
const confere = (l, F, x) => l.map(([t, v, ok]) => `<div class="${ok === false ? "ruim" : ok ? "bom" : ""}"><dt>${esc(t)}</dt><dd>${esc(v)}${F ? `<small class="origem">${esc(C.origem(t, F, x))}</small>` : ""}</dd></div>`).join("");
/* As regras de qualidade, ditas também quando está tudo certo. */
function dadosConferidos(reg, al) {
  const tem = r => al.includes(r), iru = reg[2] === "IRU" && reg[1] !== "CA" && reg[8];
  return [["Área declarada e desenho", !reg[8] || tem("R4") ? "Desenho com problema" : tem("R3") ? "Diferem mais de 10%" : "Batem", !(!reg[8] || tem("R4") || tem("R3"))], ["Município", tem("R1") ? "Não confere" : "Confere", !tem("R1")], ["Módulos fiscais", tem("R6") ? "Não batem" : media(reg) ? reg[2] === "PCT" ? "Valor de referência" : "Média por família" : "Batem", !tem("R6")],
    ["Dentro de outros imóveis", iru ? tem("R7") ? "Metade ou mais" : "Menos da metade" : reg[2] === "AST" ? "Lotes de famílias são esperados" : "Não se aplica", iru ? !tem("R7") : null], ["Data de envio", tem("R5") ? "Estranha" : "Coerente", !tem("R5")]];
}
async function provar(reg, regs, r, part, falso) {
  const ol = $("v-passos"), fim = $("v-fim"), usado = structuredClone(reg); ol.innerHTML = ""; fim.textContent = ""; if (falso) usado[6] += 10000;
  const passo = (ok, t, s) => { ol.insertAdjacentHTML("beforeend", `<li><span class="m ${ok ? "" : "ruim"}">${ok ? "✓" : "×"}</span><span>${t}<br><span class="sub">${s}</span></span></li>`); return ok }, lista = regs.map(x => x[0] === reg[0] ? usado : x), h = N.hex(await N.folha(N.canonico(usado)));
  passo(true, falso ? `Área trocada de ${ha(reg[6])} para ${ha(usado[6])}` : "Impressão digital do registro calculada", h.slice(0, 16) + "…");
  const rp = N.hex(await N.raizParticao(lista)), a = passo(rp === r.raizes[part], `Grupo de ${regs.length} imóveis ${rp === r.raizes[part] ? "confere" : "não confere"}`, `calculado ${rp.slice(0, 12)}…, publicado ${r.raizes[part].slice(0, 12)}…`), c = await N.comprovante(usado, lista, r, man, atual.manifesto), b = passo(await N.conferir(c), `Caminho até a publicação ${man.publicacao} ${a ? "confere" : "não confere"}`, `raiz ${man.raiz.slice(0, 16)}…`), ms = N.hex(await N.sha(manTxt)), d = passo(ms === atual.manifesto && diario.some(l => l.manifesto === ms), "Publicação está no diário público", `manifesto ${ms.slice(0, 16)}…`), tudo = a && b && d;
  fim.textContent = tudo ? "Autêntico. O registro está igual ao publicado." : "Adulteração detectada. Um único número trocado já não bate com o publicado."; fim.style.color = tudo ? "var(--ok)" : "var(--SU)";
}
/* ---------- película: o contorno antigo vira o novo, e a terra que saiu aparece ---------- */
function montaFilme(velhos, reg, sat = []) {
  const data = p => dia(diario.find(d => d.publicacao === p)?.data), passos = velhos.map((v, i) => ({ de: v[1], para: velhos[i + 1]?.[1] ?? reg[8], area: v[2], saiu: v[3], entrou: v[4], d0: data(v[0] - 1), d1: data(v[0]), sat: sat.find(x => x[1] === v[0]) }));
  const toca = k => { const p = passos[k]; $("f-conta").innerHTML = `<b>${p.saiu > p.entrou / 50 ? `Saíram ${ha(p.saiu)}` : "Nenhuma terra saiu"}</b>${p.entrou > p.saiu / 50 && p.entrou > 100 ? ` e entraram ${ha(p.entrou)}` : ""} entre ${p.d0} e ${p.d1}. O imóvel tinha ${ha(p.area)}.`; const s = p.sat, f = $("f-sat"); f.hidden = !(s?.[2] >= 1000); if (!f.hidden) f.innerHTML = `<b>O satélite do INPE registrou desmatamento em ${ha(s[2])} dessa terra que saiu</b>, ${s[4].length > 1 ? `entre ${s[4][0]} e ${s[4].at(-1)}` : `em ${s[4][0]}`}. Vale conferir; não é acusação.`; filme($("f-cine"), p, reg[1]); for (const b of $("f-datas").children) b.setAttribute("aria-pressed", +b.dataset.k === k); $("f-toca").onclick = () => toca(k) };
  $("f-datas").innerHTML = passos.length > 1 ? passos.map((p, k) => `<button data-k="${k}">${p.d1}</button>`).join("") : ""; for (const b of $("f-datas").children) b.onclick = () => toca(+b.dataset.k); toca(passos.length - 1);
}
function filme(c, p, sit) {
  const w = c.clientWidth, h = c.clientHeight, d = Math.min(devicePixelRatio || 1, 2), g = c.getContext("2d"), A = N.decodificar(p.de), B = N.decodificar(p.para), v = [...A, ...B].flat(2), xs = v.map(a => a[0]), ys = v.map(a => a[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), k = Math.cos(y0 * Math.PI / 180), e = Math.min((w - 60) / ((x1 - x0) * k), (h - 86) / (y1 - y0));
  c.width = w * d; c.height = h * d; const via = pols => { const q = new Path2D(); for (const pol of pols) for (const a of pol) { a.forEach(([x, y], i) => q[i ? "lineTo" : "moveTo"](w / 2 + (x - (x0 + x1) / 2) * k * e, h / 2 + 8 - (y - (y0 + y1) / 2) * e)); q.closePath() } return q }, pa = via(A), pb = via(B);
  const camada = (f, tinta, op) => { const o = document.createElement("canvas"); o.width = c.width; o.height = c.height; const q = o.getContext("2d"); q.scale(d, d); q.fillStyle = tinta; q.fill(f, "evenodd"); q.globalCompositeOperation = op; q.fillStyle = "#000"; q.fill(f === pa ? pb : pa, "evenodd"); return o };
  const verde = cor(sit === "SU" ? "CA" : sit), fica = camada(pa, verde, "destination-in"), saiu = camada(pa, verde, "destination-out"), quente = camada(pa, cor("SU"), "destination-out"), entrou = camada(pb, cor("ceu"), "destination-out"), faixa = (t, a, b) => Math.max(0, Math.min(1, (t - a) / (b - a)));
  const quadro = t => {
    const q1 = faixa(t, .22, .4), q2 = faixa(t, .5, .78), q3 = faixa(t, .74, .95), cai = q2 * q2 * 46; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
    const poe = (o, dy, al) => { g.globalAlpha = al; g.drawImage(o, 0, dy * d); g.globalAlpha = 1 }; g.filter = "brightness(.5)"; for (let i = 9; i; i--) { poe(fica, i, 1); if (q2 < 1) poe(q1 ? quente : saiu, i + cai, 1 - q2) } g.filter = "none"; poe(fica, 0, 1);
    if (q2 < 1) { poe(saiu, cai, (1 - q1) * (1 - q2)); poe(quente, cai, q1 * (1 - q2)) } if (q2) poe(quente, 0, .24 * q2); if (q3) poe(entrou, 0, q3);
    g.scale(d, d); g.lineJoin = "round"; g.lineWidth = 2; if (q2) { g.globalAlpha = q2; g.setLineDash([6, 5]); g.strokeStyle = cor("SU"); g.stroke(pa); g.setLineDash([]); g.strokeStyle = cor("texto"); g.stroke(pb); g.globalAlpha = 1 } if (q2 < 1) { g.globalAlpha = 1 - q2; g.strokeStyle = cor("texto"); g.stroke(pa); g.globalAlpha = 1 }
    g.font = "700 17px " + getComputedStyle(document.body).fontFamily; g.fillStyle = cor("texto"); g.fillText(t < .6 ? p.d0 : p.d1, 16, 28);
  };
  const eu = filme.vez = (filme.vez || 0) + 1; if (matchMedia("(prefers-reduced-motion:reduce)").matches) return quadro(1); const ini = performance.now(), anda = () => { if (filme.vez !== eu || !c.isConnected) return; const t = Math.min(1, (performance.now() - ini) / 5200); quadro(t); if (t < 1) requestAnimationFrame(anda) }; anda();
}

/* ---------- comprovante com QR: o produtor leva a folha, quem recebe confere no próprio celular ---------- */
const FICTICIO = "https://ENDERECO-DO-SITE/", noAr = () => self === top && /^http/.test(location.protocol), endereco = () => noAr() ? location.origin + location.pathname + (UF ? `?uf=${UF}` : "") : FICTICIO, origem = () => !noAr() ? "https://ENDERECO-DO-SITE" : new URL(UF ? BASE : "./", location.href).href.replace(/\/$/, "");
const digital = async reg => N.hex(await N.folha(N.canonico(reg))).slice(0, 32);
function desenhoSVG(geo) {
  const p = N.decodificar(geo), v = p.flat(2), xs = v.map(a => a[0]), ys = v.map(a => a[1]), k = Math.cos(ys[0] * Math.PI / 180), x0 = Math.min(...xs), y1 = Math.max(...ys), w = (Math.max(...xs) - x0) * k, h = y1 - Math.min(...ys), e = 260 / Math.max(w, h), W = w * e + 12, H = h * e + 12;
  return `<svg viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" role="img" aria-label="Contorno do imóvel"><path fill-rule="evenodd" d="${p.flat().map(a => "M" + a.map(([x, y]) => `${((x - x0) * k * e + 6).toFixed(1)} ${((y1 - y) * e + 6).toFixed(1)}`).join("L") + "Z").join("")}"/></svg>`;
}
async function folhaQR(reg, m) {
  const h = await digital(reg), url = `${endereco()}#c=${reg[0]}.${man.publicacao}.${h}`, al = alertasDe(reg);
  $("p-corpo").innerHTML = `<p class="p-marca"><svg width="30" height="30" viewBox="6 6 244 244" aria-hidden="true" style="width:30px;height:30px;flex:none"><path d="M19 80L77 25L220 50L235 192L218 196L204 64L83 43L20 102Z" style="fill:#7dbb9a;stroke:#7dbb9a;stroke-width:9;stroke-linejoin:round"/><path d="M22 134L91 70L181 86L194 201L177 204L166 100L96 88L23 156Z" style="fill:#17724a;stroke:#17724a;stroke-width:9;stroke-linejoin:round"/><path d="M28 235L25 189L104 115L143 122L152 209Z" style="fill:#e08a00;stroke:#e08a00;stroke-width:9;stroke-linejoin:round"/></svg>NossoCAR</p><h2>Comprovante de consulta ao CAR</h2><div class="p-duas"><div>${reg[8] ? desenhoSVG(reg[8]) : "<p>Sem desenho válido na base.</p>"}</div><dl><dt>Imóvel</dt><dd><code>${esc(reg[0])}</code></dd><dt>Município</dt><dd>${esc(m.nome)}</dd><dt>Área declarada</dt><dd>${ha(reg[6])}</dd><dt>Situação</dt><dd>${N.NOME_SIT[reg[1]]}</dd><dt>Análise</dt><dd>${esc(reg[3] || "não informada")}</dd><dt>Alertas</dt><dd>${al.length ? al.map(a => REGRA[a][0]).join("; ") : "nenhum"}</dd><dt>Base de</dt><dd>${dia(man.data)}, publicação ${man.publicacao}</dd></dl></div>
  <div class="p-qr">${QR.svg(url)}<div><b>Quem receber esta folha deve conferir</b><p>Aponte a câmera para o código. O celular compara a folha com a base publicada e avisa se algo não bate.</p><p class="p-mini">Impressão digital: ${h}</p></div></div>
  <p class="p-mini">Garante que os dados acima são iguais aos publicados nesta data. Não substitui a análise do órgão ambiental nem prova que a declaração do proprietário está correta.${man.simulado ? " Dados simulados: sem valor real." : ""}${endereco() === FICTICIO ? " Nesta demonstração o endereço do código ainda não existe." : ""}</p>`;
  $("p-imprime").hidden = self !== top; $("p-testa").onclick = () => { $("papel").close(); conferirQR(`${reg[0]}.${man.publicacao}.${h}`) }; $("papel").showModal(); $("papel").scrollTop = 0;
}
$("p-fecha").onclick = () => $("papel").close(); $("p-imprime").onclick = () => print();
async function conferirQR(txt) {
  const [cod, pub, h] = txt.split("."), n = +pub; if (!/^[A-Z]{2}-\d{7}-[0-9A-F]{32}$/.test(cod) || !(n > 0) || !/^[0-9a-f]{32}$/.test(h || "")) return;
  await abrir(cod); const ibge = cod.slice(3, 10), aviso = (ok, a, b) => { const d = document.createElement("div"); d.className = "nota conf " + ok; d.setAttribute("role", "status"); d.innerHTML = `<b>${a}</b><br>${b}`; $("f-corpo").prepend(d) };
  try {
    const r = await pega(`municipios/${ibge}.json`), reg = (await pega(`imoveis/${ibge}/${h3(N.particao(cod, r.particoes))}.json`)).find(x => x[0] === cod), dep = (await pega(`historico/${ibge}.json`)).filter(e => e[1] === cod && e[0] > n), quando = diario.find(d => d.publicacao === n)?.data;
    if (reg && await digital(reg) === h) aviso("bom", "Comprovante autêntico", `A folha é igual à base atual, de ${dia(man.data)}.${n < man.publicacao ? ` Nada mudou desde ${dia(quando)}.` : ""}`);
    else if (dep.length) aviso("meio", "O cadastro mudou depois desta folha", `Desde ${dia(quando)}: ${dep.map(e => EVENTO[e[2]].toLowerCase()).join(", ")}. Peça um comprovante novo.`);
    else aviso("ruim", "Esta folha não confere", `Os dados dela são diferentes da base e não há mudança registrada depois de ${quando ? dia(quando) : "sua data"}. Não aceite sem consultar o órgão ambiental.`);
  } catch { aviso("meio", "Não foi possível conferir agora", "Verifique a conexão ou se o código está completo.") }
}
$("fechar").onclick = () => $("ficha").close(); $("ficha").addEventListener("close", semVista); $("ficha").addEventListener("click", e => { if (e.target === $("ficha")) $("ficha").close() });

/* ---------- carteira ---------- */
let ultima = null;
function pontos(id, total, marcados) {
  const c = $(id), w = c.clientWidth, h = c.clientHeight, d = Math.min(devicePixelRatio || 1, 2), g = c.getContext("2d"); if (!w) return; c.width = w * d; c.height = h * d; g.scale(d, d);
  const m = 14, n = Math.max(total, 1); let l = Math.sqrt((w - 2 * m) * (h - 2 * m) / n); while (Math.floor((w - 2 * m) / l) * Math.floor((h - 2 * m) / l) < n && l > 1) l *= .985; const col = Math.max(1, Math.floor((w - 2 * m) / l)), lado = Math.max(1, l * .74);
  for (let i = 0; i < n; i++) { const s = marcados.has(i); g.fillStyle = cor(s ? "ceu" : "CA"); g.globalAlpha = s ? 1 : .5; g.fillRect(m + i % col * l, m + Math.floor(i / col) * l, lado, lado) }
}
async function carteira() {
  const cods = N.lerLista($("c-lista").value); $("c-saida").hidden = false; $("c-lista-r").innerHTML = $("c-acoes").innerHTML = "";
  if (!cods.length) { $("c-titulo").textContent = "Não encontrei nenhum código do CAR"; $("c-sub").textContent = "Um código tem esta forma: SC-4209102 seguido de um traço e 32 letras e números."; ultima = null; pintaCarteira(); return }
  $("c-titulo").textContent = "Conferindo…";
  try { ultima = await N.acompanhar(cods, pega, man, atual, +$("c-desde").value, (i, n) => $("c-titulo").textContent = `Conferindo ${i} de ${n} municípios…`) } catch { $("c-titulo").textContent = "Não foi possível conferir"; $("c-sub").textContent = "Verifique a conexão e tente de novo."; return }
  pintaCarteira(); $("c-saida").scrollIntoView({ behavior: "smooth" });
}
function pintaCarteira() {
  const r = ultima; $("c-vista").hidden = !r; if (!r) return; const nov = r.itens.filter(i => i.resultado === "mudou" || i.resultado === "saiu da base"), falta = r.itens.filter(i => i.resultado === "não encontrado"), igual = r.itens.filter(i => i.resultado === "sem mudança"), n = r.itens.length, achados = r.itens.filter(i => i.comprovante);
  $("c-titulo").textContent = nov.length ? `${nf(nov.length)} de ${nf(n)} imóveis ${nov.length > 1 ? "tiveram" : "teve"} novidade` : `Nenhuma novidade nos ${nf(n)} imóveis`;
  $("c-sub").textContent = `${r.desde ? `Desde a publicação ${r.desde}` : "Desde a primeira publicação"} até a ${r.publicacao}, de ${dia(r.data)}. ${falta.length ? `${nf(falta.length)} ${falta.length > 1 ? "códigos não estão" : "código não está"} na base.` : "Todos os códigos foram localizados."}`;
  $("c-v1").textContent = `${nf(achados.length)} ${achados.length === 1 ? "imóvel" : "imóveis"} da sua lista, em azul.`; $("c-v2").textContent = `${nf(r.blocos)} blocos com ${nf(r.imoveis_nos_blocos)} imóveis. O menor bloco tem ${nf(r.menor_bloco)}.`;
  const marca = new Set(achados.map((x, i) => Math.floor((i + parseInt(x.codigo.slice(-4), 16) / 65536) * r.imoveis_nos_blocos / achados.length))); pontos("c-p1", r.imoveis_nos_blocos, marca); pontos("c-p2", r.imoveis_nos_blocos, new Set());
  const linha = i => `<li><button class="linha" style="grid-template-columns:1fr auto" data-c="${i.codigo}"><span>${i.situacao ? `<i style="background:var(--${i.situacao})"></i>` : ""}${i.eventos.length ? esc(i.eventos.slice(-2).map(e => EVENTO[e[2]] + (e[2] === "novo" || e[4] == null || e[3] == null ? "" : `: ${troca(e[2], e[3], e[4])}`)).join("; ")) : i.resultado === "não encontrado" ? `Não está na base publicada${i.ausencia ? `, e isso fica provado: ele só caberia num bloco de ${i.ausencia.bloco.length} imóveis, que veio inteiro` : ""}` : `${N.NOME_SIT[i.situacao]}, sem mudança`}<br><span class="sub">${esc(mun(i.codigo.slice(3, 10))?.nome || "município fora desta base")} · final ${i.codigo.slice(-6)}</span></span><em>${i.alertas ? i.alertas.split(" ").length + (i.alertas.includes(" ") ? " alertas" : " alerta") : ""}</em></button></li>`;
  $("c-lista-r").innerHTML = [...nov, ...falta].map(linha).join("") + (igual.length ? `<li><details><summary>${nf(igual.length)} sem mudança</summary><ul style="list-style:none;padding:0;margin:0">${igual.map(linha).join("")}</ul></details></li>` : "");
  for (const b of $("c-lista-r").querySelectorAll("button")) b.onclick = () => abrir(b.dataset.c, false, true);
  const a = $("c-acoes"); a.innerHTML = ""; const bt = (t, f) => { const b = document.createElement("button"); b.textContent = t; b.onclick = () => copiar(f(), b); a.append(b) };
  bt("Copiar relatório em CSV", () => ["codigo;resultado;situacao;condicao;area_ha;alertas;mudancas;publicacao;raiz"].concat(r.itens.map(i => [i.codigo, i.resultado, i.situacao ? N.NOME_SIT[i.situacao] : "", i.condicao || "", i.area_m2 ? (i.area_m2 / 1e4).toFixed(4).replace(".", ",") : "", i.alertas || "", i.eventos.map(e => `${e[0]}:${EVENTO[e[2]]}`).join(", "), r.publicacao, r.raiz].join(";"))).join("\r\n")); bt("Copiar pacote com as provas", () => JSON.stringify(r));
}
async function exemploCarteira() { const l = [], passo = Math.max(6, Math.ceil(man.municipios.length / 5)); for (const m of man.municipios.filter((_, i) => i % passo === 3)) { const r = await pega(`municipios/${m.ibge}.json`), h = await pega(`historico/${m.ibge}.json`), cada = Math.max(23, Math.ceil(r.cod.length / 18)); r.cod.forEach((c, i) => i % cada === 5 && l.push(N.codigo(m.ibge, c))); for (const e of h.slice(-2)) l.push(e[1]) } l.push("SC-4209102-" + "0".repeat(28) + "ABCD"); $("c-lista").value = [...new Set(l)].join("\n"); $("c-desde").value = String(Math.max(0, man.publicacao - 2)); await carteira() }
$("c-ir").onclick = carteira; $("c-exemplo").onclick = exemploCarteira; $("c-arquivo").onchange = async e => { const f = e.target.files[0]; if (f) { $("c-lista").value = N.lerLista(await f.text()).join("\n"); carteira() } };

/* ---------- amostra ---------- */
let qa = { ...vazio(), sit: ["PE"] }, tentativas = 0, sorteio = null;
function sincronizaAmostra() { $("s-mun").value = qa.municipio || ""; $("s-sit").value = qa.sit.length === 1 ? qa.sit[0] : ""; $("s-porte").value = qa.porte.length === 1 ? qa.porte[0] : ""; $("s-alerta").value = qa.alerta || "" }
const lA = { "s-mun": v => qa.municipio = v || null, "s-sit": v => qa.sit = v ? [v] : [], "s-porte": v => qa.porte = v ? [+v] : [], "s-alerta": v => qa.alerta = v || null };
for (const k in lA) $(k).onchange = e => { lA[k](e.target.value); if (sorteio) sortear() }; for (const k of ["s-conf", "s-margem", "s-n"]) $(k).onchange = () => { if (sorteio) sortear() };
async function sortear(repete) {
  $("s-saida").hidden = false; $("s-aviso").textContent = ""; $("s-titulo").textContent = "Sorteando…"; tentativas = repete ? tentativas + 1 : 0; const alvos = qa.municipio ? [mun(qa.municipio)] : man.municipios.filter(m => N.contaMatriz(m, qa)), itens = new Map(); let k = 0;
  try { for (const m of alvos) { const amplo = alvos.length > 8, r = await pega(`municipios/${m.ibge}.json`, "json", amplo), h = qa.mudou ? new Set((await pega(`historico/${m.ibge}.json`, "json", amplo)).filter(e => e[0] === man.publicacao).map(e => e[1].slice(11))) : null; for (const i of N.filtrar(r, qa, REGRAS, h)) itens.set(N.codigo(m.ibge, r.cod[i]), [r, i]); if (alvos.length > 6) $("s-titulo").textContent = `Lendo ${++k} de ${alvos.length} municípios…` } } catch { $("s-titulo").textContent = "Não foi possível sortear"; $("s-sub").textContent = "Verifique a conexão e tente de novo."; return }
  const conf = +$("s-conf").value, margem = +$("s-margem").value, P = itens.size, n = Math.min(P, +$("s-n").value || N.tamanho(P, conf, margem)), f = N.filtroCanonico(qa), sem = N.semente(man.raiz, f), l = N.sortear([...itens.keys()], sem, n), onde = qa.municipio ? "em " + mun(qa.municipio).nome : noLugar(), pop = `imóveis ${descreve(qa)} ${onde}`.replace(/\s+/g, " "); sorteio = l;
  $("s-titulo").textContent = P ? `${nf(n)} sorteados entre ${nf(P)} ${pop}` : "Nenhum imóvel atende a esta população"; $("s-sub").textContent = `${$("s-n").value ? "Tamanho definido por você." : `Tamanho para ${conf}% de confiança e margem de ${nf(margem * 100)} pontos.`} Semente ${sem.slice(0, 24)}…, calculada da publicação ${man.publicacao} e desta população.`;
  if (tentativas) $("s-aviso").textContent = `Tentativa ${tentativas + 1}: saiu exatamente a mesma lista. Só muda se a população mudar, e isso fica registrado.`; $("s-denovo").hidden = !P;
  $("s-lista").innerHTML = l.slice(0, 40).map((c, i) => { const [r, j] = itens.get(c), s = N.SIT[r.sit[j]]; return `<li><button class="linha" style="grid-template-columns:2.4em 1fr auto" data-c="${c}"><b class="num">${i + 1}</b><span><i style="background:var(--${s})"></i>${N.NOME_SIT[s]} · ${ha(r.area_m2[j])}<br><span class="sub">${esc(r.nome)} · final ${c.slice(-6)}</span></span></button></li>` }).join("") + (l.length > 40 ? `<li class="sub" style="padding:12px 4px">E mais ${nf(l.length - 40)} no papel de trabalho.</li>` : "");
  for (const b of $("s-lista").querySelectorAll("button")) b.onclick = () => abrir(b.dataset.c);
  const a = $("s-acoes"); a.innerHTML = ""; if (P) { const b = document.createElement("button"); b.textContent = "Copiar papel de trabalho (CSV)"; b.onclick = () => copiar([["Papel de trabalho de amostragem", ""], ["Objetivo do teste", ""], ["População", pop], ["Itens na população", P], ["Itens na amostra", n], ["Critério de tamanho", $("s-n").value ? "Definido pelo auditor" : `${conf}% de confiança, margem de ${margem * 100} pontos`], ["Publicação", `${man.publicacao} de ${dia(man.data)}`], ["Raiz da publicação", man.raiz], ["Definição da população", JSON.stringify(f)], ["Semente", sem], ["Método", "Menores SHA-256 de semente:código"], ["Dados simulados", man.simulado ? "Sim" : "Não"], ["", ""], ["Item", "Código", "Município", "Situação", "Área (ha)", "Alertas", "Resultado do teste", "Evidência", "Revisor"]].concat(l.map((c, i) => { const [r, j] = itens.get(c); return [i + 1, c, r.nome, N.NOME_SIT[N.SIT[r.sit[j]]], (r.area_m2[j] / 1e4).toFixed(4).replace(".", ","), REGRAS.filter((_, k) => r.alertas[j] >> k & 1).join(" "), "", "", ""] })).map(v => v.map(x => /[;"]/.test(x) ? `"${String(x).replace(/"/g, '""')}"` : x).join(";")).join("\r\n"), b); a.append(b) }
  $("s-cmd").textContent = ["python -m nossocar amostra --origem " + origem(), qa.municipio && `--municipio ${qa.municipio}`, qa.sit.length && `--situacao ${qa.sit.join(" ")}`, qa.porte.length && `--porte ${qa.porte.join(" ")}`, qa.alerta && `--alerta "${qa.alerta}"`, qa.min != null && `--area-min ${qa.min / 1e4}`, qa.max != null && `--area-max ${qa.max / 1e4}`, `--n ${n}`].filter(Boolean).join(" ");
}
$("s-ir").onclick = async () => { await sortear(); $("s-saida").scrollIntoView({ behavior: "smooth" }) }; $("s-denovo").onclick = () => sortear(true);

/* ---------- mudanças e fila ---------- */
const barras = (l, mx) => l.map(([t, v]) => `<div class="barra">${t}<span style="width:${Math.max(1, v / mx * 100)}%"></span><b class="num">${nf(v)}</b></div>`).join(""), irMunicipio = i => { q = { ...vazio(), municipio: i }; $("q").value = ""; location.hash = "mapa"; consultar(); topo() };
async function verFila() {
  const f = man.municipios.reduce((s, m) => s.map((v, i) => v + m.fila[i]), [0, 0, 0, 0, 0]), tot = f.reduce((a, b) => a + b), pubs = diario.filter(d => d.resultado === "publicada"), dias = (new Date(pubs.at(-1).data) - new Date(pubs[0].data)) / 864e5;
  $("q-titulo").textContent = `${nf(tot)} cadastros esperam análise, ${nf(tot / man.total * 100)}% da base`; $("q-barras").innerHTML = barras(f.map((v, i) => [FAIXAS[i], v]), Math.max(...f, 1));
  $("q-lista").innerHTML = man.municipios.map(m => [m, m.fila[3] + m.fila[4]]).filter(x => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([m, v]) => `<li><button class="linha" style="grid-template-columns:3.4em 1fr auto" data-i="${m.ibge}"><b class="num">${nf(v)}</b><span>${esc(m.nome)}</span><span class="sub">${nf(v / m.n * 100)}% dos imóveis</span></button></li>`).join(""); for (const b of $("q-lista").querySelectorAll("button")) b.onclick = () => irMunicipio(b.dataset.i);
  $("q-data").textContent = man.datas_lembradas ? `Em ${nf(man.datas_lembradas)} imóveis, a data do arquivo oficial é a da última retificação. Contamos desde o primeiro envio, que uma versão anterior da base preservou.` : "";
  const ms = await Promise.all(pubs.slice(1).map(p => pega(`mudancas/${n6(p.publicacao)}.json`))), sai = ms.reduce((s, m) => s + m.fluxo[0], 0), ent = ms.reduce((s, m) => s + m.fluxo[1], 0), liq = sai - ent;
  $("q-ritmo").textContent = !dias ? "" : `Em ${nf(dias)} dias, ${nf(sai)} saíram da fila e ${nf(ent)} entraram. ` + (liq > 0 ? `Nesse ritmo, esvaziar a fila levaria cerca de ${nf(tot / liq * dias / 365.25, 1)} anos.` : "Nesse ritmo, a fila não diminui.");
  const onde = {}; for (const m of ms) for (const i in m.saidas || {}) onde[i] = (onde[i] || 0) + m.saidas[i]; const lo = Object.entries(onde).sort((a, b) => b[1] - a[1]), dez = lo.slice(0, 7).reduce((s, x) => s + x[1], 0);
  $("q-andou").hidden = !lo.length; if (lo.length) { $("q-andou-t").textContent = lo.length > 7 ? `${nf(dez / sai * 100)}% das saídas da fila foram em só 7 municípios` : "Onde a fila andou"; $("q-andou-l").innerHTML = barras(lo.slice(0, 7).map(([i, v]) => [esc(mun(i)?.nome || i), v]), lo[0][1]) }
}
async function verMudancas(n) {
  const pubs = diario.filter(d => d.resultado === "publicada" && d.publicacao > 1).slice(-30); if (!pubs.length) { $("m-titulo").textContent = "Ainda não há mudanças: esta é a primeira publicação"; return }
  await Promise.all(pubs.map(async p => mudancas[p.publicacao] ??= await pega(`mudancas/${n6(p.publicacao)}.json`))); n ??= pubs.at(-1).publicacao; const tot = m => Object.values(m.contas).reduce((a, b) => a + b, 0), m = mudancas[n], mx = Math.max(...pubs.map(p => tot(mudancas[p.publicacao])));
  $("m-titulo").textContent = `${nf(tot(m))} mudanças na publicação ${n}`; $("m-sub").textContent = `${dia(m.data)}, em ${Object.keys(m.municipios).length} municípios. O sistema compara cada imóvel com a versão anterior.${n === man.publicacao && man.sem_data ? ` Deixamos de fora ${nf(man.sem_data)} diferenças: as duas versões vêm de arquivos diferentes, e estas não têm data oficial no período. São situações, etapas e cadastros, muitos já cancelados, que um arquivo traz e o outro não.` : ""}`;
  $("semanas").hidden = diario.length < 3; $("semanas").innerHTML = diario.slice(1).slice(-30).map(d => mudancas[d.publicacao] && d.resultado === "publicada" ? `<button data-n="${d.publicacao}" aria-pressed="${d.publicacao === n}"><span style="height:${Math.round(tot(mudancas[d.publicacao]) / mx * 95)}px"></span>${nf(tot(mudancas[d.publicacao]))}<br>${dia(d.data).slice(0, 5)}</button>` : `<button class="parou" disabled><span style="height:4px"></span>${d.resultado === "bloqueada" ? "Bloqueada" : "Fora do ar"}<br>${dia(d.data).slice(0, 5)}</button>`).join(""); $("semanas").scrollLeft = 1e4; for (const b of $("semanas").querySelectorAll("[data-n]")) b.onclick = () => verMudancas(+b.dataset.n);
  const ct = m.contornos; $("m-terra").hidden = !ct?.n; const st = m.satelite; $("m-sat").hidden = !st?.n; if (st?.n) { $("m-sat-t").textContent = `Em ${nf(st.n)} imóveis, a terra que saiu tem desmatamento visto por satélite`; $("m-sat-p").textContent = `O INPE mede do espaço o que foi desmatado. Desde a primeira versão que guardamos, ${ha(st.fora_m2)} desmatados depois de julho de 2008 ficaram fora dos contornos. É um lugar para olhar primeiro. Não prova intenção nem irregularidade: a terra pode ter sido vendida, dividida ou corrigida.`; $("m-sat-l").innerHTML = st.maiores.slice(0, 8).map(e => `<li><button class="linha" style="grid-template-columns:6.4em 1fr auto" data-c="${e[0]}"><b class="num" style="color:var(--PE)">${ha(e[2])}</b><span>${esc(mun(e[0].slice(3, 10))?.nome)}<br><span class="sub">final ${e[0].slice(-6)}</span></span><span class="sub">${e[4][0]}${e[4].length > 1 ? " a " + e[4].at(-1) : ""}</span></button></li>`).join(""); for (const b of $("m-sat-l").querySelectorAll("button")) b.onclick = () => abrir(b.dataset.c) } if (ct?.n) { $("m-terra-t").textContent = `Em ${dia(m.data)}, ${ha(ct.saiu_m2)} saíram do contorno de ${nf(ct.n)} ${ct.n === 1 ? "imóvel" : "imóveis"}`; $("m-terra-l").innerHTML = ct.maiores.slice(0, 8).map(e => `<li><button class="linha" style="grid-template-columns:6.4em 1fr auto" data-c="${e[0]}"><b class="num" style="color:var(--SU)">−${ha(e[1])}</b><span>${esc(mun(e[0].slice(3, 10))?.nome)}<br><span class="sub">final ${e[0].slice(-6)}</span></span><span class="sub">${ha(e[3])} → ${ha(e[4])}</span></button></li>`).join(""); for (const b of $("m-terra-l").querySelectorAll("button")) b.onclick = () => abrir(b.dataset.c) }
  const o = Object.entries(m.contas).sort((a, b) => b[1] - a[1]); $("m-barras").innerHTML = barras(o.map(([t, v]) => [EVENTO[t], v]), o[0][1]);
  $("m-lista").innerHTML = m.atencao.slice(0, 10).map(e => `<li><button class="linha" style="grid-template-columns:1fr auto" data-c="${e[0]}"><span>${EVENTO[e[1]]}<br><span class="sub">${esc(mun(e[0].slice(3, 10))?.nome)} · final ${e[0].slice(-6)}</span></span><b class="num" style="font-size:15px;text-align:right">${e[1] === "saiu" ? ha(e[2]) : `${val(e[1], e[2])} → ${val(e[1], e[3])}`}</b></button></li>`).join("") || "<li class='sub' style='padding:12px 0'>Nada fora do comum nesta publicação.</li>"; for (const b of $("m-lista").querySelectorAll("button")) b.onclick = () => abrir(b.dataset.c);
}

/* ---------- auditoria ---------- */
function verDiario(ok) {
  const n = s => diario.filter(d => d.resultado === s).length, par = diario.length - n("publicada") - n("sem_mudanca"); $("a-titulo").textContent = `${diario.length} execuções automáticas, ${par ? par + " sem publicar" : "todas publicaram"}`; const q = N.quando(atual.lido); $("a-lido").textContent = q ? `Sicar lido ${q}. ` : "";
  $("diario").innerHTML = diario.map((d, i) => { const bom = d.resultado === "publicada" || d.resultado === "sem_mudanca", x = ok && !ok[i]; return `<li><span class="m ${x ? "ruim" : bom ? "" : "neutro"}">${x ? "×" : bom ? "✓" : "!"}</span><span><b>${dia(d.data)}: ${RESULTADO[d.resultado]}</b>${d.publicacao ? ` (publicação ${d.publicacao})` : ""}<br>${d.aceite ? `Liberada por uma pessoa: ${esc(d.aceite)}.` : d.motivos.length ? esc(d.motivos.slice(0, 2).join("; ")) + ". A versão anterior continuou no ar." : nf(d.lidos) + " registros lidos."}${x ? '<br><b style="color:var(--SU)">Não continua a linha anterior.</b>' : ""}<br><span class="sub"><code>${d.anterior.slice(0, 16)}…</code></span></span></li>` }).reverse().join("");
}
async function conferir(falsa) {
  const l = [...linhas], v = $("veredito"), alvo = l.length > 3 ? 2 : 0; if (falsa) l[alvo] = l[alvo].replace(/"lidos":(\d+)/, (_, n) => `"lidos":${+n - 1}`); const r = await N.conferirDiario(l), bom = r.ok.every(Boolean) && r.fim === atual.diario; verDiario(r.ok);
  v.style.color = bom ? "var(--ok)" : "var(--SU)"; v.textContent = bom ? `As ${l.length} linhas estão intactas e na ordem.` : `Trocamos um número na linha de ${dia(diario[alvo].data)} e a corrente quebrou na linha seguinte. Nada foi alterado de verdade.`; return bom;
}
$("conferir").onclick = () => conferir(false); $("adulterar").onclick = () => conferir(true); $("copia-cmd").onclick = e => copiar($("cmd").textContent, e.currentTarget); $("selo").onclick = () => { location.hash = "auditoria"; conferir(false) };

/* Exemplos saem dos próprios dados: funcionam com qualquer estado ou recorte. */
function sugestoes() {
  const topo = f => [...man.municipios].sort((a, b) => f(b) - f(a))[0].nome, pend = m => m.matriz.slice(4, 8).reduce((a, b) => a + b, 0), l = [`Acima de 100 ha em ${topo(m => m.area_m2 - m.area_max)}`];
  if (topo(m => m.contornos || 0) && man.municipios.some(m => m.contornos)) l.push(`O que mudou em ${topo(m => m.contornos || 0)}`); else if (man.publicacao > 1) l.push(`O que mudou em ${topo(m => m.n)}`);
  l.push(`Sobreposição em ${topo(m => m.com_alerta)}`); if (man.municipios.some(pend)) l.push(`Pendentes em ${topo(pend)}`); return l;
}
/* ---------- demonstração guiada: roda sozinha, para apresentar ou gravar ---------- */
let guia = null;
const digita = async t => { $("q").value = ""; for (const c of t) { if (!guia) return; $("q").value += c; await espera(38) } };
const PASSOS = [
  ["Cada bloco é um imóvel rural. Quanto mais alto, mais anos espera por análise.", 7000, async () => { q = vazio(); $("q").value = ""; location.hash = "mapa"; $("painel").classList.remove("aberto"); await consultar(); M?.crescer(); M?.girar(true) }],
  ["Pergunte do seu jeito. O sistema mostra o que entendeu.", 7500, async () => { const t = sugestoes()[0].toLowerCase().replace(/ em .*/, "") + sugestoes()[0].match(/ em .*/)[0]; await digita(t); if (guia) await perguntar(t) }],
  ["Cada imóvel tem uma ficha em palavras simples.", 5500, async () => { const x = res.itens?.[0]; if (x) await abrir(N.codigo(x[0].ibge, x[0].cod[x[1]]), true) }],
  ["Este aparelho confere sozinho se o registro é autêntico.", 5500, async () => { $("v-ok")?.click(); await espera(250); $("v-ok")?.scrollIntoView({ behavior: "smooth" }) }],
  ["Se alguém trocar um número, a conta não fecha.", 5500, async () => { $("v-falso")?.click() }],
  ["O contorno antigo e o novo. A terra que saiu aparece em laranja.", 8500, async () => { $("ficha").close(); let e; for (let n = man.publicacao; n > 1 && !e; n--) { const x = await pega(`mudancas/${n6(n)}.json`); e = x.satelite?.maiores?.[0] || (x.contornos?.maiores?.[0]?.[1] > 1e6 && x.contornos.maiores[0]); if (x.satelite?.n) $("g-texto").textContent = "A terra que saiu do cadastro aparece em laranja. O satélite do INPE mostra quanto dela foi desmatado." } if (!e) return false; await abrir(e[0], true) }],
  ["A partir de 2027 o banco confere o desmatamento depois de 2019. Aqui a resposta sai antes.", 8500, async () => { $("ficha").close(); if (!await creditoUF(man.uf.toLowerCase()).catch(() => null)) return false; location.hash = "credito"; await espera(300); await exemploCredito() }],
  ["A mesma conta vale para o país inteiro, do grande ao pequeno produtor.", 7500, async () => { await paisCredito(); if ($("r-pais").hidden) return false; $("r-pais").scrollIntoView({ behavior: "smooth" }) }],
  ["Um banco acompanha seus clientes sem revelar quem são.", 8000, async () => { $("ficha").close(); location.hash = "carteira"; await espera(300); await exemploCarteira() }],
  ["O auditor recebe uma amostra que ninguém escolheu.", 5500, async () => { qa = { ...vazio(), alerta: "*", municipio: man.municipios.length > 40 ? [...man.municipios].sort((a, b) => b.com_alerta - a.com_alerta)[0].ibge : null }; sincronizaAmostra(); location.hash = "amostra"; await espera(300); await sortear(); $("s-saida").scrollIntoView({ behavior: "smooth" }) }],
  ["Tentar de novo dá a mesma lista. Não há como escolher.", 5000, async () => { await sortear(true) }],
  ["A cada leitura ele compara e publica. Se a leitura vem errada, não publica.", () => Math.max(9000, diario.length * 2300 + 2500), async () => { q = vazio(); $("q").value = ""; location.hash = "mapa"; await consultar(); M?.girar(true); tocar() }],
  ["Tudo fica no diário, inclusive as falhas.", 5500, async () => { pararTempo(); location.hash = "auditoria"; await espera(300); await conferir(false) }],
  ["NossoCAR. Qualquer pessoa confere.", 6000, async () => { location.hash = "mapa"; M?.crescer(); M?.girar(true) }]];
async function guiar() {
  if (guia) return; const g = guia = { pausa: false }; $("guiado").hidden = false; $("g-pausa").textContent = "Pausar"; document.body.classList.add("guiando");
  for (let i = 0; i < PASSOS.length && guia === g; i++) {
    const [t, dura, f] = PASSOS[i], ms = typeof dura === "function" ? dura() : dura; $("g-texto").textContent = t; let pula; try { pula = await f() === false } catch { } if (pula) continue; let feito = 0, ant = performance.now();
    while (feito < ms && guia === g) { await espera(60); const a = performance.now(); if (!g.pausa) feito += a - ant; ant = a; $("g-barra").style.width = (i + Math.min(1, feito / ms)) / PASSOS.length * 100 + "%" }
  }
  if (guia === g) sairGuia();
}
function sairGuia() { guia = null; $("guiado").hidden = true; document.body.classList.remove("guiando"); if ($("ficha").open) $("ficha").close(); pararTempo(); M?.girar(false) }
$("g-sai").onclick = sairGuia; $("g-pausa").onclick = () => { guia.pausa = !guia.pausa; $("g-pausa").textContent = guia.pausa ? "Continuar" : "Pausar" };

/* ---------- filtros, rotas e mapa ---------- */
function sincroniza() { $("f-mun").value = q.municipio || ""; $("f-sit").value = q.sit.length === 1 ? q.sit[0] : ""; $("f-porte").value = q.porte.length === 1 ? q.porte[0] : ""; $("f-alerta").value = q.alerta || ""; $("f-min").value = q.min != null ? q.min / 1e4 : ""; $("f-max").value = q.max != null ? q.max / 1e4 : ""; $("f-mudou").value = q.mudou ? "1" : "" }
const lePe = { "f-mun": v => q.municipio = v || null, "f-sit": v => q.sit = v ? [v] : [], "f-porte": v => q.porte = v ? [+v] : [], "f-alerta": v => q.alerta = v || null, "f-min": v => q.min = v ? Math.round(v * 1e4) : null, "f-max": v => q.max = v ? Math.round(v * 1e4) : null, "f-mudou": v => q.mudou = !!v };
for (const k in lePe) $(k).onchange = e => { lePe[k](e.target.value); q.ignorado = []; consultar() };
$("form").onsubmit = e => { e.preventDefault(); $("q").blur(); perguntar($("q").value) };
const pequeno = () => innerWidth <= 820;
function margens(dur) { if (!M) return; const P = $("painel"), H = $("v-mapa").clientHeight; M.margem(pequeno() ? [54, 0, Math.min(H * .47, P.clientHeight) + 70, 0] : [30, 70, 96, 430], dur) }
$("alca").onclick = () => $("painel").classList.toggle("aberto");
$("b-mais").onclick = () => M?.zoom(.62); $("b-menos").onclick = () => M?.zoom(1.6); $("b-estado").onclick = () => { q.municipio = null; consultar(); topo() };
$("b-3d").onclick = e => { const v = !M?.est.plano; M?.plano(v); e.currentTarget.setAttribute("aria-pressed", !v); e.currentTarget.textContent = v ? "2D" : "3D" };
$("tocar").onclick = tocar;
function rota() { aba = ABAS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "mapa"; for (const s of ABAS) $("v-" + s).hidden = s !== aba; $("topo").hidden = aba === "mapa"; document.title = `${aba === "mapa" ? UF ? "Mapa" : "Mapa do Brasil" : { credito: "Crédito rural", carteira: "Carteira", amostra: "Amostra", mudancas: "Mudanças", auditoria: "Auditoria", guia: "Guia" }[aba]}${UF ? `, ${NOME_UF[UF] || ""}` : ""} | NossoCAR`; for (const a of document.querySelectorAll("#nav a")) a.hash === "#" + aba ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); if (aba === "credito") paisCredito(); if (!man) return; if (aba === "mudancas") { verFila(); verMudancas() } if (aba === "auditoria") verDiario(); if (aba === "carteira") pintaCarteira(); if (aba === "mapa") M?.redesenha() }
const inteiro = t => { try { return decodeURIComponent(t) } catch { return t } };        // um endereço cortado no meio não confere, mas também não quebra a página
addEventListener("hashchange", () => { const c = /^#c=(.+)/.exec(location.hash); if (c) { conferirQR(inteiro(c[1])); return } rota(); if (aba !== "mapa") { M?.girar(false); $("v-" + aba).scrollTop = 0 } });
new ResizeObserver(() => { if (M && $("v-mapa").clientWidth) { clearTimeout(margens.t); margens.t = setTimeout(() => margens(0), 120) } }).observe($("v-mapa"));
addEventListener("claude:export", e => res?.itens && e.detail.setRows("#lista", res.itens.map(([r, i]) => ({ Código: N.codigo(r.ibge, r.cod[i]), Município: r.nome, Situação: N.NOME_SIT[N.SIT[r.sit[i]]], Área: ha(r.area_m2[i]) }))));
async function toque(o) {
  if (o.perdeu) { M = null; $("detalhe").textContent = "O mapa parou neste aparelho. A lista e as outras abas continuam funcionando."; return }
  if (guia) return; if (q.municipio !== o.m.ibge) { q.municipio = o.m.ibge; consultar(); topo(); return }
  if (o.i != null) { const r = await pega(`municipios/${o.m.ibge}.json`); abrir(N.codigo(o.m.ibge, r.cod[o.i])) }
}
/* ---------- com quem está a bola: o órgão, o dono ou ninguém ---------- */
let bola = null;
const mostraEtapas = () => { const vale = bola && !q.municipio && !q.sit.length && !q.porte.length && !q.alerta && q.min == null && q.max == null && !q.mudou; vale ? etapas(bola) : $("etapas").hidden = true };
function etapas(e) {
  const t = e.reduce((a, b) => a + b, 0), f = [["Com o órgão ambiental", "espera ou passa por análise", "ceu"], ["Com o dono", "foi analisado e tem notificação ou regularização a atender", "PE"], ["Com ninguém", "análise concluída", "ok"], ["Cancelado", "", "CA"]];
  $("etapas").hidden = !t; if (!t) return; $("etapas").innerHTML = `<h3 role="heading" aria-level="2">Quem precisa agir</h3><div class="trilho" role="img" aria-label="${f.map((x, i) => `${x[0]}: ${nf(e[i] / t * 100, 1)}%`).join("; ")}">${f.map((x, i) => `<i style="flex:${e[i]};background:var(--${x[2]})"></i>`).join("")}</div>` + f.map((x, i) => `<p><i style="background:var(--${x[2]})"></i><b class="num">${nf(e[i])}</b> ${x[0].toLowerCase()}${x[1] ? `<span class="sub">, ${x[1]}</span>` : ""}</p>`).join("");
}
/* ---------- crédito rural: a regra do banco, imóvel por imóvel, em qualquer estado ---------- */
const C = Credito, indices = () => indices.p ??= Promise.allSettled(Object.keys(REGIOES).map(r => fetch(`../../dados-${r}/indice.json`).then(x => x.ok ? x.json() : []).then(l => l.filter(e => REGIOES[r].includes(e.uf.toLowerCase()))))).then(l => l.flatMap(x => x.value || [])).then(l => (l.length || (indices.p = null), l));
const SOLTO = !UF && !BR, creditos = new Map(), municipiosC = new Map();
const baseDe = uf => SOLTO ? BASE : regiaoDe(uf) + uf + "/", junto = (m, k, f) => { if (!m.has(k)) m.set(k, f().catch(e => { m.delete(k); throw e })); return m.get(k) };
const creditoUF = uf => junto(creditos, uf, async () => { const r = await fetch(baseDe(uf) + "credito.json"); if (r.status === 404) return null; if (!r.ok) throw Error(r.status); return r.json() });
/* O arquivo inteiro do município, conferido contra a impressão digital do índice. */
const creditoMun = (uf, ibge) => junto(municipiosC, uf + ibge, async () => {
  const c = await creditoUF(uf), i = c ? c.municipios.findIndex(m => m[0] === ibge) : -1; if (i < 0) return null;
  const h = c.municipios[i][1], r = await fetch(SOLTO ? `${BASE}credito/${ibge}.json` : `${baseDe(uf)}c/${i}.json.gz?h=${h.slice(0, 12)}`); if (!r.ok) throw Error(r.status);
  const t = SOLTO ? await r.text() : await new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).text(); if (N.sha256(t) !== h) throw Error("arquivo alterado"); return { ...JSON.parse(t), ibama: c.total.ibama_em, medido: c.total.medido, app: !!c.total.recompor, datas: C.datas(c, atual, man) };
});
let credito = null;
const listaPontos = p => p.map(x => `<li><span class="m ${x.quando === "agora" ? "ruim" : /^\d/.test(x.quando) ? "aviso" : "neutro"}">${x.quando && x.quando !== "saber" ? "!" : "·"}</span><span><b>${esc(x.titulo)}</b><br><span class="sub">${esc(x.texto)} <span style="white-space:nowrap">MCR 2-9, item ${x.item}.</span></span></span></li>`).join("");
async function conferirCredito() {
  const cods = N.lerLista($("r-lista").value), t = $("r-titulo"); $("r-saida").hidden = false; $("r-contas").innerHTML = $("r-itens").innerHTML = $("r-acoes").innerHTML = $("r-sub").textContent = "";
  if (!cods.length) { t.textContent = "Não encontrei nenhum código do CAR"; $("r-sub").textContent = "Um código tem esta forma: SC-4209102 seguido de um traço e 32 letras e números."; return }
  t.textContent = "Conferindo…"; const fora = {}; if (!SOLTO) for (const m of await indices()) for (const c of m.fora || []) fora[c] = m.uf.toLowerCase();
  const grupos = {}, itens = []; for (const c of cods) (grupos[(fora[c] || c.slice(0, 2).toLowerCase()) + c.slice(3, 10)] ??= []).push(c); const ks = Object.keys(grupos); let k = 0, falhou = 0;
  const um = async () => { while (ks.length) { const g = ks.shift(), uf = g.slice(0, 2); let a = null; try { a = NOME_UF[uf] ? await creditoMun(uf, g.slice(2)) : null; for (const c of grupos[g]) itens.push({ codigo: c, r: a && C.achar(a, c) }) } catch { falhou += grupos[g].length } t.textContent = `Conferindo ${++k} de ${Object.keys(grupos).length} municípios…` } };
  await Promise.all([um(), um(), um(), um(), um(), um()]); const pos = new Map(cods.map((c, i) => [c, i])); itens.sort((a, b) => pos.get(a.codigo) - pos.get(b.codigo)); credito = itens; pintaCredito(falhou); $("r-saida").scrollIntoView({ behavior: "smooth" });
}
function pintaCredito(falhou) {
  const g = { agora: [], documento: [], saber: [], nada: [], fora: [] }; for (const x of credito) g[C.grupo(x.r)].push(x); const n = credito.length, com = g.agora.length + g.documento.length;
  $("r-titulo").textContent = n === 1 && !com ? (g.saber.length ? "Nada para conferir, só uma informação" : g.nada.length ? "Nada consta neste imóvel" : "Este código não está na base") : com ? `${nf(com)} de ${nf(n)} ${n > 1 ? "imóveis" : "imóvel"} com ponto para conferir` : g.fora.length === n ? `Nenhum dos ${nf(n)} códigos está na base` : g.fora.length || g.saber.length ? `Nada para conferir em ${nf(n - g.fora.length)} ${n - g.fora.length > 1 ? "imóveis" : "imóvel"}` : `Nada consta nos ${nf(n)} imóveis`;
  $("r-sub").textContent = `São fatos públicos, não uma decisão de crédito.${falhou ? ` ${nf(falhou)} ${falhou > 1 ? "códigos não puderam" : "código não pôde"} ser lidos: verifique a conexão e tente de novo.` : ""}`;
  $("r-contas").innerHTML = [[g.agora, "para conferir já", "SU"], [g.documento, "vão precisar de documento", "PE"], [g.saber, "bom saber", "ceu"], [g.nada, "nada consta", "ok"], [g.fora, "não estão na base", "CA"]].filter(x => x[0].length).map(([l, r, c]) => `<div><b class="num" style="color:var(--${c})">${nf(l.length)}</b><span>${r}</span></div>`).join("");
  const linha = x => { const p = x.r ? C.pontos(x.r).filter(y => y.quando) : []; return `<li><button class="linha" style="grid-template-columns:1fr" data-c="${x.codigo}"><span>${p.length ? p.map(y => `<i style="background:var(--${{ agora: "SU", saber: "ceu" }[y.quando] || "PE"})"></i>${esc(y.titulo)}${/^\d/.test(y.quando) ? `, a partir de ${C.dia(y.quando)}` : ""}`).join("<br>") : x.r ? "<i style='background:var(--ok)'></i>Nada consta" : "Não está na base publicada"}<br><span class="sub">${NOME_UF[x.codigo.slice(0, 2).toLowerCase()] || "estado desconhecido"} · final ${x.codigo.slice(-6)}</span></span></button></li>` };
  $("r-itens").innerHTML = [...g.agora, ...g.documento, ...g.saber, ...g.fora].map(linha).join("") + (g.nada.length ? com || g.saber.length || g.fora.length ? `<li><details><summary>${nf(g.nada.length)} sem nada</summary><ul style="list-style:none;padding:0;margin:0">${g.nada.map(linha).join("")}</ul></details></li>` : g.nada.map(linha).join("") : "");
  for (const b of $("r-itens").querySelectorAll("button")) b.onclick = () => { const x = credito.find(y => y.codigo === b.dataset.c), p = x.r ? C.pontos(x.r) : []; $("f-nome").textContent = "Imóvel final " + x.codigo.slice(-6); semVista(); $("f-corpo").innerHTML = `<h2 style="margin-top:18px;font-size:30px">${x.r ? p.some(y => y.quando && y.quando !== "saber") ? "O que o banco vai olhar" : p.some(y => y.quando) ? "Bom saber" : "Nada consta" : "Não está na base"}</h2>${x.r ? `<p style="margin-top:8px">${N.NOME_SIT[x.r.sit]}, ${C.PRAZOS[x.r.porte][0].toLowerCase()}.</p><ol class="passos">${listaPontos(p) || "<li><span class='m'>✓</span><span>Nenhum dos cruzamentos públicos aponta algo neste imóvel.</span></li>"}</ol>` : "<p style='margin-top:8px'>Confira se o código está completo.</p>"}<p style="margin-top:16px"><code>${x.codigo}</code></p>${x.r && !SOLTO ? `<p style="margin-top:16px"><a href="?uf=${x.codigo.slice(0, 2).toLowerCase()}&q=${x.codigo}">Ver o imóvel no mapa, com desenho e histórico</a></p>` : ""}`; $("ficha").showModal() };
  const a = $("r-acoes"), bt = (t, f) => { const b = document.createElement("button"); b.textContent = t; b.onclick = f; a.append(b) }; a.innerHTML = ""; bt("Copiar em CSV", e => copiar(C.csv(credito), e.target));
}
async function exemploCredito() {
  $("r-exemplo").disabled = true; try { const ufs = SOLTO ? [man.uf.toLowerCase()] : UF ? [UF] : ["pa", "ba", "mt", "mg", "sc", "ma", "rs"], l = await Promise.all(ufs.map(u => creditoUF(u).catch(() => null))); $("r-lista").value = l.flatMap(c => c?.exemplos || []).join("\n") } finally { $("r-exemplo").disabled = false } if ($("r-lista").value) await conferirCredito();
}
const faltam = d => { const n = Math.ceil((new Date(d + "T00:00:00-03:00") - Date.now()) / 864e5); return n > 1 ? `faltam ${nf(n)} dias` : n === 1 ? "falta 1 dia" : "já vale" };
async function paisCredito() {
  if (!$("r-pais").hidden) return; const l = SOLTO ? [] : (await indices()).filter(m => m.credito); if (!l.length) return; const s = f => l.reduce((t, m) => t + f(m.credito), 0), ac = [0, 1, 2, 3].map(i => s(c => c.acima[i])), tot = ac.reduce((a, b) => a + b), c = ["iguais", "so_inpe", "so_nossocar"].map(k => s(x => x.conferencia[k])), onde = l.length === 27 ? "no país" : `em ${l.length} ${l.length > 1 ? "estados" : "estado"}`;
  $("r-p-titulo").textContent = `${nf(tot)} imóveis ${onde} passam do limite e vão precisar de documento para o crédito`; $("r-p-texto").textContent = "O INPE publica a lista de quem entra na primeira data, os imóveis acima de 15 módulos fiscais. Fizemos a mesma conta para todos os tamanhos, para o pequeno produtor saber agora e não no balcão do banco.";
  $("r-barras").innerHTML = C.PRAZOS.map(([n, d], i) => `<div class="regra" style="grid-template-columns:6.4em 1fr auto"><b class="num">${nf(ac[i])}</b><span>${n}</span><span class="sub" style="text-align:right">${C.dia(d)}<br>${faltam(d)}</span></div>`).join("");
  $("r-prova").textContent = `Prova da conta: nos imóveis acima de 15 módulos, ${nf(c[0] / (c[0] + c[1] + c[2]) * 100, 1)}% dos resultados coincidem com a lista oficial (${nf(c[0])} iguais, ${nf(c[1])} só na lista do INPE e ${nf(c[2])} só na nossa), comparando os mesmos anos. As divergências estão publicadas em cada estado.`;
  $("r-uniao").textContent = `Além disso, ${nf(s(x => x.temas[4]))} tocam terras da União. Sozinho, isso não impede o crédito.`; const R = l.every(m => m.credito.restricoes) ? [0, 1, 2, 3, 4, 5, 6, 7].map(i => s(x => x.restricoes[i] || 0)) : null, sic = s(x => x.temas[3]);
  $("r-temas").innerHTML = [...C.TEMAS.slice(0, 3).map(([n], i) => [n, s(x => x.temas[i])]), ...(R ? [["Embargo na lista do Ibama", R[0]], ["Floresta pública sem destinação", R[2]]] : [[C.TEMAS[3][0], sic]])].map(([n, v]) => `<div><b class="num" style="font-size:28px">${nf(v)}</b><span>${n}</span></div>`).join("");
  if (R) $("r-uniao").textContent = `Na lista do Ibama achamos ${nf(R[0])} imóveis, e ${nf(R[4])} deles não têm marca de embargo no Sicar.${R[6] ? ` Quando todos os embargos são de 2017 em diante, o Sicar marca só ${nf(R[7])} de ${nf(R[6])} imóveis.` : ""} ` + $("r-uniao").textContent; $("r-pais").hidden = false;
}
$("r-ir").onclick = conferirCredito; $("r-exemplo").onclick = exemploCredito; $("r-arquivo").onchange = async e => { const f = e.target.files[0]; if (f) { $("r-lista").value = await f.text(); await conferirCredito() } };
/* ---------- Brasil: um quadrado de 0,25 grau por bloco; cada estado abre a própria base ---------- */
async function brasil() {
  const ufs = (await indices()).map(e => ({ ...e, nomes: e.ibges ? e.nomes.filter((_, i) => siglaDe(e.ibges[i]) === e.uf) : e.nomes, ibge: e.uf.toLowerCase(), nome: NOME_UF[e.uf.toLowerCase()], n: e.total })), soma = f => ufs.reduce((s, m) => s + f(m), 0);
  if (!ufs.length) { $("titulo").textContent = "Os estados não carregaram"; $("detalhe").textContent = "Verifique a conexão e recarregue a página."; return }
  const abre = (uf, frase) => location.href = `?uf=${uf}${frase ? "&q=" + encodeURIComponent(frase) : ""}`, tot = soma(m => m.total), fila = soma(m => m.fila.reduce((a, b) => a + b, 0)), falta = 27 - ufs.length;
  document.body.classList.add("brasil"); for (const i of ["tempo", "simulado"]) $(i).hidden = true; document.querySelector("details.filtros").hidden = true;
  $("titulo").textContent = `${nf(tot)} imóveis em ${ufs.length === 27 ? "todo o Brasil" : ufs.length === 1 ? ufs[0].nome : ufs.length + " estados"}`; $("detalhe").textContent = `Toque em um estado para entrar.${falta ? ` ${falta > 1 ? `Os outros ${falta} entram` : "O último entra"} na próxima atualização.` : ""}`;
  $("kpis").innerHTML = [[nf(fila / tot * 100) + "%", "esperam análise"], [nf(soma(m => m.fila[3] + m.fila[4])), "esperam há 5 anos ou mais"], [nf(soma(m => m.area_m2) / 1e10) + " mi ha", "de área declarada"], [nf(ufs.every(m => m.ibges) ? new Set(ufs.flatMap(m => m.ibges)).size : soma(m => m.municipios)), "municípios"]].map(k => `<div><b class="num">${k[0]}</b><span>${k[1]}</span></div>`).join("");
  $("legenda").innerHTML = N.SIT.map(s => `<span><i style="background:var(--${s})"></i>${N.NOME_SIT[s]}</span>`).join("") + "<span class='sub' style='flex-basis:100%'>Cada bloco é um quadrado de uns 28 km. <span id='l-altura'>Altura: espera média por análise.</span> Cor: a situação mais comum.</span>";
  if (ufs.every(m => m.etapas)) etapas([0, 1, 2, 3, 4].map(i => soma(m => m.etapas[i]))); if (ufs.some(m => m.ibge === "ba")) $("etapas").insertAdjacentHTML("beforeend", `<p class="sub">É a etapa que consta na base nacional. A Bahia usa cadastro próprio, o CEFIR, e aparece quase inteira na fila.</p>`);
  const cr = ufs.filter(m => m.credito), doc = cr.reduce((s, m) => s + m.credito.acima.reduce((a, b) => a + b), 0); if (doc) $("etapas").insertAdjacentHTML("beforeend", `<div class="satelite" style="margin-top:16px"><b>Crédito rural: a regra muda em 06/04/2027</b><p style="margin:6px 0 10px">Em ${nf(doc)} imóveis, o satélite viu desmatamento acima do limite depois de julho de 2019. Para o crédito, o banco vai pedir documento.</p><button class="forte" id="vai-credito">Conferir imóveis</button></div>`), $("vai-credito").onclick = () => location.hash = "credito";
  $("lista").innerHTML = [...ufs].sort((a, b) => b.n - a.n).map(m => `<li><button class="linha" style="grid-template-columns:5em 1fr auto" data-u="${m.ibge}"><b class="num">${nf(m.n)}</b><span>${esc(m.nome)}<br><span class="sub">base de ${dia(m.data)}</span></span><span class="sub">${nf(m.fila.reduce((a, b) => a + b, 0) / m.n * 100)}% na fila</span></button></li>`).join(""); for (const b of $("lista").querySelectorAll("button")) b.onclick = () => abre(b.dataset.u);
  $("exemplos").innerHTML = `<button type="button" class="forte" id="ver-demo">Ver demonstração</button>` + [...ufs].sort((a, b) => b.n - a.n).slice(0, 6).map(m => `<button type="button" data-u="${m.ibge}">${esc(m.nome)}</button>`).join(""); $("ver-demo").onclick = () => location.href = `?uf=${[...ufs].sort((a, b) => b.publicacao - a.publicacao)[0].ibge}&demo=1`; for (const b of $("exemplos").querySelectorAll("[data-u]")) b.onclick = () => abre(b.dataset.u);
  $("selo").classList.add("ok"); $("selo").lastElementChild.textContent = `${ufs.length} ${ufs.length > 1 ? "bases publicadas" : "base publicada"}`; $("selo").onclick = null; $("custo").textContent = "Cada estado tem o próprio diário público e as próprias provas.";
  /* código -> estado; município -> estado (pergunta qual, se o nome se repete); nome do estado -> estado */
  $("form").onsubmit = e => {
    e.preventDefault(); $("q").blur(); const t = $("q").value, c = N.lerLista(t)[0], L = " " + Pergunta.limpa(t) + " ", tem = n => L.includes(" " + Pergunta.limpa(n) + " ");
    if (c) return abre(ufs.find(m => m.fora?.includes(c))?.ibge || c.slice(0, 2).toLowerCase(), c); const es = ufs.filter(m => tem(m.nome)).sort((a, b) => b.nome.length - a.nome.length)[0], nomes = ufs.flatMap(m => (es && es !== m ? [] : m.nomes).filter(tem).map(n => [n, m])).filter(([n]) => !es || Pergunta.limpa(n) !== Pergunta.limpa(es.nome)), maior = Math.max(0, ...nomes.map(x => x[0].length)), ach = nomes.filter(x => x[0].length === maior);
    if (ach.length === 1) return abre(ach[0][1].ibge, t); if (es && !ach.length) return abre(es.ibge, t);
    $("entendi").innerHTML = ach.length ? `<span class="sub">Há ${ach.length} municípios com esse nome. Em qual estado?</span>` + ach.map(([, m]) => `<button class="chip" data-u="${m.ibge}">${esc(m.nome)}</button>`).join("") : "<span class='sub'>Diga também o estado ou o município. Exemplo: acima de 1.000 ha em Santarém.</span>"; for (const b of $("entendi").querySelectorAll("button")) b.onclick = () => abre(b.dataset.u, t);
  };
  const m3 = criarMapa(o => o.perdeu ? M = null : abre(o.m.ibge)); if (!m3) { $("v-mapa").classList.add("sem3d"); $("botoes").hidden = true; return }
  const dono = new Map(); for (const m of ufs) for (const x of m.quadros) { const k = x[0] + "," + x[1], a = dono.get(k); if (!a || a[1][2] < x[2]) dono.set(k, [m, x]) }
  const p = {}; for (const [m, [x, y, , s, e]] of dono.values()) { const a = x / 4 + .006, b = y / 4 + .006, l = .238; (p[m.ibge] ??= []).push([[[a, b], [a + l, b], [a + l, b + l], [a, b + l], [a, b]], s, e, 0, 0]) }
  m3.cores({ sit: N.SIT.map(rgb), terra: rgb("terra"), ceu: rgb("ceu"), texto: cor("texto"), fraco: cor("fraco") }); m3.carregar(p, { municipios: ufs, brasil: true }); M = m3; margens(0); M.crescer();
}
/* Sem gráficos 3D, ou se eles falharem no meio, o mapa é pintado plano. Uma tela que já foi do WebGL não aceita outro uso: é trocada por uma nova. */
function criarMapa(aviso) {
  let m = null; try { m = Mapa3D($("cena"), $("rotulos"), aviso) } catch (e) { console.error(e); const t = $("cena"); t.replaceWith(t.cloneNode()); try { m = Mapa3D($("cena"), $("rotulos"), aviso, true) } catch (e) { console.error(e) } }
  if (m?.chapa) { $("b-3d").hidden = true; $("cena").setAttribute("aria-label", "Mapa visto de cima. A mesma informação está na lista ao lado."); const l = $("l-altura"); if (l) l.textContent = "Mais claro: mais anos de espera por análise. Este aparelho não tem gráficos 3D, por isso o mapa é plano." }
  return m;
}
/* Depois da primeira visita o site abre sem internet. Na página do país, guarda também os resumos das regiões. */
const guardarSite = () => { if (self !== top || !("serviceWorker" in navigator) || !isSecureContext) return; if (BR) navigator.serviceWorker.addEventListener("controllerchange", () => { for (const r in REGIOES) fetch(`../../dados-${r}/indice.json`).catch(() => {}) }, { once: true }); navigator.serviceWorker.register("sw.js").catch(() => {}) };
async function iniciar(guardado) {
  if (BR) return brasil().finally(guardarSite); if (UF) { $("volta-br").hidden = false }
  try { atual = await pega("atual.json"); manTxt = await pega(`publicacoes/${n6(atual.publicacao)}.json`, "txt"); man = JSON.parse(manTxt); for (const m of man.municipios) { const s = siglaDe(m.ibge); if (s !== man.uf) m.nome += ` (código ${s})` } linhas = (await pega("diario.txt", "txt")).trim().split("\n"); diario = linhas.map(l => JSON.parse(l)); if (UF) { lotes = (await pega("lotes.json")).lotes; pega("resumo.json").then(r => { bola = r.etapas; mostraEtapas() }).catch(() => 0) } } catch { $("titulo").textContent = "A publicação não carregou"; $("detalhe").textContent = "Verifique a conexão e recarregue a página."; return }
  if (man.nota) $("simulado").textContent = man.nota; $("simulado").hidden = !man.simulado && !man.nota; const op = (l, z) => `<option value="">${z}</option>` + l.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("");
  $("f-mun").innerHTML = op(man.municipios.map(m => [m.ibge, m.nome]).sort((a, b) => a[1].localeCompare(b[1], "pt")), "Todos"); $("f-sit").innerHTML = op(N.SIT.map(s => [s, N.NOME_SIT[s]]), "Todas"); $("f-porte").innerHTML = op(N.PORTES.map((p, i) => [i, p]), "Todos"); $("f-alerta").innerHTML = op([["*", "Qualquer alerta"], ...REGRAS.map(r => [r, REGRA[r][0]])], "Tanto faz"); for (const k of ["mun", "sit", "porte", "alerta"]) $("s-" + k).innerHTML = $("f-" + k).innerHTML; sincronizaAmostra();
  $("c-desde").innerHTML = `<option value="0">primeira publicação</option>` + diario.filter(d => d.resultado === "publicada" && d.publicacao > 1 && d.publicacao < man.publicacao).map(d => `<option value="${d.publicacao}">publicação ${d.publicacao}, de ${dia(d.data)}</option>`).join("");
  $("exemplos").innerHTML = `<button type="button" class="forte" id="ver-demo">Ver demonstração</button>` + sugestoes().map(t => `<button type="button" data-p>${esc(t)}</button>`).join(""); for (const b of $("exemplos").querySelectorAll("[data-p]")) b.onclick = () => perguntar(b.textContent); $("ver-demo").onclick = guiar;
  $("legenda").innerHTML = N.SIT.map(s => `<span><i style="background:var(--${s})"></i>${N.NOME_SIT[s]}</span>`).join("") + "<span class='sub' style='flex-basis:100%'><span id='l-altura'>Altura: anos de espera por análise.</span><span id='l-parte'></span></span>";
  $("perfis").innerHTML = `<h3>Municípios com perfil parecido</h3><p class="sub">Agrupados automaticamente por tamanho dos imóveis, pendências e alertas.</p><div class="duas">${man.grupos.map((g, i) => [g, man.municipios.filter(m => m.grupo === i)]).filter(x => x[1].length).map(([g, ms]) => `<div><b>${esc(g)}</b><div class="fila" style="margin-top:8px">${[...ms].sort((a, b) => b.n - a.n).slice(0, 16).map(m => `<button class="chip" data-i="${m.ibge}">${esc(m.nome)}</button>`).join("")}</div>${ms.length > 16 ? `<p class="sub" style="margin-top:8px">E mais ${ms.length - 16} municípios.</p>` : ""}</div>`).join("")}</div>`; for (const b of $("perfis").querySelectorAll("button")) b.onclick = () => irMunicipio(b.dataset.i);
  $("regras").innerHTML = REGRAS.map(r => `<div class="regra"><b class="num">${nf(man.regras[r])}</b><span><b>${REGRA[r][0]}</b><br><span class="sub">${REGRA[r][1]}</span></span><button data-r="${r}">Ver</button></div>`).join(""); for (const b of $("regras").querySelectorAll("button")) b.onclick = () => { q = { ...vazio(), alerta: b.dataset.r }; $("q").value = ""; location.hash = "mapa"; consultar(); topo() };
  fetch("desempenho.json").then(r => r.ok ? r.json() : null).then(d => { if (d) $("escala").innerHTML = `<h3>${esc(d.titulo)}</h3><p class="sub">${esc(d.nota)}</p><div class="medidas">${d.medidas.map(m => `<div><b class="num">${esc(m[0])}</b>${esc(m[1])}</div>`).join("")}</div>` }).catch(() => {});
  if (self === top && /^http/.test(location.protocol)) { $("cmd").textContent = "python -m nossocar verificar " + origem(); $("cmd-carteira").textContent = $("cmd-carteira").textContent.replace("https://ENDERECO-DO-SITE", origem()) }
  pontosTempo();
  /* A busca não espera pelo mapa: ele chega depois, por conta própria. */
  const m3 = criarMapa(toque);
  if (!m3) { $("v-mapa").classList.add("sem3d"); $("botoes").hidden = true }
  else { $("v-mapa").classList.add("chegando"); pega("panorama.json").then(p => {
    m3.cores({ sit: N.SIT.map(rgb), terra: rgb("terra"), ceu: rgb("ceu"), texto: cor("texto"), fraco: cor("fraco") }); pan = p;
    const n = Object.values(p).reduce((s, l) => s + l.length, 0); if (n < man.total * .95) $("l-parte").textContent = ` No estado, o mapa desenha os ${nf(n)} maiores; entre num município para ver todos.`;
    m3.carregar(p, man); M = m3; margens(0); M.crescer(); voouPara = q.municipio; if (q.municipio) { M.voar(q.municipio, 0); detalhar(q.municipio) } destacar();
  }).catch(e => { console.error(e); $("v-mapa").classList.add("sem3d"); $("botoes").hidden = true }).finally(() => $("v-mapa").classList.remove("chegando")) }
  const pedida = new URLSearchParams(location.search).get("q"); if (pedida) { $("q").value = pedida; q = entende(pedida) } else if (guardado?.q) { q = { ...vazio(), ...guardado.q }; $("q").value = guardado.frase || "" } await consultar(); rota(); const lido = /^#c=(.+)/.exec(location.hash); if (lido) conferirQR(inteiro(lido[1]));
  /* A corrente é conferida sozinha a cada visita. */
  const r = await N.conferirDiario(linhas), ok = r.ok.every(Boolean) && r.fim === atual.diario && N.hex(await N.sha(manTxt)) === atual.manifesto; $("selo").classList.toggle("ok", ok); $("selo").lastElementChild.textContent = ok ? `Íntegro: ${diario.length} ${diario.length > 1 ? "execuções conferidas" : "execução conferida"}` : "Atenção: o diário não confere";
  const [linha, quando] = atual.carimbos?.at(-1) || []; if (linha) { const b = new Uint8Array(await (await fetch(`${BASE}carimbos/${n6(linha)}.tsr`)).arrayBuffer()), bate = await N.lerCarimbo(b, linhas[linha - 1]) === quando; $("a-carimbo").textContent = bate ? `Carimbo externo de ${new Date(quando).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })} (horário de Brasília): uma autoridade independente assinou que este diário já existia nessa hora.` : "O carimbo externo não confere com o diário." }
  if (new URLSearchParams(location.search).has("demo")) { history.replaceState(null, "", `?uf=${UF}`); guiar() }
  guardarSite();
}
rota(); const hot = window.claude?.hot; hot?.snapshot?.(() => ({ q, frase: $("q").value })); hot?.ready ? hot.ready(iniciar) : iniciar(hot?.data);
window.nossoCAR = { get mapa() { return M }, guiar };
}
