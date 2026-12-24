"use strict";
/* A página que mostra o que já funciona e se confere na hora: cada prova é uma consulta de verdade, feita no aparelho de quem abriu. */
{
const $ = s => document.querySelector(s), N = Nucleo, num = n => n.toLocaleString("pt-BR"), seg = ms => ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} s`;
const REGIOES = { norte: "ac am ap pa ro rr to", nordeste: "al ba ce ma pb pe pi rn se", "centro-oeste": "df go ms mt", sudeste: "es mg rj sp", sul: "pr rs sc" }, API = "https://ilkkcruizmtrihkhbbyy.supabase.co/functions/v1/api";
const pega = async (u, como = "json") => { const r = await fetch(u, { cache: "no-store" }); if (!r.ok) throw Error(r.status); return r[como]() }, dia = d => d.split("-").reverse().slice(0, 2).join("/");
const PROVAS = {
  api: async () => { const t = performance.now(), r = await pega(API + "/imovel/SC-4200606-1231035B6AF549D687DE7A1B9CF7774F"); if (!r || typeof r !== "object") throw Error("vazia"); return `Respondeu agora em ${seg(performance.now() - t)}.` },
  diario: async () => { const l = (await Promise.all(Object.keys(REGIOES).map(r => pega(`../dados-${r}/novidades.json`)))).flat(), d = l.map(x => x.data).sort().at(-1), h = l.filter(x => x.data === d), s = k => h.reduce((a, x) => a + x[k], 0); return `Dia mais novo: ${dia(d)}, com ${num(s("novo"))} cadastros novos e ${num(s("redesenho"))} contornos refeitos.` },
  fresco: async () => { const D = await pega("funcionamento.json"), d = D.dias.filter(x => x.completo).at(-1); if (!d) throw Error("sem dia"); const h = Object.values(d.lidos).sort().at(-1); if (Date.now() - Date.parse(d.dia + "T12:00:00-03:00") > 60 * 36e5) throw Error(`a última leitura completa foi em ${dia(d.dia)}`); return `Os 27 estados foram lidos em ${dia(d.dia)}, até as ${h}: ${num(d.imoveis)} imóveis no lugar de 8,6 milhões.` },
  prova: async () => {
    const t = performance.now(), ufs = Object.values(REGIOES).join(" ").split(" "), uf = ufs[Math.floor(Math.random() * ufs.length)], b = `../dados-${Object.keys(REGIOES).find(r => REGIOES[r].split(" ").includes(uf))}/${uf}/`;
    const a = await pega(b + "atual.json"), txt = await pega(`${b}publicacoes/${String(a.publicacao).padStart(6, "0")}.json`, "text"), diario = await pega(b + "diario.txt", "text"), h = N.hex(await N.sha(txt)); if (h !== a.manifesto || !diario.includes(h)) throw Error("a impressão digital não bateu"); return `Estado sorteado: ${uf.toUpperCase()}. A impressão digital bateu com o diário, em ${seg(performance.now() - t)}.`;
  },
  base: async () => { const l = await Promise.all(Object.entries(REGIOES).flatMap(([r, u]) => u.split(" ").map(x => pega(`../dados-${r}/${x}/atual.json`).then(() => 1, () => 0)))), n = l.reduce((a, b) => a + b, 0); if (n < 27) throw Error(`só ${n} dos 27 estados responderam`); return "Os 27 estados responderam agora." }
};
$("#testar").onclick = async e => {
  const b = e.currentTarget, t = performance.now(); let certas = 0, feitas = 0; b.disabled = true; b.textContent = "Testando…"; const total = Object.keys(PROVAS).length;
  await Promise.all(Object.entries(PROVAS).map(async ([k, f]) => { const p = $(`[data-prova=${k}] .prova`); p.className = "prova"; p.textContent = "Testando…"; try { p.textContent = await f(); certas++ } catch (x) { p.classList.add("ruim"); p.textContent = `Não passou agora: ${/^[a-zà-ú]/.test(x.message) && !/fetch|network/i.test(x.message) ? x.message : "não respondeu"}.` } $("#placar").textContent = `${++feitas} de ${total} conferências feitas…` }));
  $("#placar").textContent = `${certas === total ? `As ${total} passaram` : `${certas} de ${total} passaram`}, em ${seg(performance.now() - t)}. O resultado de cada uma está na lista.`; b.disabled = false; b.textContent = "Testar de novo";
};
pega("carga.json").then(c => {
  if (!c.site?.length) return; const lim = c.site.filter(x => x.certas === x.consultas).at(-1), dado = new Date(c.feito).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }); $("#carga").hidden = $("#ver-carga").hidden = false;
  $("#carga-frase").textContent = lim ? `O site é feito de arquivos prontos, sem servidor para cair. Na prova de ${dado}, ${num(lim.pessoas)} pessoas usaram ao mesmo tempo e nenhuma consulta falhou.` : "O site é feito de arquivos prontos, sem servidor para cair.";
  $("#carga-como").innerHTML = `Em ${dado}, ${c.de} fez o papel de várias pessoas abrindo imóveis ao mesmo tempo, em municípios sorteados nos 27 estados. Cada uma abre um imóvel, lê por ${c.pausa[0]} a ${c.pausa[1]} segundos e abre outro. Uma consulta são sete arquivos, sem reaproveitar nada do que já foi baixado.`;
  $("#carga-t tbody").innerHTML = c.site.map(x => `<tr><th scope="row">${num(x.pessoas)}</th><td>${num(x.por_minuto)}</td><td>${num(x.certas)} de ${num(x.consultas)}</td><td>${seg(x.metade_ms)}</td><td>${seg(x["95_de_100_ms"])}</td></tr>`).join("");
  $("#carga-nota").innerHTML = `As pessoas simuladas saem todas de um computador só, e quem hospeda o site corta um computador que pede demais. Por isso a prova parou em ${num(c.site.at(-1).pessoas)} pessoas: não é o limite do site, é o que medimos.${c.sem_pausa ? ` Em outra prova, sem tempo de leitura, ele entregou <a href="${c.sem_pausa.execucao}" rel="noopener">${num(c.sem_pausa.consultas)} consultas em ${c.sem_pausa.segundos} segundos</a> sem falha, antes de cortar o computador que insistia.` : ""} A API, medida uma consulta por vez, respondeu metade em até ${seg(c.api.metade_ms)} e 95 de cada 100 em até ${seg(c.api["95_de_100_ms"])}. ${c.execucao ? `<a href="${c.execucao}" rel="noopener">Registro da medição</a> e ` : ""}<a href="https://github.com/nossocar/nossocar/blob/main/ferramentas/carga.py" rel="noopener">programa usado</a>, para quem quiser repetir.`;
}).catch(() => { });
}
