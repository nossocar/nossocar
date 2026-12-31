"use strict";
/* Crédito rural: lê o arquivo de um município (ver nossocar/credito.py) e diz, em palavras, o que o Manual de Crédito Rural
   manda conferir em cada imóvel (MCR 2-9). Mostra fatos e datas; não decide se o crédito sai. */
const Credito = (() => {
  const LIMITE = { amazonia: 62500, caatinga: 20000, cerrado: 50000, "mata-atlantica": 20000, pampa: 20000, pantanal: 50000 };
  const BIOMAS = ["amazonia", "caatinga", "cerrado", "mata-atlantica", "pampa", "pantanal"], NOME = ["Amazônia", "Caatinga", "Cerrado", "Mata Atlântica", "Pampa", "Pantanal"];
  const PRAZOS = [["Acima de 15 módulos fiscais", "2027-04-06"], ["De 4 a 15 módulos", "2027-07-01"], ["Até 4 módulos", "2028-01-03"], ["Assentamentos e comunidades", "2028-01-03"]];
  const TEMAS = [
    ["Terra indígena", 7, "A regra veda o crédito em terra homologada, regularizada ou reserva, salvo para quem é da comunidade."],
    ["Unidade de conservação", 5, "A regra veda o crédito, salvo se a atividade respeita o plano de manejo da unidade."],
    ["Território quilombola", 8, "A regra veda o crédito em território titulado, salvo para quem é do grupo."],
    ["Área embargada", 10, "A regra veda o crédito quando o embargo é por desmatamento ilegal e está na lista do Ibama. Há exceções, como o dinheiro para recuperar a área."],
    ["Terras da União", 14, "Sozinha, não impede o crédito. A regra só veda quando é floresta pública ainda sem destinação, e há exceções, como o imóvel com título de propriedade."]];
  const MOTIVO = { d: "por desmatamento", o: "por outro motivo", "": "sem motivo informado" };
  const dia = d => d.split("-").reverse().join("/"), CASAS = [0, 1, 2].map(n => new Intl.NumberFormat("pt-BR", { maximumFractionDigits: n })), ha = m2 => { if (m2 > 0 && m2 < 50) return "menos de 0,01 ha"; const h = m2 / 1e4; return CASAS[h < 10 ? 2 : h < 100 ? 1 : 0].format(h) + " ha" };      // o formato é montado uma vez só: num município são milhares de contas

  /* O Sicar refaz os cruzamentos de tempos em tempos. Quem entrou ou mudou depois disso é medido aqui, no contorno de hoje e com os mesmos mapas
     (medimos); sem os mapas, fica dito que falta conferir (semTemas). */
  const SIGLAS = ["ti", "uc", "qui"], sicarViu = (arq, alvo) => { const novo = !!arq.novos?.includes(alvo); return { semTemas: novo && !arq.medido, medimos: novo && !!arq.medido, mudou: novo, semApp: novo || !arq.app } };
  /* Cadastro cancelado: a terra continua lá, com o embargo e a derrubada dela, e é medida aqui como a dos outros (arq.ca). Os cruzamentos do Sicar
     quase nunca existem para ele (semSicar). Quem não tem desenho que sirva não foi medido por ninguém (naoMedimos). Falta de medida nunca vira "não". */
  function leitura(arq, alvo, sit) {
    const ca = sit === "CA", naoMedimos = !!arq.sem?.includes(alvo) || ca && !arq.ca, x = (ca && !naoMedimos ? arq.ca : arq.x)[alvo] || [0, 0, 0, 0], v = sicarViu(arq, alvo);
    return [x, { ...v, naoMedimos, semSicar: ca && !(x[0]?.length > 3), ...(ca ? { semTemas: !naoMedimos && !arq.medido, medimos: !naoMedimos && !!arq.medido, mudou: false, semApp: true } : naoMedimos ? { semTemas: v.mudou, medimos: false } : {}) }];
  }
  /* os nomes das áreas de um tema, como "Parque Estadual da Serra do Tabuleiro e mais 1" */
  const nomes = (r, i) => { const l = [...new Set((r.areas || []).filter(a => a.tema === i && a.nome).map(a => a.nome))]; return l.length > 2 ? `${l[0]} e mais ${l.length - 1}` : l.join(" e ") };

  /* Procura um código no arquivo do município. null = não está na base. */
  function achar(arq, cod) {
    const alvo = cod.slice(11, 11 + arq.k); let a = 0, b = arq.cod.length / arq.k - 1;
    while (a <= b) {
      const m = a + b >> 1, v = arq.cod.substr(m * arq.k, arq.k);
      if (v === alvo) { const sit = "AT PE SU CA".split(" ")[arq.sit[m]], [x, visto] = leitura(arq, alvo, sit), e = x[4]; return { ibama: arq.ibama || null, ...visto, areas: (x[5] || []).map(([k, m2]) => ({ tema: SIGLAS.indexOf(arq.areas[k][0]), nome: arq.areas[k][1], tipo: arq.areas[k][2], m2 })), recompor: Math.max(0, x[6] || 0), ...(x[6] < 0 ? { semApp: true } : {}), alem: x[7] || 0, embargo: e?.[3] ? { m2: e[0], n: e[3], termos: e[1].map(([termo, dia, tipo, m2]) => ({ termo, dia, tipo, m2 })) } : null, floresta: e?.[2] || 0, beira: [e?.[4] || 0, e?.[5] || 0], pontos: (e?.[6] || []).map(([termo, dia, tipo]) => ({ termo, dia, tipo })), cego: arq.cego ?? null, codigo: cod, sit, porte: +arq.porte[m], temas: [0, 1, 2, 3, 4].map(i => x[0]?.[i] || 0), prodes: x[1] || [], acima: !!x[2], oficial: x[3] } }
      v < alvo ? a = m + 1 : b = m - 1;
    }
    return null;
  }

  /* Tudo o que o banco olharia neste imóvel. quando: "agora", a data em que a regra passa a valer, ou "saber": sozinho não impede nada. */
  function pontos(r) {
    const p = [];
    if (r.sit === "CA" || r.sit === "SU") p.push({ item: 3, quando: "agora", titulo: r.sit === "CA" ? "Cadastro cancelado" : "Cadastro suspenso", texto: "A regra veda o crédito enquanto o cadastro estiver assim." + (r.sit === "CA" && r.embargo ? " O embargo é da terra e continua: não some com o cadastro." : "") });
    if (r.naoMedimos) p.push({ item: 10, quando: "saber", titulo: "Embargo e derrubada não medidos", texto: "Não deu para fazer esta conta no contorno deste cadastro. Confira no Ibama, pelo CPF ou CNPJ." });
    const pouco = v => v < 1000 ? " Aqui o toque é menor que 0,1 ha e pode ser só encontro de limites." : "";
    if (r.embargo) {
      const { m2, n, termos } = r.embargo, so = termos.every(t => t.tipo === "o");
      p.push({ item: 10, quando: so ? "saber" : "agora", m2, titulo: `Embargo na lista do Ibama: ${ha(m2)}`, texto: `${so ? "A regra trata do embargo por desmatamento, e o Ibama registra outro motivo aqui." : r.porte === 3 ? "Em assentamento e comunidade tradicional, a regra veda o crédito só na área embargada e para quem causou o embargo (item 13)." : `A regra veda o crédito quando o embargo é por desmatamento ilegal. Há exceções: recuperar a área (item 11) e, até 30/06/2027, embargo de até 5% do imóvel com a regularização em curso (item 12).`} ${termos.slice(0, 3).map(t => `Termo ${t.termo}${t.dia ? `, de ${dia(t.dia)}` : ""}, ${MOTIVO[t.tipo]}: ${ha(t.m2)}.`).join(" ")}${n > 3 ? ` E mais ${n - 3}.` : ""}` });
    }
    if (r.beira?.[0]) p.push({ item: 10, quando: "saber", m2: r.beira[0], titulo: `Um embargo do Ibama encosta na divisa: ${ha(r.beira[0])}`, texto: "É uma faixa estreita ou pequena, que pode ser só diferença entre dois mapas. O banco pode perguntar." });
    /* O Ibama não desenhou a área: só há a coordenada do termo, que pode ser a de outro lugar. É aviso, nunca impedimento. */
    if (r.pontos?.length) p.push({ item: 10, quando: "saber", titulo: r.pontos.length > 1 ? `${r.pontos.length} embargos sem área, só com um ponto aqui dentro` : "Um embargo sem área, só com um ponto aqui dentro", texto: `O Ibama não desenhou a área. O ponto pode ser daqui, de um vizinho ou de onde o fiscal estava. Confira no Ibama: ${r.pontos.slice(0, 3).map(t => `termo ${t.termo}${t.dia ? `, de ${dia(t.dia)}` : ""}`).join("; ")}${r.pontos.length > 3 ? " e outros" : ""}.` });
    if (r.beira?.[1]) p.push({ item: 14, quando: "saber", m2: r.beira[1], titulo: `Uma floresta pública encosta na divisa: ${ha(r.beira[1])}`, texto: "É uma faixa estreita ou pequena, que pode ser só diferença entre dois mapas. O banco pode perguntar." });
    if (r.floresta) p.push({ item: 14, quando: "agora", m2: r.floresta, titulo: `Floresta pública sem destinação: ${ha(r.floresta)}`, texto: `A regra veda o crédito. Há exceção para imóvel com título de propriedade${r.porte ? " e para imóvel de até 15 módulos, se a área financiada ficar fora da floresta" : ""}, sempre com a vegetação mantida.` });
    r.temas.forEach((v, i) => { if (!(v > 0) || i !== 3 || !r.ibama) return; if (!r.embargo && !r.beira?.[0]) p.push({ item: 10, quando: "agora", m2: v, titulo: `Área embargada, só no Sicar: ${ha(v)}`, texto: "Não achamos este embargo entre os vigentes com desenho na lista do Ibama. Ele pode ser de outro órgão, já ter caído ou estar lá sem o desenho. Vale confirmar no Ibama." + pouco(v) }) });
    r.temas.forEach((v, i) => v > 0 && !(i === 3 && r.ibama) && p.push({ item: TEMAS[i][1], quando: i === 4 ? "saber" : "agora", titulo: `${TEMAS[i][0]}: ${ha(v)}`, texto: (i === 4 && r.ibama ? `Sozinha, não impede o crédito. A regra só veda floresta pública sem destinação${r.floresta ? ", que aparece em outro ponto desta lista." : r.beira?.[1] ? ", e a mais próxima só encosta na divisa." : ", e este imóvel não cai em nenhuma."}` : TEMAS[i][2]) + (i < 3 && nomes(r, i) ? ` É ${nomes(r, i)}.` : "") + (i < 3 && r.medimos ? ` Medido pelo NossoCAR com o mapa oficial: o Sicar ${r.sit === "CA" ? "não informa isso neste cadastro" : "ainda não recalculou este imóvel"}.` : i < 3 && r.alem >> i & 1 ? " Está no mapa oficial, medido pelo NossoCAR, mas o Sicar ainda mostra zero neste cadastro." : "") + pouco(v), m2: v }));
    if (r.acima || r.oficial) {
      const somas = r.prodes.map(([b, ...a]) => [b, a.reduce((s, x) => s + x[1], 0)]).filter(([b, v]) => v > LIMITE[BIOMAS[b]]), v = Math.max(r.oficial, r.prodes.reduce((s, [, ...a]) => s + a.reduce((t, x) => t + x[1], 0), 0)), anos = r.prodes.flatMap(([, ...a]) => a.map(x => x[0]));
      p.push({ item: 17, quando: PRAZOS[r.porte][1], m2: v, titulo: `Vegetação derrubada depois de julho de 2019: ${ha(v)}`,
        texto: `${somas.length ? `Passa do limite de ${ha(LIMITE[BIOMAS[somas[0][0]]])} (${NOME[somas[0][0]]}). ` : ""}${r.oficial ? "Está na lista oficial do INPE. " : ""}A partir de ${dia(PRAZOS[r.porte][1])}, ${r.porte === 3 ? "por ser assentamento ou comunidade" : "para este tamanho de imóvel"}, o banco pede um documento: autorização de supressão, projeto de recuperação ou adesão ao PRA, termo de compromisso, TAC ou laudo que mostre o contrário.${anos.length ? ` O satélite viu em ${[...new Set(anos)].sort().join(", ")}.` : ""}` });
    } else if (r.prodes.length) {
      const v = r.prodes.reduce((s, [, ...a]) => s + a.reduce((t, x) => t + x[1], 0), 0);
      p.push({ item: 17, quando: null, m2: v, titulo: `Vegetação derrubada depois de julho de 2019: ${ha(v)}`, texto: "Fica abaixo do limite que faz o banco pedir documento." });
    }
    return p;
  }
  /* Tudo o que foi conferido, inclusive o que deu "não": quem lê sabe o que foi olhado. ok: true, false ou null (não se aplica). */
  function conferidos(r) {
    const s = v => v > 0 ? ha(v) : "Não", l = [["Cadastro valendo", r.sit === "CA" ? "Não, cancelado" : r.sit === "SU" ? "Não, suspenso" : "Sim", r.sit !== "CA" && r.sit !== "SU"]];
    TEMAS.forEach(([n], i) => {
      if (i === 3 && r.ibama) l.push(["Embargo na lista do Ibama", r.embargo ? `${r.embargo.n} ${r.embargo.n > 1 ? "termos" : "termo"}, ${ha(r.embargo.m2)}` : r.naoMedimos ? "Não medimos" : r.beira?.[0] ? "Só encosta na divisa" : r.pontos?.length ? "Só um ponto, sem a área" : "Não", r.embargo ? false : r.naoMedimos || r.beira?.[0] || r.pontos?.length ? null : true]);
      const sem = r.temas[i] > 0 ? "" : i > 2 && r.semSicar ? "O Sicar não informa" : r.naoMedimos && r.sit === "CA" ? "Não medimos" : r.semTemas ? "Ainda não conferido" : "";         // semTemas: entrou ou mudou depois da última leitura destes cruzamentos no Sicar
      l.push([n + (i === 3 ? ", no Sicar" : ""), sem || s(r.temas[i]) + (r.temas[i] > 0 && i < 3 && nomes(r, i) ? `, ${nomes(r, i)}` : "") + (r.alem >> i & 1 ? " (o Sicar ainda não mostra)" : ""), sem ? null : !(r.temas[i] > 0) || i === 4 && null]);
      if (i === 3 && r.ibama) l.push(["Floresta pública sem destinação", r.naoMedimos ? "Não medimos" : r.beira?.[1] ? "Só encosta na divisa" : s(r.floresta), r.naoMedimos || r.beira?.[1] ? null : !r.floresta]);
    });
    const v = Math.max(r.oficial || 0, r.prodes.reduce((t, [, ...a]) => t + a.reduce((u, x) => u + x[1], 0), 0));
    l.push(["Derrubada depois de julho de 2019", v ? ha(v) + (r.acima || r.oficial ? "" : ", abaixo do limite") : r.naoMedimos ? "Não medimos" : "Não", r.naoMedimos && !v ? null : !(r.acima || r.oficial)]);
    if (r.recompor || r.semApp === false && r.sit !== "CA") l.push(["Beira de rio ou nascente a recuperar", r.recompor ? ha(r.recompor) + (r.mudou ? ", antes da última mudança do cadastro" : "") : "Não, no cálculo do Sicar", r.recompor ? null : true]);
    return l;
  }
  const grupo = r => { if (!r) return "fora"; const p = pontos(r); return p.some(x => x.quando === "agora") ? "agora" : p.some(x => /^\d/.test(x.quando)) ? "documento" : p.some(x => x.quando) ? "saber" : "nada" };
  const csv = itens => ["codigo;resultado;itens_do_MCR_2-9;detalhes;exigido_a_partir_de;app_a_recompor_ha"].concat(itens.map(({ codigo, r }) => {
    const p = r ? pontos(r).filter(x => x.quando) : [], d = p.find(x => /^\d/.test(x.quando));
    return [codigo, { fora: "não está na base", agora: "conferir agora", documento: "vai precisar de documento", saber: "bom saber", nada: "nada consta" }[grupo(r)], p.map(x => x.item).join(", "), p.map(x => x.titulo).concat(r?.semTemas ? "Terra indígena, quilombo e unidade de conservação ainda não conferidos" : []).join(" | "), d ? dia(d.quando) : "", r?.recompor ? (r.recompor / 1e4).toFixed(4).replace(".", ",") : ""].join(";");
  })).join("\r\n");
  /* De onde vem cada fato, com a data daquela fonte. F: { lido, base, ibama, sicar, florestas, inpe }; a data que falta não é inventada.
     r: o imóvel, para dizer quando a medida é nossa e não do Sicar. */
  function origem(t, F, r) {
    const d = (nome, v, liga = "de") => nome + (v ? /^\d{4}-\d\d-\d\d/.test(v) ? `, ${liga} ${dia(v)}` : `, ${liga} ${v}` : "");
    if (/florestas? públicas?/i.test(t)) return d("Serviço Florestal Brasileiro, cadastro", F.florestas).replace("cadastro, de", "cadastro de");
    if (r?.medimos && /erra indígena|nidade de conservação|erritório quilombola|quilombo/.test(t)) return "NossoCAR, com o mapa oficial";
    if (/errubada/.test(t)) return d("Inpe, lista", F.inpe).replace("lista, de", "lista de");
    if (/no Sicar|cadastro do CAR|erra indígena|nidade de conservação|erritório quilombola|quilombo|erras? da União|Beira de rio/.test(t)) return d("Sicar, cruzamento", F.sicar).replace("cruzamento, de", "cruzamento de");
    if (/embargo/i.test(t)) return d("Ibama, lista", F.ibama).replace("lista, de", "lista de");
    return F.lido ? d("Sicar", F.lido, "lido em") : d("Sicar, base", F.base).replace("base, de", "base de");
  }
  const datas = (cred, atual, man) => ({ lido: atual?.lido ? new Date(Date.parse(atual.lido) - 108e5).toISOString().slice(0, 10) : null, base: man?.data ?? null, ibama: cred?.total?.ibama_em ?? null, sicar: cred?.total?.carga ?? cred?.fontes?.sicar?.[0] ?? null, florestas: cred?.fontes?.florestas?.[0] ?? null, inpe: cred?.fontes?.lista_inpe?.[0] ?? null });
  return { origem, datas, LIMITE, BIOMAS, NOME, PRAZOS, TEMAS, achar, pontos, conferidos, grupo, nomes, csv, ha, dia };
})();
if (typeof module !== "undefined") module.exports = Credito; else if (typeof Deno !== "undefined") globalThis.Credito = Credito;
