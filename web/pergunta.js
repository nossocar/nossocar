/* Pergunta em linguagem comum -> filtros. Regras fixas, sem IA externa: a mesma frase dá sempre
   o mesmo filtro, a pessoa vê o que foi entendido e nada digitado sai do aparelho. */
const Pergunta = (() => {
  const limpa = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9.,<>\-\s]/g, " ").replace(/\s+/g, " ").trim();
  const num = (s, mil) => { s = /,\d{1,2}$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s.replace(/[.,](?=\d{3}(\D|$))/g, ""); return parseFloat(s) * (mil ? 1000 : 1) };
  const N = "(\\d[\\d.,]*)\\s*(mil)?\\s*(?:ha|hectares?|hectareas?)?";
  const VAZIAS = new Set("a o as os um uma de da do das dos em no na nos nas e ou com sem que qual quais quantos quantas quanto cuantos cuantas imovel imoveis fazenda fazendas propriedade propriedades finca fincas inmueble inmuebles cadastro cadastros registro registros car rural rurais ha hectare hectares hectareas mostre mostrar mostra lista listar liste ver quero saber me existem existe tem ha sao estao esta por para municipio cidade santa catarina sc estado todo toda todos todas el la los las hay del con y en muestra buscar busca encontre total soma area areas tamanho ao mais".split(" "));

  function entender(frase, municipios) {
    let t = " " + limpa(frase) + " ";
    const q = { municipio: null, sit: [], porte: [], tipo: null, min: null, max: null, alerta: null, mudou: false, codigo: null, ordem: null, ignorado: [] };
    const tira = (re, f) => { t = t.replace(re, (...m) => { f?.(...m); return " " }) };
    tira(/\b([a-z]{2}-\d{7}-[0-9a-f]{32})\b/, (_, c) => q.codigo = c.toUpperCase());
    for (const m of [...municipios].sort((a, b) => b.nome.length - a.nome.length)) {
      const n = " " + limpa(m.nome) + " ", i = t.replace(/[.,](?=\s)/g, " ").indexOf(n);
      if (i >= 0) { q.municipio = m.ibge; t = t.slice(0, i) + " " + t.slice(i + n.length - 1); break }
    }
    const ha = (v, mil) => Math.round(num(v, mil) * 1e4);
    tira(new RegExp(`\\b(?:entre|de)\\s+${N}\\s+(?:e|a|y|ate)\\s+${N}`), (_, a, m1, b, m2) => { q.min = ha(a, m1); q.max = ha(b, m2) });
    tira(new RegExp(`(?:\\b(?:acima|maior(?:es)?|mais|mayor(?:es)?|mas|superior(?:es)?|a partir|desde|minimo)\\s*(?:de|do|que|a)*\\s*|>\\s*)${N}`), (_, a, m) => q.min = ha(a, m));
    tira(new RegExp(`(?:\\b(?:abaixo|menor(?:es)?|menos|inferior(?:es)?|ate|hasta|maximo)\\s*(?:de|do|que|a)*\\s*|<\\s*)${N}`), (_, a, m) => q.max = ha(a, m));
    const sit = (re, s) => tira(re, () => q.sit.push(s)), por = (re, p) => tira(re, () => q.porte.push(p));
    sit(/\b(pendentes?|pendencias?|pendientes?)\b/g, "PE"); sit(/\b(suspens[oa]s?|suspendid[oa]s?)\b/g, "SU");
    sit(/\b(cancelad[oa]s?)\b/g, "CA"); sit(/\b(ativ[oa]s?|activ[oa]s?|regulares)\b/g, "AT");
    por(/\bminifundios?\b/g, 0); por(/\b(pequen[oa]s?)\b/g, 1); por(/\b(medi[oa]s?|median[oa]s?)\b/g, 2); por(/\bgrandes?\b/g, 3);
    if (q.porte.includes(1) && !q.porte.includes(0)) q.porte.unshift(0);
    tira(/\b(assentamentos?|asentamientos?)\b/g, () => q.tipo = "AST");
    tira(/\b(territorios?|tradiciona(?:l|is|les)|quilombolas?|indigenas?|comunidades?)\b/g, () => q.tipo = "PCT");
    const al = (re, r) => tira(re, () => q.alerta = r);
    al(/\b(alertas?|problemas?|inconsistencias?|erros?|errores?|atencao)\b/g, "*");
    al(/\b(sobrepost[oa]s?|sobreposic(?:ao|oes)|superpuest[oa]s?|superposicion(?:es)?)\b/g, "R7");
    al(/\b(repetid[oa]s?|duplicad[oa]s?)\b/g, "R2"); al(/\b(sem|sin)\s+(desenho|mapa|poligono|dibujo)\b/g, "R4");
    al(/\b(divergencias?|area errada|area diferente)\b/g, "R3");
    tira(/\b(mudaram|mudou|mudanc?as?|alterad[oa]s?|alteraram|cambiaron|cambios?|cambio|esta semana|ultima semana|recentes?|nov[oa]s?|nuev[oa]s?)\b/g, () => q.mudou = true);
    tira(/\bmaiores\b|\bmayores\b/g, () => q.ordem = "maior"); tira(/\bmenores\b/g, () => q.ordem = "menor");
    q.sit = [...new Set(q.sit)]; q.porte = [...new Set(q.porte)].sort();
    q.ignorado = [...new Set(t.split(/[\s.,]+/).filter(w => w.length > 1 && !VAZIAS.has(w)))];
    return q;
  }
  return { entender, limpa };
})();
if (typeof module !== "undefined") module.exports = Pergunta;
