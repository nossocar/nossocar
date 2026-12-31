"use strict";
/* O que a entrada diz de um imóvel, com as palavras de quem é dono dele. Os fatos vêm de credito.js; aqui só se escolhe o que vem primeiro
   e como dizer. Uma ideia por linha. Aponta fatos públicos, não acusa e não decide se o crédito sai. */
const Resposta = (() => {
  const C = typeof module !== "undefined" ? require("./credito.js") : Credito;
  const MES = "janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro".split(" ");
  const mes = d => `${MES[+d.slice(5, 7) - 1]} de ${d.slice(0, 4)}`, longa = d => `${+d.slice(8) === 1 ? "1º" : +d.slice(8)} de ${mes(d)}`;
  const num = (v, c = 0) => v.toLocaleString("pt-BR", { maximumFractionDigits: c }), hec = m2 => { if (m2 > 0 && m2 < 50) return "menos de 0,01 hectare"; const h = m2 / 1e4, c = h < 10 ? 2 : h < 100 ? 1 : 0; return `${num(h, c)} ${h < 1.995 ? "hectare" : "hectares"}` };
  const dos = (m2, total) => m2 >= 2e4 && total >= 2e4 ? `${hec(m2).split(" ")[0]} dos ${hec(total)}` : `${hec(m2)} de um total de ${hec(total)}`;
  const parte = (m2, total) => m2 >= total * .95 ? "a propriedade inteira" : m2 >= total * .5 ? "mais da metade da propriedade" : `${hec(m2)} da propriedade`;
  const etapa = c => { c = (c || "").toLowerCase(); return !c ? 4 : c.startsWith("cancelado") ? 3 : /^(aguardando an|em an)/.test(c) ? 0 : /notifica|regulariza/.test(c) ? 1 : c.startsWith("analisado") ? 2 : 4 };      // igual a nossocar/modelo.py
  const lista = l => l.length < 2 ? l[0] || "" : l.slice(0, -1).join(", ") + " e " + l.at(-1);

  /* Os anos em que o satélite viu a derrubada, e a soma. */
  function derrubada(r) {
    const a = {}; for (const [, ...l] of r.prodes) for (const [ano, m2] of l) a[ano] = (a[ano] || 0) + m2; const anos = Object.keys(a).sort(), soma = Object.values(a).reduce((x, y) => x + y, 0), m2 = Math.max(soma, r.oficial || 0);
    return { m2, anos, texto: !anos.length ? "" : anos.length === 1 ? `em ${anos[0]}` : anos.length === 2 ? `em ${lista(anos)}` : `entre ${anos[0]} e ${anos.at(-1)}` };
  }
  const TEMA = [
    ["Atenção:\nterra indígena", "terra indígena", "O banco não pode dar crédito rural em terra indígena reconhecida, a não ser para quem é da comunidade.", "O dono: confirmar o limite com a Funai antes de pedir crédito."],
    ["Atenção:\nárea de proteção", "unidade de conservação", "O banco só pode dar crédito rural se a atividade respeitar o plano de manejo da unidade.", "O dono: confirmar com o órgão que cuida da unidade o que é permitido ali."],
    ["Atenção:\nterritório quilombola", "território quilombola", "O banco não pode dar crédito rural em território quilombola titulado, a não ser para quem é do grupo.", "O dono: confirmar o limite com o Incra antes de pedir crédito."]];

  /* O que há de estranho no próprio cadastro (as regras estão em nossocar/qualidade.py), do que mais pesa para o que menos pesa: o nome e a explicação. */
  const ESTRANHO = { R4: ["Desenho com problema", "o desenho não foi enviado, está aberto ou se cruza"], R1: ["O município não confere", "o município informado não combina com o código ou com o lugar do desenho"], R7: ["Metade ou mais cai dentro de outros imóveis", "metade ou mais dele cai dentro de outros imóveis do CAR"], R3: ["A área não bate com o desenho", "a área informada é bem diferente da área do desenho"],
    R2: ["Código repetido", "o mesmo código apareceu mais de uma vez na base do Sicar"], R6: ["O tamanho em módulos parece errado", "o número de módulos fiscais não combina com a área"], R5: ["Data de envio estranha", "a data de envio falta ou não faz sentido"] };
  const estranhos = l => Object.keys(ESTRANHO).filter(k => (l || []).includes(k));

  /* reg: registro publicado (ver nossocar/modelo.py). r: resposta de Credito.achar, ou null se o estado ainda não tem os cruzamentos.
     alertas: as regras de qualidade que este cadastro não passou, como ["R7"]. */
  /* MCR 2-9, itens 11 a 13: as exceções do embargo, e a regra de assentamento, povos e comunidades tradicionais (porte 3). */
  const EXCECAO = "Há exceções: o dinheiro para recuperar a área e, até 30/06/2027, casos em que o embargo cobre até 5% do imóvel e o dono já está regularizando.",
    COLETIVA = "o crédito rural fica proibido só na área embargada e para quem causou o embargo. O resto da terra e as outras famílias não ficam impedidos por ele.",
    cego = r => `Não dá para ver aqui os embargos que o Ibama registrou ${r.cego == null ? "sem desenho, cerca de 4 em cada 10" : `sem dizer onde, cerca de ${r.cego} em cada 100`}: confira também no Ibama, pelo CPF ou CNPJ.`;
  /* Assentamento e território tradicional são terra coletiva: não têm "o dono" nem "a propriedade". */
  const COLETIVO = [[/a propriedade inteira/g, "a área inteira"], [/da propriedade/g, "da área"], [/\bO dono\b/g, "O responsável pelo cadastro"], [/\bo dono\b/g, "o responsável pelo cadastro"]];
  const montar = (reg, r, alertas) => { const s = montarUm(reg, r, alertas); if (reg[2] === "IRU" || !reg[2]) return s; const troca = t => typeof t === "string" ? COLETIVO.reduce((x, [a, b]) => x.replace(a, (m, i, todo) => /título $/.test(todo.slice(0, i)) ? m : b), t) : t; return { ...s, resumo: troca(s.resumo), muda: troca(s.muda), quem: troca(s.quem), achados: s.achados.map(l => l.map(troca)) } };
  function montarUm(reg, r, alertas = []) {
    const area = reg[6], sit = reg[1], passo = etapa(reg[3]), achados = [], casos = []; const p = r ? C.pontos(r) : [], agora = p.filter(x => x.quando === "agora"), doc = p.find(x => /^\d/.test(x.quando)), d = r ? derrubada(r) : { m2: 0, anos: [], texto: "" };
    const e = r?.embargo, grave = e && agora.some(x => x.item === 10), marca = r && r.temas[3] >= 1000;
    const ca = sit === "CA", semChao = !!r?.naoMedimos;      // o cadastro cancelado não vale, mas a terra continua lá: o que há nela é dito do mesmo jeito
    const ordem = (t, n) => { const l = t.slice(0, 3).map(x => x.termo).filter(Boolean); return t.length > 3 || n > 3 ? `${l.join(", ")} e outros, que estão nos detalhes` : lista(l) };
    if (ca && e) {
      const t = grave ? e.termos.filter(x => x.tipo !== "o") : e.termos, quando = t.map(x => x.dia).filter(Boolean).sort()[0], por = grave ? "" : " por um motivo que não é desmatamento";
      casos.push({ titulo: "Cadastro cancelado,\nterra embargada", resumo: `O cadastro foi cancelado, mas o embargo é da terra e continua. O Ibama embargou ${parte(e.m2, area)}${por}${quando ? e.n === 1 ? ` em ${mes(quando)}` : `, com ${e.n} embargos desde ${mes(quando)}` : ""}. Embargo é uma proibição de usar a área.`,
        muda: "O banco não pode dar crédito rural enquanto o cadastro estiver cancelado. E fazer outro cadastro não tira o embargo: ele vale até o Ibama retirar.", quem: `O dono, no Ibama, com o número do termo: ${ordem(t, e.n)}. Sobre o cadastro, no órgão ambiental do estado.` });
      achados.push(["brasa", e.n === 1 ? "Embargo do Ibama" : `${e.n} embargos do Ibama`, `${dos(e.m2, area)}. ${grave ? "" : "Não é por desmatamento. "}Continua valendo, mesmo com o cadastro cancelado.`]);
    } else    if (grave) {
      const t = e.termos.filter(x => x.tipo !== "o"), um = e.n === 1, quando = t.map(x => x.dia).filter(Boolean).sort()[0], cobre = parte(e.m2, area);
      casos.push({ titulo: "Atenção:\ntem embargo", resumo: `O Ibama embargou ${cobre}${quando ? um ? ` em ${mes(quando)}` : `, com ${e.n} embargos desde ${mes(quando)}` : ""}. Embargo é uma proibição de usar a área.`, muda: `Com um embargo por desmatamento ilegal, ${r.porte === 3 ? COLETIVA : `o banco não pode dar crédito rural. ${EXCECAO}`}`, quem: `O dono, no Ibama, com o número do termo: ${ordem(t, e.n)}.` });
      achados.push(["brasa", um ? "Embargo do Ibama" : `${e.n} embargos do Ibama`, `${dos(e.m2, area)}. ${marca ? "O cadastro do CAR também mostra." : "Ainda não aparece no cadastro do CAR."}`]);
    } else if (e) achados.push(["ponto", "Embargo do Ibama por outro motivo", `${hec(e.m2)}. Não é por desmatamento, então a regra do crédito não trata dele.`]);
    else if (agora.some(x => x.item === 10)) {
      casos.push({ titulo: "Atenção:\nembargo no Sicar", resumo: `O cadastro do CAR marca embargo em ${hec(r.temas[3])}, mas não achamos esse embargo na lista do Ibama. Ele pode ser de outro órgão ou já ter caído.`, muda: `Se o embargo ainda valer e for por desmatamento ilegal, ${r.porte === 3 ? COLETIVA : "o banco não pode dar crédito rural."}`, quem: "O dono: perguntar ao Ibama e ao órgão ambiental do estado se o embargo ainda vale." });
      achados.push(["ponto", "Embargo, só no cadastro do CAR", hec(r.temas[3])]);
    }
    const pts = r?.pontos || [], tpt = pts.slice(0, 3).map(x => x.termo).filter(Boolean);
    if (pts.length) achados.push(["ponto", pts.length > 1 ? `${pts.length} embargos sem área, só um ponto` : "Embargo sem área, só um ponto", `Termo ${lista(tpt)}${pts.length > 3 ? " e outros" : ""}. O ponto cai aqui dentro, mas pode ser de outro lugar.`]);
    if (ca || sit === "SU") {
      const c = ca, n = pts.length, vale = "Se houver embargo nesta terra, ele continua valendo: confira no Ibama, pelo CPF ou CNPJ.";
      const terra = !c ? "" : !r ? ` ${vale}` : semChao ? ` Não deu para medir a terra dele aqui. ${vale}` : n ? ` E o Ibama registrou ${n > 1 ? `${n} embargos` : "um embargo"} com um ponto aqui dentro, sem desenhar a área.` : marca ? "" : r.beira?.[0] ? " Um embargo do Ibama encosta na divisa." : ` Medimos a terra mesmo assim: não há embargo do Ibama desenhado nela. ${cego(r)}`;
      if (!(c && e)) casos.push({ titulo: c ? n && !marca ? "Cadastro cancelado,\npode ter embargo" : "Atenção:\ncadastro cancelado" : "Atenção:\ncadastro suspenso", resumo: c ? `Este cadastro foi cancelado e não vale mais.${terra}` : "Este cadastro parou de valer até o problema ser resolvido com o órgão ambiental do estado.", muda: `O banco não pode dar crédito rural enquanto o cadastro estiver ${c ? "cancelado" : "suspenso"}.${c && n ? " Se o embargo for desta terra, fazer outro cadastro não tira ele." : ""}`, quem: c ? `O dono: saber o motivo no órgão ambiental do estado. Pode ser preciso fazer outro cadastro.${n ? ` E perguntar no Ibama pelo termo ${lista(tpt)}${n > 3 ? " e pelos outros, que estão nos detalhes" : ""}.` : ""}` : "O dono, no órgão ambiental do estado." });
      achados.push(["ponto", c ? "Cadastro cancelado" : "Cadastro suspenso", reg[3] && !/^aguardando an/i.test(reg[3]) ? reg[3] : ""]);
    }
    if (r) for (const i of [0, 2, 1]) if (r.temas[i] > 0) {
      const pouco = r.temas[i] < 1000, nome = C.nomes(r, i); casos.push({ fraco: pouco, titulo: pouco ? "Confira a divisa" : TEMA[i][0], resumo: pouco ? `Um pedaço bem pequeno, de ${hec(r.temas[i])}, encosta em ${TEMA[i][1]}${nome ? ` (${nome})` : ""}. Pode ser só diferença entre dois mapas.` : `${r.medimos || r.alem >> i & 1 ? "Pelo mapa oficial" : "Pelo cadastro do CAR"}, ${parte(r.temas[i], area)} ${r.temas[i] < area * .5 ? "ficam" : "fica"} em ${TEMA[i][1]}${nome ? `: ${nome}` : ""}.${r.alem >> i & 1 ? " O Sicar ainda não mostra isso neste cadastro." : ""}`, muda: pouco ? "O banco pode perguntar. " + TEMA[i][2] : TEMA[i][2], quem: TEMA[i][3] });
      achados.push(["ponto", TEMA[i][1][0].toUpperCase() + TEMA[i][1].slice(1), hec(r.temas[i]) + (nome ? `, ${nome}` : "")]);
    }
    if (semChao) achados.push(["ponto", "Embargo e derrubada não medidos", "Não deu para fazer essa conta no contorno deste cadastro."]);
    if (r?.floresta) {
      casos.push({ titulo: "Atenção:\nfloresta pública", resumo: `${parte(r.floresta, area).replace(/^./, c => c.toUpperCase())} ${r.floresta < area * .5 ? "ficam" : "fica"} em floresta pública que o governo ainda não destinou.`, muda: `O banco não pode dar crédito rural nesta área. ${r.porte ? "Há exceção para quem tem título de propriedade e para imóvel de até 15 módulos, se o dinheiro for para fora da floresta." : "Há exceção para quem tem título de propriedade."}`, quem: "O dono: ter em mãos o título da propriedade, se houver." });
      achados.push(["floresta", "Floresta pública sem destinação", hec(r.floresta)]);
    }
    if (doc) casos.push({ depois: true, titulo: "Atenção:\nderrubada recente", resumo: `O satélite viu ${d.m2 >= area * .95 ? "a propriedade inteira perder" : `${dos(d.m2, area)} perderem`} a vegetação nativa${d.texto ? ` ${d.texto}` : " depois de julho de 2019"}. Pode ter sido autorizado: a foto não mostra a licença.`, muda: `A partir de ${longa(doc.quando)}, o banco vai pedir a autorização da derrubada antes de liberar crédito rural.`, quem: "O dono: separar a autorização do órgão ambiental." });
    if (d.m2) achados.push(["sol", "Vegetação derrubada", `${hec(d.m2)}${d.texto ? `, ${d.texto}` : ""}.${doc ? "" : " Fica abaixo do limite que faz o banco pedir documento."}`]);
    if (r?.temas[4] > 0) achados.push(["ponto", "Terra da União", `${r.temas[4] > area * 1.01 ? `O Sicar anota ${hec(r.temas[4])}, mais do que a área do imóvel, e não explica a diferença. Vale confirmar no órgão ambiental.` : `${hec(r.temas[4])}, segundo o cadastro do CAR.`} Sozinho, isso não impede o crédito.`]);
    if (r?.recompor > 0 && r.recompor < 100) achados.push(["ponto", "Beira de rio ou nascente para recuperar", "Menos de 0,01 hectare, segundo o cadastro do CAR. É tão pouco que pode ser só arredondamento do desenho."]);
    else if (r?.recompor) achados.push(["mata", "Beira de rio ou nascente para recuperar", `${hec(r.recompor)}, segundo o cadastro do CAR. O dono precisa deixar a mata voltar ali. Sozinho, isso não impede o crédito.${r.mudou ? " Medido pelo Sicar antes da última mudança deste cadastro." : ""}`]);
    if (r?.beira?.[0] || r?.beira?.[1]) achados.push(["ponto", r.beira[0] ? "Um embargo encosta na divisa" : "Uma floresta pública encosta na divisa", "É uma faixa estreita, que pode ser só diferença entre dois mapas."]);

    const dono = [["O órgão ambiental do estado, que ainda vai analisar o cadastro.", "O dono: responder ao que o órgão ambiental pediu.", "Ninguém, por enquanto.", "Ninguém, por enquanto.", "Ninguém, por enquanto."][passo]][0], casoForte = casos.find(c => !c.fraco) || casos[0]; let s;
    if (!r) s = { tom: sit === "CA" || sit === "SU" ? "atencao" : "neutro", ...(casos[0] || { titulo: "Cadastro encontrado", resumo: "As listas de embargo e desmatamento deste estado ainda não estão prontas aqui.", muda: "Ainda não dá para dizer o que o banco vai olhar.", quem: dono }) };
    else if (casoForte) { const outros = casos.length - 1; s = { tom: "atencao", ...casoForte, resumo: casoForte.resumo + (outros ? ` ${outros === 1 ? "Há mais um ponto" : `Há mais ${outros} pontos`} para conferir na lista abaixo.` : "") } }
    else if (e) {      // embargo que não é por desmatamento: não trava o crédito, mas existe, e "nenhum problema" seria mentira
      const t = e.termos.map(x => x.termo).filter(Boolean); s = { tom: "neutro", titulo: "Tem embargo\npor outro motivo", resumo: `O Ibama embargou ${parte(e.m2, area)} por um motivo que não é desmatamento. Embargo é uma proibição de usar a área.`, muda: "A regra do crédito rural só trata do embargo por desmatamento. Sozinho, este não impede o crédito, mas continua valendo. Quem decide é o banco.", quem: `O dono, no Ibama${t.length ? `, com o número do termo: ${lista(t.slice(0, 3))}${e.n > 3 ? " e outros, que estão nos detalhes" : ""}` : ""}.` };
    } else if (pts.length) {      // o Ibama não desenhou a área: não dá para afirmar nem para dizer que está tudo certo
      const n = pts.length; s = { tom: "aviso", titulo: "Confira:\npode ter embargo", resumo: `O Ibama registrou ${n > 1 ? `${n} embargos` : "um embargo"} com um ponto dentro deste cadastro, mas não desenhou a área. O ponto pode ser daqui, de um vizinho ou de onde o fiscal estava.`, muda: `Se o embargo for desta terra e por desmatamento ilegal, ${r.porte === 3 ? COLETIVA : "o banco não pode dar crédito rural."}`, quem: `O dono: perguntar no Ibama pelo termo ${lista(tpt)}${n > 3 ? " e pelos outros, que estão nos detalhes" : ""}.` };
    } else if (semChao) s = { tom: "aviso", titulo: "Não deu\npara medir", resumo: "Este cadastro não tem um desenho que sirva para a conta. Sem ele, não dá para saber aqui se há embargo do Ibama ou derrubada nesta terra: confira no Ibama, pelo CPF ou CNPJ.", muda: "Não dá para dizer o que o banco vai encontrar. Quem decide é o banco.", quem: "O dono: conferir no Sicar se o desenho do imóvel está certo." };
    else if (r.semTemas) s = { tom: "certo", titulo: "Nenhum problema\naté agora", resumo: "Nada apareceu nas listas que já conferimos. Falta uma, porque este cadastro é novo ou mudou há pouco. " + cego(r), muda: "Nada do que já foi conferido impede o crédito rural. Quem decide é o banco.", quem: dono };
    else s = { tom: "certo", titulo: "Nenhum problema\nencontrado", resumo: (achados.length ? `Nada impede o crédito rural nas listas públicas. ${achados.length > 1 ? "Há só algumas informações que vale" : "Há só uma informação que vale"} saber.` : "Procuramos este imóvel nas listas públicas e nada apareceu.") + " " + cego(r), muda: "Nada nestas listas impede o crédito rural. Quem decide é o banco.", quem: dono };
    const esq = estranhos(alertas); if (esq.length && s.tom === "certo") s = { tom: "aviso", titulo: r.beira?.[0] ? "Confira\no cadastro" : "Sem embargo,\nmas confira o cadastro", resumo: `Nada impede o crédito rural nas listas públicas. Mas o cadastro tem algo estranho: ${lista(esq.slice(0, 2).map(k => ESTRANHO[k][1]))}.${esq.includes("R7") ? " Pode ser divisa mal desenhada, terra dividida ou cadastro repetido." : ""} ${cego(r)}`, muda: "O banco e o órgão ambiental podem perguntar sobre isso. Quem decide o crédito é o banco.", quem: "O dono: comparar o cadastro com o documento da terra e, se algo estiver errado, corrigir no Sicar." };
    for (const k of esq) achados.push(["ponto", ESTRANHO[k][0], s.tom === "aviso" ? "" : ESTRANHO[k][1].replace(/^./, c => c.toUpperCase()) + "."]);
    if (r?.semTemas && !r.temas[0] && !r.temas[1] && !r.temas[2]) achados.push(["ponto", "Falta conferir terra indígena, quilombo e área de proteção", "Este cadastro entrou ou mudou depois da nossa última leitura desses mapas no Sicar."]);
    if (r) {
      const ok = (v, t) => v && achados.push(["ok", t, ""]), livre = s.tom === "certo" || s.tom === "aviso" || e && !casos.length || ca && casos.length === 1;
      ok(!e && !r.beira?.[0] && !pts.length && !marca && !semChao, "Sem embargo do Ibama"); if (livre) { ok(!d.m2 && !semChao, "Sem derrubada depois de julho de 2019"); ok(!r.semTemas && !(ca && semChao) && !r.temas[0] && !r.temas[1] && !r.temas[2], "Fora de terra indígena, quilombo e área de proteção"); ok(passo === 2, "Cadastro já analisado") }
    }
    return { tom: s.tom, titulo: s.titulo, resumo: s.resumo, muda: s.muda, quem: s.quem, achados: s.tom === "certo" || s.tom === "aviso" || !casos.length ? achados : achados.filter(a => a[1] !== "Terra da União"), passo };      // sozinha não impede nada: com problema de verdade na tela, fica só nos detalhes
  }

  /* Uma linha só, para listas com muitos imóveis. No cadastro cancelado, o embargo aparece sempre: ele é da terra. */
  function curta(r, naBase) {
    if (!r) return ["nao", naBase ? "Listas públicas ainda não conferidas" : "Não está na base publicada"]; const p = C.pontos(r).filter(x => x.quando), g = C.grupo(r); if (g === "nada") return ["ok", r.semTemas ? "Nada até agora, falta uma lista" : "Nada encontrado"];
    const nome = x => ({ 3: r.sit === "CA" ? "Cadastro cancelado" : "Cadastro suspenso", 5: "Unidade de conservação", 7: "Terra indígena", 8: "Território quilombola", 10: r.naoMedimos && !r.embargo ? "Embargo não medido" : x.quando === "saber" && !(r.sit === "CA" && r.embargo) ? "Aviso de embargo" : r.embargo ? "Embargo do Ibama" : "Embargo no Sicar", 14: /Floresta|floresta/.test(x.titulo) ? x.quando === "saber" ? "Floresta pública na divisa" : "Floresta pública" : "Terra da União", 17: "Derrubada depois de 2019" })[x.item];
    const vale = g === "saber" ? p : p.filter(x => x.quando !== "saber" || r.sit === "CA" && x.item === 10); return [{ agora: "brasa", documento: "sol", saber: "ok" }[g], [...new Set(vale.map(nome))].join(", ")];
  }
  /* O que já mudou num cadastro, do dia mais novo para o mais antigo. hist, velhos e cruz são os arquivos do município (ver nossocar/pipeline.py);
     datas diz o dia de cada publicação. O fato e a data, sem adivinhar o motivo. */
  const NOME = { AT: "Ativo", PE: "Pendente", SU: "Suspenso", CA: "Cancelado" }, DESPREZA = 5000;      // m²: o mesmo limite de nossocar/novidades.py
  function historia(cod, hist, velhos, cruz, datas) {
    const dias = new Map(), poe = (n, t) => { if (!datas.has(n)) return; if (!dias.has(n)) dias.set(n, { publicacao: n, dia: datas.get(n), textos: [] }); dias.get(n).textos.push(t) }, desenho = new Map((velhos || []).map(v => [v[0], v]));
    for (const [n, v] of desenho) {
      const [, , , saiu, entrou] = v, c = (cruz || []).find(x => x[0] === cod && x[1] === n), partes = [saiu >= 100 && `saíram ${hec(saiu)}`, entrou >= 100 && `entraram ${hec(entrou)}`].filter(Boolean);
      poe(n, `O contorno mudou${partes.length ? `: ${lista(partes)}` : ""}.${c && c[2] >= DESPREZA ? ` Na terra que saiu, o satélite viu ${hec(c[2])} de derrubada ${c[4].length > 1 ? `entre ${c[4][0]} e ${c[4].at(-1)}` : `em ${c[4][0]}`}.` : ""}`); if (dias.has(n)) dias.get(n).contorno = saiu;
    }
    for (const [n, c, tipo, a, d] of hist || []) {
      if (c !== cod) continue;
      if (tipo === "novo") poe(n, "O cadastro entrou na base."); else if (tipo === "situacao") poe(n, `A situação passou de ${NOME[a] || a} para ${NOME[d] || d}.`);
      else if (tipo === "condicao") poe(n, `Na análise, passou de “${a || "sem informação"}” para “${d || "sem informação"}”.`); else if (tipo === "area" && !desenho.has(n)) poe(n, `A área informada passou de ${hec(a)} para ${hec(d)}.`);
    }
    return [...dias.values()].sort((a, b) => b.publicacao - a.publicacao);
  }
  /* Até 30/12/2026 a terra que saiu era medida numa esfera, que dá até 0,5% a mais perto do Equador. O dia publicado fica como está no arquivo; a página
     mostra na medida do elipsoide, a mesma da linha do tempo e de nossocar/cruzamento.py. Dentro de um estado o fator quase não muda: basta a latitude do meio. */
  const ESFERA_ATE = "2026-12-30", MEIO = { AC: 9.3, AL: 9.6, AM: 4.2, AP: 1.4, BA: 12.5, CE: 5.2, DF: 15.8, ES: 19.6, GO: 16, MA: 5.1, MG: 18.5, MS: 20.3, MT: 13, PA: 4, PB: 7.1, PE: 8.3, PI: 7.4, PR: 24.6, RJ: 22.2, RN: 5.8, RO: 10.9, RR: 2.1, RS: 29.7, SC: 27.2, SE: 10.6, SP: 22.2, TO: 10.2 };
  const noElipsoide = (m2, uf, data) => { if (!m2 || !(data <= ESFERA_ATE) || !(uf in MEIO)) return m2; const w = 1 - .0066943800229 * Math.sin(MEIO[uf] * Math.PI / 180) ** 2; return Math.round(m2 * (6378137 / 6371008.8) ** 2 * (1 - .0066943800229) / w ** 2) };
  /* Quem o órgão ambiental analisou nestas publicações (ver Nucleo.recentes): esperava e passou a ter um resultado. */
  const analisados = (hist, pubs) => new Set((hist || []).filter(e => pubs.has(e[0]) && e[2] === "condicao" && etapa(e[3]) === 0 && [1, 2].includes(etapa(e[4]))).map(e => e[1]));

  /* As colunas dos arquivos que a pessoa baixa e da resposta da API: nome, tipo e nome curto (o Shapefile só aceita 10 letras). */
  const CAMPOS = [["codigo", "texto"], ["municipio", "texto"], ["uf", "texto"], ["situacao", "texto"], ["etapa", "texto"], ["tipo", "texto"], ["area_ha", "numero"], ["modulos_fiscais", "numero", "modulos"], ["enviado_em", "texto"], ["atualizado_em", "texto", "atualizado"], ["resultado", "texto"],
    ["embargo_ibama_ha", "numero", "embargo_ha"], ["embargo_termos", "texto", "termos"], ["derrubada_apos_2019_ha", "numero", "derrub_ha"], ["derrubada_anos", "texto", "derrub_ano"], ["terra_indigena_ha", "numero", "indig_ha"], ["unidade_conservacao_ha", "numero", "conserv_ha"], ["quilombo_ha", "numero", "quilomb_ha"], ["area_protegida", "texto", "protegida"],
    ["floresta_publica_ha", "numero", "floresta_h"], ["terra_da_uniao_ha", "numero", "uniao_ha"], ["app_a_recompor_ha", "numero", "recompor"], ["analisado_no_mes", "texto", "analisado"], ["publicado_em", "texto", "publicado"]];
  const SITUACAO = { AT: "Ativo", PE: "Pendente", SU: "Suspenso", CA: "Cancelado" }, TIPO = { IRU: "Imóvel rural", AST: "Assentamento", PCT: "Território tradicional" };
  /* reg: registro publicado. r: resposta de Credito.achar. onde: { municipio, uf, dia, analisado } */
  function linha(reg, r, onde) {
    const h = v => v == null ? null : Math.round(v) / 1e4, d = r ? derrubada(r) : null, t = r?.temas, falta = r?.semTemas || r?.naoMedimos && r.sit === "CA", sem = r?.naoMedimos;
    return { codigo: reg[0], municipio: onde.municipio, uf: onde.uf.toUpperCase(), situacao: SITUACAO[reg[1]], etapa: reg[3], tipo: TIPO[reg[2]] || reg[2], area_ha: h(reg[6]), modulos_fiscais: h(reg[7]), enviado_em: reg[4], atualizado_em: reg[5], resultado: r ? curta(r)[1] : null,
      embargo_ibama_ha: r && !sem ? h(r.embargo?.m2 || 0) : null, embargo_termos: r?.embargo ? r.embargo.termos.map(x => x.termo).join(", ") : null, derrubada_apos_2019_ha: d && !(sem && !d.m2) ? h(d.m2) : null, derrubada_anos: d?.anos.join(", ") || null, terra_indigena_ha: !r || falta && !t[0] ? null : h(t[0]), unidade_conservacao_ha: !r || falta && !t[1] ? null : h(t[1]), quilombo_ha: !r || falta && !t[2] ? null : h(t[2]),
      area_protegida: r ? [0, 1, 2].map(i => C.nomes(r, i)).filter(Boolean).join("; ") || null : null, floresta_publica_ha: r && !sem ? h(r.floresta) : null, terra_da_uniao_ha: r && !(r.semSicar && !t[4]) ? h(t[4]) : null, app_a_recompor_ha: !r || r.semApp && !r.recompor ? null : h(r.recompor || 0), analisado_no_mes: onde.analisado ? "sim" : null, publicado_em: onde.dia };
  }
  return { historia, noElipsoide, montar, ESTRANHO, estranhos, curta, etapa, derrubada, analisados, CAMPOS, linha, hec, mes, longa };
})();
if (typeof module !== "undefined") module.exports = Resposta; else if (typeof Deno !== "undefined") globalThis.Resposta = Resposta;
