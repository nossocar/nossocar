"use strict";
/* O diário do CAR: um dia do país, ou de um estado, contado com os arquivos que cada região publica (ver nossocar/novidades.py). */
const Diario = (() => {
  const no = typeof module !== "undefined", R = no ? require("./resposta.js") : Resposta, N = no ? require("./nucleo.js") : Nucleo;
  const num = n => n.toLocaleString("pt-BR"), quantos = (n, um, muitos) => `${num(n)} ${n === 1 ? um : muitos}`, SIT = { AT: "Ativo", PE: "Pendente", SU: "Suspenso", CA: "Cancelado" };
  const junta = l => l.length < 2 ? l[0] || "" : l.slice(0, -1).join(", ") + " e " + l.at(-1);
  /* Soma os estados de um dia. Um estado pode ter duas publicações no mesmo dia. */
  function somar(entradas) {
    const t = { ufs: new Set(), novo: [0, 0], saiu: [0, 0], cancelado: [0, 0], situacao: {}, mudaram: 0, analisados: 0, sem_pendencia: 0, voltaram: 0, conferir: 0, documento: 0, redesenho: [0, 0, 0], embargo: [0, 0], derrubada: [0, 0], fora_n: 0, fora: [], municipios: [], de: null };
    for (const e of entradas) {
      const m = v => R.noElipsoide(v, e.uf, e.data);      // só o que foi medido na terra que saiu; as áreas dos imóveis sempre foram no elipsoide
      t.ufs.add(e.uf); for (const k of ["novo", "saiu", "cancelado", "redesenho", "embargo", "derrubada"]) (e[k] || []).forEach((v, i) => t[k][i] += i && (k === "embargo" || k === "derrubada") ? m(v) : v); for (const k of ["analisados", "sem_pendencia", "voltaram", "fora_n"]) t[k] += e[k];
      for (const [k, n] of Object.entries(e.situacao)) { t.situacao[k] = (t.situacao[k] || 0) + n; t.mudaram += n } t.conferir += e.novos.conferir; t.documento += e.novos.documento; t.de = !t.de || e.de < t.de ? e.de : t.de;
      t.fora.push(...e.fora.map(f => ({ uf: e.uf, cod: f[0], nome: f[1], embargo: m(f[2]), ficou: m(f[3]), derrubada: m(f[4]), anos: f[5], antes: f[6], depois: f[7], saiu: f[8], desenho: f[9] }))); t.municipios.push(...e.municipios.map(([nome, ibge, n]) => ({ uf: e.uf, nome, ibge, n })));
    }
    t.fora.sort((a, b) => b.embargo - a.embargo || b.derrubada - a.derrubada || (a.cod < b.cod ? -1 : 1)); t.municipios.sort((a, b) => b.n - a.n || (a.ibge < b.ibge ? -1 : 1)); return t;
  }
  /* A frase que abre o dia. */
  function frase(t) {
    const p = [t.novo[0] && quantos(t.novo[0], "cadastro novo", "cadastros novos"), t.redesenho[0] && quantos(t.redesenho[0], "contorno refeito", "contornos refeitos"), t.mudaram && quantos(t.mudaram, "mudança de situação", "mudanças de situação"), t.analisados && quantos(t.analisados, "cadastro analisado", "cadastros analisados")].filter(Boolean);
    return p.length ? `${junta(p)}.` : "Nenhuma mudança registrada neste dia.";
  }
  /* O que havia na terra que ficou de fora de um imóvel. */
  function historia(f) {
    const p = []; if (f.embargo) p.push(`${R.hec(f.embargo)} com embargo do Ibama`); if (f.derrubada) p.push(`${R.hec(f.derrubada)} de derrubada vista por satélite ${f.anos.length > 1 ? `entre ${f.anos[0]} e ${f.anos.at(-1)}` : `em ${f.anos[0]}`}`);
    /* contorno que andou, sem encolher: dizer "passou de 80,7 para 80,6" esconderia o que aconteceu */
    const andou = f.depois != null && f.antes - f.depois < f.saiu / 2; return `${f.depois == null ? "" : andou ? `O contorno mudou de lugar, e ${R.hec(f.saiu)} ficaram de fora. ` : `O imóvel passou de ${R.hec(f.antes)} para ${R.hec(f.depois)}. `}Na terra que saiu há ${junta(p)}.`;
  }
  const passagens = t => Object.entries(t.situacao).sort((a, b) => b[1] - a[1]).map(([k, n]) => { const [a, d] = k.split(">"); return `${num(n)} de ${SIT[a] || a} para ${SIT[d] || d}` });
  /* Contorno de antes tracejado e o de agora cheio, no tamanho de um selo. */
  function selo(f, w = 116, h = 88) {
    if (!f.desenho) return ""; const [a, d] = f.desenho.map(t => t ? N.decodificar(t, 5) : []), pts = [...a, ...d].flatMap(p => p[0]); if (!pts.length) return "";
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), x0 = Math.min(...xs), y1 = Math.max(...ys), k = Math.cos((y1 + Math.min(...ys)) / 2 * Math.PI / 180), lx = (Math.max(...xs) - x0) * k || 1e-9, ly = y1 - Math.min(...ys) || 1e-9, e = Math.min((w - 8) / lx, (h - 8) / ly), mx = (w - lx * e) / 2, my = (h - ly * e) / 2;
    const via = q => q.map(p => p.map(r => "M" + r.map(([x, y]) => `${((x - x0) * k * e + mx).toFixed(1)} ${((y1 - y) * e + my).toFixed(1)}`).join("L") + "Z").join("")).join("");
    return `<svg class="selo" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path class="${f.embargo ? "emb" : "der"}" d="${via(a)}"/><path class="agora" d="${via(d)}"/></svg>`;
  }
  /* De quantos estados é este dia. O que foi lido e não mudou conta como lido: não é atraso. */
  function alcance(ufs, iguais, nomes) {
    const q = (iguais || []).filter(u => !ufs.has(u)), n = ufs.size + q.length;
    return `${n === 27 ? "Os 27 estados" : `Até agora, ${quantos(n, "estado", "estados")} de 27`}${q.length ? `, ${q.length === 1 ? "um" : q.length} sem mudança (${q.map(u => nomes[u]).join(", ")})` : ""}`;
  }
  return { somar, frase, historia, passagens, selo, num, quantos, alcance };
})();
if (typeof module !== "undefined") module.exports = Diario;
else {
  const $ = s => document.querySelector(s), D = Diario, R = Resposta, esc = t => String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const REGIOES = ["norte", "nordeste", "bahia", "centro-oeste", "sudeste", "sul"], UFS = { AC: "Acre", AL: "Alagoas", AM: "Amazonas", AP: "Amapá", BA: "Bahia", CE: "Ceará", DF: "Distrito Federal", ES: "Espírito Santo", GO: "Goiás", MA: "Maranhão", MG: "Minas Gerais", MS: "Mato Grosso do Sul", MT: "Mato Grosso", PA: "Pará", PB: "Paraíba", PE: "Pernambuco", PI: "Piauí", PR: "Paraná", RJ: "Rio de Janeiro", RN: "Rio Grande do Norte", RO: "Rondônia", RR: "Roraima", RS: "Rio Grande do Sul", SC: "Santa Catarina", SE: "Sergipe", SP: "São Paulo", TO: "Tocantins" };
  const pega = (r, p) => fetch(`../dados-${r}/${p}`, { cache: "no-cache" }).then(x => x.ok ? x.json() : null), guardado = new Map(), num = D.num;
  const doDia = d => guardado.get(d) || guardado.set(d, Promise.all(REGIOES.map(r => onde.get(d)?.has(r) ? pega(r, `novidades/${d}.json`).catch(() => null) : null)).then(l => { const vistos = new Set(); return l.filter(Boolean).flat().filter(e => !vistos.has(e.uf) && vistos.add(e.uf)) })).get(d);
  const onde = new Map(), iguais = new Map(); let datas = [], dia = null, uf = "", quantosFora = 6, vez = 0;
  const linha = (n, nome, texto) => `<li><b>${num(n)}</b><div><strong>${nome}</strong>${texto ? `<span>${texto}</span>` : ""}</div></li>`;

  async function mostrar() {
    const eu = ++vez; $("#dia").textContent = R.longa(dia); const i = datas.indexOf(dia); for (const [id, k] of [["#antes", i + 1], ["#depois", i - 1]]) { const b = $(id), d = datas[k]; b.disabled = !d; b.dataset.d = d || "" }
    history.replaceState(null, "", `#${dia}${uf ? "-" + uf.toLowerCase() : ""}`); $("#tudo").setAttribute("aria-busy", "true"); const todos = await doDia(dia); if (eu !== vez) return;
    const l = uf ? todos.filter(e => e.uf === uf) : todos, t = D.somar(l), pais = D.somar(todos); $("#tudo").removeAttribute("aria-busy");
    $("#frase").textContent = l.length ? D.frase(t) : iguais.get(dia)?.includes(uf) ? `${UFS[uf]}: nada mudou neste dia.` : `${UFS[uf]} não teve publicação nova neste dia.`;
    const intervalo = t.de && (Date.parse(dia) - Date.parse(t.de)) / 864e5; $("#base").textContent = !l.length ? "" : `${uf ? UFS[uf] : D.alcance(t.ufs, iguais.get(dia), UFS)}, em comparação com ${intervalo > 1 && !uf ? "a leitura anterior de cada um" : R.longa(t.de)}.`;
    $("#tudo").hidden = !l.length; if (!l.length) return;
    /* a terra que ficou de fora */
    const lista = t.fora.slice(0, quantosFora); $("#fora-n").textContent = t.fora_n ? `${D.quantos(t.fora_n, "imóvel refez", "imóveis refizeram")} o contorno e ${t.fora_n === 1 ? "deixou" : "deixaram"} de fora ${[t.embargo[1] && `${R.hec(t.embargo[1])} com embargo do Ibama`, t.derrubada[1] && `${R.hec(t.derrubada[1])} onde o satélite viu derrubada depois de julho de 2008`].filter(Boolean).join(" e ")}.` : "Neste dia, nenhum contorno novo deixou de fora terra com embargo do Ibama ou com derrubada vista por satélite.";
    $("#fora").innerHTML = lista.map(f => `<li>${D.selo(f)}<div><a href="./#${f.cod}">${esc(f.nome)} (${f.uf})</a><p>${esc(D.historia(f))}</p></div></li>`).join(""); $("#legenda").hidden = !lista.some(f => f.desenho); $("#mais").hidden = t.fora.length <= quantosFora; $("#planilha").hidden = !t.fora.length; $("#cautela").hidden = !t.fora_n; $("#cabe").hidden = t.fora.length >= t.fora_n;
    /* os números */
    $("#numeros").innerHTML = [
      linha(t.novo[0], t.novo[0] === 1 ? "cadastro novo" : "cadastros novos", t.novo[0] ? `Somam ${R.hec(t.novo[1])}.${t.conferir ? ` ${D.quantos(t.conferir, "já entrou", "já entraram")} com algo para conferir, como embargo ou terra indígena.` : ""}` : ""),
      linha(t.redesenho[0], t.redesenho[0] === 1 ? "contorno refeito" : "contornos refeitos", t.redesenho[0] ? `Saíram ${R.hec(t.redesenho[1])} e entraram ${R.hec(t.redesenho[2])}.` : ""),
      linha(t.mudaram, t.mudaram === 1 ? "mudança de situação" : "mudanças de situação", D.passagens(t).slice(0, 4).join(", ") + (t.mudaram ? "." : "")),
      linha(t.analisados, t.analisados === 1 ? "cadastro analisado" : "cadastros analisados", `${t.analisados ? `O órgão ambiental deu uma resposta. ${t.sem_pendencia ? `Em ${num(t.sem_pendencia)}, sem pendência.` : "Todas pedem algo ao dono."}` : "Nenhum órgão ambiental deu resposta nova."}${t.voltaram ? ` Outros ${num(t.voltaram)} voltaram para a fila de análise.` : ""}`),
      linha(t.saiu[0] + t.cancelado[0], "saíram da base", t.saiu[0] + t.cancelado[0] ? `Somavam ${R.hec(t.saiu[1] + t.cancelado[1])}.` : "As saídas aparecem na conferência completa, feita uma vez por semana.")].join("");
    $("#muns").innerHTML = t.municipios.slice(0, 8).map(m => `<li><a href="./#${m.uf.toLowerCase()}-${m.ibge}">${esc(m.nome)} (${m.uf})</a><b>${num(m.n)}</b></li>`).join("");
    /* os estados, sempre com o país inteiro */
    const por = [...pais.ufs].map(u => ({ u, t: D.somar(todos.filter(e => e.uf === u)) })), max = Math.max(...por.map(x => x.t.novo[0] + x.t.redesenho[0] + x.t.mudaram + x.t.analisados), 1); por.sort((a, b) => b.t.fora_n - a.t.fora_n || b.t.redesenho[0] - a.t.redesenho[0]);
    $("#estados tbody").innerHTML = por.map(({ u, t }) => `<tr${u === uf ? " class=\"sel\"" : ""}><th scope="row"><button type="button" data-u="${u}">${UFS[u]}</button></th><td>${num(t.fora_n)}</td><td>${num(t.novo[0])}</td><td>${num(t.redesenho[0])}</td><td>${num(t.mudaram)}</td><td>${num(t.analisados)}</td></tr>`).join("");
    for (const b of document.querySelectorAll("[data-u]")) b.onclick = () => { uf = b.dataset.u === uf ? "" : b.dataset.u; $("#uf").value = uf; quantosFora = 6; mostrar(); $("#frase").scrollIntoView({ block: "center" }) };
  }
  for (const id of ["#antes", "#depois"]) $(id).onclick = e => { dia = e.currentTarget.dataset.d; quantosFora = 6; mostrar() };
  $("#uf").innerHTML = `<option value="">Brasil inteiro</option>${Object.entries(UFS).sort((a, b) => a[1].localeCompare(b[1], "pt")).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}`; $("#uf").onchange = e => { uf = e.target.value; quantosFora = 6; mostrar() };
  $("#mais").onclick = () => { quantosFora += 12; mostrar() };
  $("#planilha").onclick = async () => {
    const t = D.somar((await doDia(dia)).filter(e => !uf || e.uf === uf)), ha = v => v == null ? "" : (v / 1e4).toFixed(4).replace(".", ","), l = [["dia", "codigo", "municipio", "uf", "area_antes_ha", "area_depois_ha", "terra_que_saiu_ha", "com_embargo_ibama_ha", "embargo_que_continua_ha", "derrubada_apos_julho_2008_ha", "anos_da_derrubada"], ...t.fora.map(f => [dia, f.cod, f.nome, f.uf, ha(f.antes), ha(f.depois), ha(f.saiu), ha(f.embargo), ha(f.ficou), ha(f.derrubada), f.anos.join(" ")])];
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + l.map(x => x.map(c => /[;"\n]/.test(c) ? `"${String(c).replace(/"/g, '""')}"` : c).join(";")).join("\r\n")], { type: "text/csv" })); a.download = `nossocar-diario-${dia}${uf ? "-" + uf.toLowerCase() : ""}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5e3);
  };
  const dias = fetch("funcionamento.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : null).then(f => { for (const d of f?.dias || []) iguais.set(d.dia, d.iguais || []) }).catch(() => {});
  Promise.all([dias, ...REGIOES.map(r => pega(r, "novidades.json").catch(() => null).then(l => { for (const x of l || []) (onde.get(x.data) || onde.set(x.data, new Set()).get(x.data)).add(r) }))]).then(() => {
    datas = [...onde.keys()].sort().reverse(); if (!datas.length) { $("#frase").textContent = "O diário não carregou agora. Confira a internet e tente de novo."; return }
    const m = /^#(\d{4}-\d\d-\d\d)(?:-([a-z]{2}))?$/.exec(location.hash); uf = m?.[2] && UFS[m[2].toUpperCase()] ? m[2].toUpperCase() : ""; $("#uf").value = uf; $("#controles").hidden = false;
    /* abre no dia mais novo; se ele ainda está pela metade, a pessoa vê quantos estados já chegaram */
    dia = m && onde.has(m[1]) ? m[1] : datas[0]; mostrar();
  });
}
