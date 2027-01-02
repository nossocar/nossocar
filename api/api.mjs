// A API de consulta do NossoCAR: um imóvel, um ponto ou um município filtrado, sem baixar a base inteira.
// Não tem banco próprio e não pergunta nada ao Sicar: lê os mesmos arquivos públicos que o site lê, confere a impressão digital e responde.
// As regras são as do site (web/credito.js, web/resposta.js, web/lugar.js, web/formatos.js), sem cópia.
const REGIOES = { norte: "ac am ap pa ro rr to", nordeste: "al ce ma pb pe pi rn se", bahia: "ba", "centro-oeste": "df go ms mt", sudeste: "es mg rj sp", sul: "pr rs sc" };
const UFS = Object.values(REGIOES).join(" ").split(" "), CODIGO = /^([A-Z]{2})-(\d{7})-[0-9A-F]{32}$/;
const AVISO = "Fatos públicos do Sicar, do Ibama e do Inpe. Não é decisão de crédito nem prova de irregularidade.";
// O do dia existe para que ninguém gaste sozinho o mês de todos: no pior caso, a API volta no dia seguinte. O da hora é por pessoa.
const TETO_MES = 1_000_000_000, TETO_DIA = 150_000_000, POR_HORA = 25_000_000, POR_MINUTO = 60, MAXIMO = 2000;

export class Erro extends Error { constructor(codigo, m, extra = {}) { super(m); this.codigo = codigo; this.extra = extra } }

export function criar({ N, C, R, L, F }, amb) {
  const guardados = new Map();
  /* arquivos pequenos ficam na memória por alguns minutos; os de município, só os últimos */
  const junto = (k, ms, f) => { const g = guardados.get(k); if (g && amb.agora() - g.t < ms) return g.p; const p = f().catch(e => { guardados.delete(k); throw e }); guardados.delete(k); guardados.set(k, { t: amb.agora(), p }); const pesados = [...guardados.keys()].filter(x => x[0] === "m"); for (const x of pesados.slice(0, -2)) guardados.delete(x); return p };
  const json = async u => JSON.parse(await amb.busca(u)), base = uf => `dados-${Object.keys(REGIOES).find(r => REGIOES[r].split(" ").includes(uf))}/${uf}/`;
  const indices = () => junto("indices", 6e5, async () => (await Promise.all(Object.keys(REGIOES).map(async r => (await json(`dados-${r}/indice.json`)).filter(e => REGIOES[r].includes(e.uf.toLowerCase()))))).flat().map(e => ({ ...e, uf: e.uf.toLowerCase() })));
  const estado = uf => junto("e" + uf, 3e5, async () => {
    const b = base(uf), atual = await json(b + "atual.json"), nome = `publicacoes/${String(atual.publicacao).padStart(6, "0")}.json`, [txt, credTxt, diario] = await Promise.all([amb.busca(b + nome), amb.busca(b + "credito.json").catch(() => null), amb.busca(b + "diario.txt")]);
    if (N.sha256(txt) !== atual.manifesto) throw new Erro(503, "A publicação está sendo trocada. Tente de novo em um minuto."); return { uf, b, atual, man: JSON.parse(txt), cred: credTxt && JSON.parse(credTxt), diario };
  });
  /* O arquivo do município é um texto só; daqui sai apenas a parte pedida, sem abrir o resto. */
  const parte = (t, chave) => { const i = t.indexOf(`\n"${chave}":`); if (i < 0) return null; const a = i + chave.length + 4, resto = /,\n"(?:imoveis|municipios|mapas|historico|contornos|cruzamentos)\//g; resto.lastIndex = a; const m = resto.exec(t); return JSON.parse(t.slice(a, m ? m.index : t.lastIndexOf("}"))) };
  const municipio = (uf, ibge) => junto("m" + uf + ibge, 3e5, async () => {
    const E = await estado(uf), i = E.man.municipios.findIndex(m => m.ibge === ibge); if (i < 0) return null; const t = await amb.busca(`${E.b}d/${i}.json.gz`), r = parte(t, `municipios/${ibge}.json`), k = E.cred ? E.cred.municipios.findIndex(m => m[0] === ibge) : -1; let c = null;
    if (k >= 0) { const h = E.cred.municipios[k][1], x = await amb.busca(`${E.b}c/${k}.json.gz?h=${h.slice(0, 12)}`); if (N.sha256(x) !== h) throw new Erro(503, "A publicação está sendo trocada. Tente de novo em um minuto."); c = { ...JSON.parse(x), ibama: E.cred.total.ibama_em, medido: E.cred.total.medido, app: !!E.cred.total.recompor } }
    return { E, m: E.man.municipios[i], t, r, c };
  });
  const bloco = (M, cod) => parte(M.t, `imoveis/${M.m.ibge}/${N.particao(cod, M.r.particoes).toString(16).padStart(3, "0")}.json`) || [];
  const fonte = E => ({ sicar_lido_em: E.atual.lido || E.man.data, publicacao: E.man.publicacao, publicado_em: E.man.data, lista_do_ibama_de: E.cred?.total.ibama_em ?? null, cruzamentos_do_sicar_de: E.cred?.total.carga ?? null, raiz: E.man.raiz, manifesto_sha256: E.atual.manifesto });
  /* A marca de origem (ver formatos.js), aqui com uma chave que só a função conhece. Sem a chave, a resposta sai igual, só que sem marca. */
  const CREDITO = F.CREDITO, chave = async () => await amb.chave?.().catch(() => null) ?? null, forma = (pols, cod, k) => pols ? { type: "MultiPolygon", coordinates: F.marcar(pols, cod, k) } : null;
  const notaDe = E => `Publicação ${E.man.publicacao} de ${E.uf.toUpperCase()}, base de ${E.man.data.split("-").reverse().join("/")}. ${AVISO}`;
  const analisados = (M, hist) => { const { pubs, desde } = N.recentes(M.E.diario, M.E.man.data); return { ana: R.analisados(hist, pubs), desde } };

  async function achaImovel(cod) {
    const m = CODIGO.exec(cod); if (!m) throw new Erro(400, "Código do CAR fora do padrão: são 2 letras, 7 números e 32 letras e números, como SC-4209102-0123456789ABCDEF0123456789ABCDEF.");
    const tenta = async uf => { const M = UFS.includes(uf) && await municipio(uf, m[2]), reg = M && bloco(M, cod).find(x => x[0] === cod); return reg ? { M, reg } : null };
    const D = await tenta(m[1].toLowerCase()); if (D) return D; const f = (await indices()).find(e => e.fora?.includes(cod)); const G = f && await tenta(f.uf); if (G) return G; throw new Erro(404, "Este código não está na base publicada.");
  }
  function ficha({ M, reg }, completa, k = null) {
    const hist = parte(M.t, `historico/${M.m.ibge}.json`) || [], x = M.c && C.achar(M.c, reg[0]), pols = reg[8] ? N.decodificar(reg[8]) : null, { ana } = analisados(M, hist), p = R.linha(reg, x, { municipio: M.m.nome, uf: M.E.uf, dia: M.E.man.data, analisado: ana.has(reg[0]) });
    if (!completa) return p; const s = R.montar(reg, x, (reg[10] || "").split(" ").filter(a => a && !(a === "R6" && N.porFamilia(reg[2], reg[6], reg[7], M.m.mf_ha)))), F = C.datas(M.E.cred, M.E.atual, M.E.man), datas = new Map(M.E.diario.split("\n").filter(Boolean).map(l => JSON.parse(l)).filter(l => l.resultado === "publicada").map(l => [l.publicacao, l.data]));
    return { imovel: p, resposta: { titulo: s.titulo.replace("\n", " "), resumo: s.resumo, o_que_muda: s.muda, quem_precisa_agir: s.quem, achados: s.achados.map(([, titulo, detalhe]) => ({ titulo, detalhe, fonte: C.origem(titulo, F, x) })) }, conferido: x ? C.conferidos(x).map(([item, resultado, ok]) => ({ item, resultado, ok, fonte: C.origem(item, F, x) })) : [], areas_protegidas: x ? x.areas.map(a => ({ tipo: ["terra indígena", "unidade de conservação", "território quilombola"][a.tema], nome: a.nome, categoria: a.tipo || null, area_ha: a.m2 / 1e4 })) : [],
      mudancas: hist.filter(e => e[1] === reg[0]).map(([n, , tipo, antes, depois]) => ({ publicacao: n, data: datas.get(n) ?? null, tipo, antes, depois })), desenho: forma(pols, reg[0], k), fonte: fonte(M.E), credito: CREDITO, aviso: AVISO };
  }
  const itemDe = (M, reg, ana) => ({ pols: reg[8] ? N.decodificar(reg[8]) : null, p: R.linha(reg, M.c && C.achar(M.c, reg[0]), { municipio: M.m.nome, uf: M.E.uf, dia: M.E.man.data, analisado: ana.has(reg[0]) }) });

  async function ponto(q) {
    const la = Number(q.get("lat")), lo = Number(q.get("lon") ?? q.get("lng")); if (!q.get("lat") || !(la >= -34.2 && la <= 5.6 && lo >= -74.2 && lo <= -28.6)) throw new Erro(400, "Diga lat e lon em graus decimais, dentro do Brasil, como ?lat=-26.30&lon=-48.84.");
    const r = [], perto = (await indices()).filter(e => L.perto(e.onde, .1, lo, la)); let versao = null;
    for (const { uf } of perto) { const E = await estado(uf), onde = await junto("o" + uf, 3e5, () => json(E.b + "onde.json")); for (const k of L.municipios(onde, lo, la)) {
      const M = await municipio(uf, E.man.municipios[k].ibge), mapas = parte(M.t, `mapas/${M.m.ibge}.json`) || []; versao = E;
      M.r.cod.forEach((c, i) => { if (M.r.sit[i] === 3 || !mapas[i] || Math.abs(M.r.x[i] / 1e5 - lo) > 1.5 || Math.abs(M.r.y[i] / 1e5 - la) > 1.5) return; const fino = N.decodificar(mapas[i], 5); if (!L.dentro(fino, lo, la) && L.distancia(fino, lo, la) > 60) return; const cod = N.codigo(M.m.ibge, c), reg = bloco(M, cod).find(x => x[0] === cod); if (reg?.[8] && L.dentro(N.decodificar(reg[8]), lo, la)) r.push(ficha({ M, reg })) });
    } }
    return { ponto: { lat: la, lon: lo }, encontrados: r.length, imoveis: r.sort((a, b) => a.area_ha - b.area_ha), fonte: versao && fonte(versao), credito: CREDITO, aviso: AVISO };
  }

  const ACHADO = { conferir: "agora", documento: "documento", nada: "nada", saber: "saber" }, SIT = { ativo: "AT", pendente: "PE", suspenso: "SU", cancelado: "CA" }, sim = v => /^(1|sim|true)$/i.test(v || "");
  async function filtrar(ibge, q) {
    const ufIbge = N.codigo(ibge, "").slice(0, 2).toLowerCase(), M = UFS.includes(ufIbge) ? await municipio(ufIbge, ibge) || await (async () => { const e = (await indices()).find(x => x.ibges.includes(+ibge)); return e && municipio(e.uf, ibge) })() : null; if (!M) throw new Erro(404, "Este município não está na base publicada. Use o código do IBGE com 7 números.");
    const lista = (n, mapa) => { const v = (q.get(n) || "").toLowerCase().split(",").filter(Boolean), r = v.map(x => mapa[x]); if (r.includes(undefined)) throw new Erro(400, `${n} aceita: ${Object.keys(mapa).join(", ")}.`); return r }, numero = n => { if (!q.has(n)) return null; const v = Number(q.get(n)); if (!(v >= 0)) throw new Erro(400, `${n} precisa ser um número.`); return v };
    const sits = lista("situacao", SIT), grupos = lista("resultado", ACHADO), min = numero("area_min"), max = numero("area_max"), limite = Math.min(MAXIMO, Math.max(1, numero("limite") ?? 500)), pagina = Math.max(1, Math.floor(numero("pagina") ?? 1)), hist = parte(M.t, `historico/${ibge}.json`) || [], { ana, desde } = analisados(M, hist), com = (q.get("com") || "").toLowerCase().split(",").filter(Boolean);
    const COM = { embargo: x => x?.embargo, derrubada: x => x && (x.acima || x.oficial), terra_indigena: x => x?.temas[0] > 0, conservacao: x => x?.temas[1] > 0, quilombo: x => x?.temas[2] > 0, floresta_publica: x => x?.floresta, recompor: x => x?.recompor }; if (com.some(c => !COM[c])) throw new Erro(400, `com aceita: ${Object.keys(COM).join(", ")}.`);
    const regs = []; M.r.cod.forEach((c, i) => {
      const s = N.SIT[M.r.sit[i]], a = M.r.area_m2[i] / 1e4; if (sits.length && !sits.includes(s) || min != null && a < min || max != null && a > max) return; const cod = N.codigo(ibge, c); if (sim(q.get("analisados")) && !ana.has(cod)) return;
      if (grupos.length || com.length) { const x = M.c && C.achar(M.c, cod); if (grupos.length && !grupos.includes(C.grupo(x)) || !com.every(k => COM[k](x))) return } regs.push(cod);
    });
    const vez = regs.slice((pagina - 1) * limite, pagina * limite), blocos = new Map(), itens = vez.map(cod => { const p = N.particao(cod, M.r.particoes); if (!blocos.has(p)) blocos.set(p, new Map(bloco(M, cod).map(r => [r[0], r]))); return itemDe(M, blocos.get(p).get(cod), ana) });
    return { M, desde, total: regs.length, pagina, paginas: Math.ceil(regs.length / limite) || 1, itens };
  }
  const nomeDe = M => `nossocar-${M.E.uf}-${M.m.nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

  const vezes = new Map();
  function freio(quem) { const m = Math.floor(amb.agora() / 6e4), v = vezes.get(quem); if (vezes.size > 5000) vezes.clear(); if (!v || v.m !== m) { vezes.set(quem, { m, n: 1 }); return } if (++v.n > POR_MINUTO) throw new Erro(429, `São no máximo ${POR_MINUTO} pedidos por minuto. Para a base inteira, use os arquivos abertos.`) }
  const baixou = new Map(), hora = () => Math.floor(amb.agora() / 36e5);
  function peso(quem, n = 0) { const h = hora(), v = baixou.get(quem); if (baixou.size > 5000) baixou.clear(); const x = v?.h === h ? v : { h, n: 0 }; x.n += n; baixou.set(quem, x); return x.n }

  async function responde(url) {
    const cam = url.pathname.replace(/^.*?\/api(?=\/|$)/, "").replace(/\/+$/, ""), q = url.searchParams, formato = (q.get("formato") || "json").toLowerCase(); let m;
    if (formato !== "json" && !F.TIPOS[formato]) throw new Erro(400, `formato aceita: json, ${Object.keys(F.TIPOS).join(", ")}.`);
    if (!cam) return { corpo: { nome: "NossoCAR, consulta ao Cadastro Ambiental Rural", exemplos: { um_imovel: "/imovel/SC-4209102-0123456789ABCDEF0123456789ABCDEF", um_ponto: "/ponto?lat=-26.30&lon=-48.84", um_municipio: "/municipio/4209102?com=recompor&formato=gpkg" }, documentacao: amb.site + "nossocar/dados.html", limite: `${POR_MINUTO} pedidos por minuto`, credito: CREDITO, aviso: AVISO } };
    if (m = /^\/imovel\/([^/]+)$/.exec(cam)) { const D = await achaImovel(decodeURIComponent(m[1]).trim().toUpperCase()); const k = await chave(); if (formato === "json") return { corpo: ficha(D, true, k) }; const { ana } = analisados(D.M, parte(D.M.t, `historico/${D.M.m.ibge}.json`) || []); return { arquivo: await F.montar(formato, [itemDe(D.M, D.reg, ana)], R.CAMPOS, "nossocar-" + D.reg[0].toLowerCase(), notaDe(D.M.E), { chave: k }) } }
    if (cam === "/ponto") { if (formato !== "json") throw new Erro(400, "ponto responde em json. Use o código encontrado em /imovel para baixar o desenho."); return { corpo: await ponto(q) } }
    if (m = /^\/municipio\/(\d{7})$/.exec(cam)) { const f = await filtrar(m[1], q), k = await chave(); if (formato !== "json") return { arquivo: await F.montar(formato, f.itens, R.CAMPOS, nomeDe(f.M), notaDe(f.M.E), { chave: k }), paginas: f }; return { corpo: { municipio: { nome: f.M.m.nome, ibge: f.M.m.ibge, uf: f.M.E.uf.toUpperCase() }, total: f.total, pagina: f.pagina, paginas: f.paginas, analisados_desde: f.desde, imoveis: f.itens.map(t => sim(q.get("desenho")) ? { ...t.p, desenho: forma(t.pols, t.p.codigo, k) } : t.p), fonte: fonte(f.M.E), credito: CREDITO, aviso: AVISO } } }
    throw new Erro(404, "Não existe este endereço. Veja os exemplos na raiz da API.");
  }

  const CAB = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, HEAD, OPTIONS", "access-control-expose-headers": "x-total, x-paginas", "x-robots-tag": "noindex" };
  return async function atende(req) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...CAB, "access-control-max-age": "86400" } });
    try {
      if (req.method !== "GET" && req.method !== "HEAD") throw new Erro(405, "Esta API só tem leitura: use GET."); const quem = await amb.quem(req); freio(quem);
      if (peso(quem) > POR_HORA) throw new Erro(429, `São no máximo ${POR_HORA / 1e6} MB por hora. Para a base inteira, use os arquivos abertos.`);
      const g = await amb.gasto(); if (g.mes > TETO_MES) throw new Erro(503, "O limite do mês desta API acabou. Os arquivos abertos continuam no ar."); if (g.dia > TETO_DIA) throw new Erro(503, "O limite de hoje desta API acabou. Ela volta amanhã, e os arquivos abertos continuam no ar.");
      const r = await responde(new URL(req.url)), b = r.arquivo ? r.arquivo[1] : new TextEncoder().encode(JSON.stringify(r.corpo)); amb.conta(b.length); peso(quem, b.length);
      return new Response(req.method === "HEAD" ? null : b, { headers: { ...CAB, "cache-control": "public, max-age=600", "content-type": r.arquivo ? r.arquivo[2] : "application/json; charset=utf-8", ...(r.arquivo ? { "content-disposition": `attachment; filename="${r.arquivo[0]}"` } : {}), ...(r.paginas ? { "x-total": String(r.paginas.total), "x-paginas": String(r.paginas.paginas) } : {}) } });
    } catch (e) { const c = e instanceof Erro ? e.codigo : 502; if (c === 502) amb.erro?.(e); return new Response(JSON.stringify({ erro: c === 502 ? "Não deu para ler os arquivos públicos agora. Tente de novo em um minuto." : e.message }), { status: c, headers: { ...CAB, "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } }) }
  };
}
